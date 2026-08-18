#!/usr/bin/env node
// sync.js — Seal all memory files to Dash Platform (+ optional 1F916 sync)
// Phase 3 + Phase 5 of SEAL_IMPLEMENTATION_PLAN.md
//
// Migrated to @dashevo/evo-sdk (Aug 17, 2026)
//
// Usage:
//   node scripts/sync.js                   # Seal all memory files
//   node scripts/sync.js --dry-run         # Show what would be sealed
//   node scripts/sync.js --1f916           # Also sync to 1F916 after each Dash write
//   node scripts/sync.js --label-prefix custom  # Override label prefix

import { EvoSDK, Document, IdentitySigner } from '@dashevo/evo-sdk';
import { initSync } from '@dashevo/wasm-sdk/compressed';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import https from 'https';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- Paths ---
const ROOT = path.resolve(__dirname, '..');
const SECRETS_DIR = path.join(ROOT, '..', '.secrets');
const STATE_FILE = path.join(ROOT, 'seal-state.json');
const CONTRACTS_FILE = path.join(ROOT, 'REGISTERED_CONTRACTS.json');
const WORKSPACE = path.resolve(ROOT, '..');
const ONEF916_KEY_FILE = path.join(SECRETS_DIR, '1f916.key');
const ONEF916_API = 'https://1f916.ai';
const WASM_PATH = path.join(ROOT, 'node_modules', '@dashevo', 'wasm-sdk', 'dist', 'raw', 'wasm_sdk_bg.wasm');

// --- Init WASM ---
initSync(fs.readFileSync(WASM_PATH));

// --- Helpers ---
function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function hashFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  return { content, hash: sha256(content) };
}

function hashDirectory(dirPath) {
  const files = fs.readdirSync(dirPath)
    .filter(f => fs.statSync(path.join(dirPath, f)).isFile())
    .sort();
  const combined = files.map(f => fs.readFileSync(path.join(dirPath, f), 'utf8'))
    .join('\n---FILE_SEPARATOR---\n');
  return { content: combined, hash: sha256(combined), fileCount: files.length };
}

function loadState() {
  if (fs.existsSync(STATE_FILE)) {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  }
  return { last_seals: {} };
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

// --- Chain recovery (replaces evo-query.mjs) ---
async function getMaxSealNumbers(sdk, sealContractId, identityId) {
  const response = await sdk.documents.query({
    dataContractId: sealContractId,
    documentTypeName: 'seal_entry',
    where: [['$ownerId', '==', identityId]],
    orderBy: [['seal_number', 'desc']],
    limit: 50
  });

  const maxByLabel = {};
  for (const doc of response.values()) {
    if (!doc?.toObject) continue;
    const obj = doc.toObject();
    const label = typeof obj.label === 'string' ? obj.label : '';
    const sealNumber = typeof obj.seal_number === 'bigint'
      ? Number(obj.seal_number)
      : Number(obj.seal_number || 0);
    const contentHash = obj.content_hash || '';

    if (label && (!maxByLabel[label] || sealNumber > maxByLabel[label].seal_number)) {
      maxByLabel[label] = { seal_number: sealNumber, content_hash: contentHash };
    }
  }

  return maxByLabel;
}

// --- 1F916 API ---
function httpsPost(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const data = JSON.stringify(body);
    const req = https.request({
      hostname: urlObj.hostname,
      port: urlObj.port || 443,
      path: urlObj.pathname + urlObj.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...headers,
      },
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch {
          resolve({ status: res.statusCode, body });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function syncTo1F916(label, hash, sealNumber, dashDocId) {
  if (!fs.existsSync(ONEF916_KEY_FILE)) {
    console.log(`   ⚠️  1F916 key not found — skipping sync`);
    return false;
  }
  const apiKey = fs.readFileSync(ONEF916_KEY_FILE, 'utf8').trim();

  let signature = undefined;
  const keyFile = path.join(SECRETS_DIR, 'agent-key.pem');
  if (fs.existsSync(keyFile)) {
    try {
      const { createPrivateKey, sign } = await import('crypto');
      const pem = fs.readFileSync(keyFile, 'utf8');
      const privateKey = createPrivateKey(pem);
      const message = `1f916.seal.v1:trixia:${label}:${hash}`;
      const sig = sign(null, Buffer.from(message), privateKey);
      signature = sig.toString('base64url');
    } catch (e) {
      // Signature is optional
    }
  }

  const body = { hash, label };
  if (signature) body.signature = signature;
  if (dashDocId) body.dash_doc_id = dashDocId;

  try {
    const result = await httpsPost(`${ONEF916_API}/api/seal`, body, {
      'Authorization': `Bearer ${apiKey}`,
    });
    if (result.status === 200 || result.status === 201) {
      const sealId = result.body?.seal_id || result.body?.id || '?';
      console.log(`   🔗 1F916 seal #${sealId}`);
      return true;
    } else {
      console.log(`   ⚠️  1F916 sync failed (${result.status})`);
      return false;
    }
  } catch (e) {
    console.log(`   ⚠️  1F916 error: ${e.message?.slice(0, 60)}`);
    return false;
  }
}

// --- Discover memory files to seal ---
function discoverFiles() {
  const files = [];
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);

  // MEMORY.md is NOT sealed — dreaming cron would break hashes.
  for (const date of [today, yesterday]) {
    const dailyLog = path.join(WORKSPACE, 'memory', `${date}.md`);
    if (fs.existsSync(dailyLog)) {
      files.push({ label: `daily-${date}`, path: dailyLog, type: 'file' });
    }
  }

  const highlightsDir = path.join(WORKSPACE, 'memory', 'highlights');
  if (fs.existsSync(highlightsDir) && fs.statSync(highlightsDir).isDirectory()) {
    files.push({ label: 'memory-highlights', path: highlightsDir, type: 'dir' });
  }

  const projectsDir = path.join(WORKSPACE, 'memory', 'projects');
  if (fs.existsSync(projectsDir) && fs.statSync(projectsDir).isDirectory()) {
    files.push({ label: 'memory-projects', path: projectsDir, type: 'dir' });
  }

  return files;
}

// --- Seal a single item ---
async function sealOne(sdk, identityKey, signer, identityData, contractId, state, item, dryRun, sessionId, sync1f916) {
  const { hash, fileCount } = item.type === 'dir' ? hashDirectory(item.path) : hashFile(item.path);
  let lastSeal = state.last_seals[item.label];

  if (!lastSeal) {
    console.log(`   ↩️  No local state for "${item.label}" — querying Dash...`);
    try {
      const dashState = await getMaxSealNumbers(sdk, contractId, identityData.identityId);
      if (dashState[item.label]) {
        lastSeal = dashState[item.label];
        state.last_seals[item.label] = { ...lastSeal, sealed_at: new Date().toISOString() };
        console.log(`   ✅ Recovered from Dash: seal #${lastSeal.seal_number}`);
      } else {
        console.log(`   ⚠️  No seals found on Dash — starting at #1`);
      }
    } catch (e) {
      console.log(`   ⚠️  Dash query failed: ${e.message?.slice(0, 80)}`);
    }
  }

  const sealNumber = lastSeal ? lastSeal.seal_number + 1 : 1;
  const previousHash = lastSeal ? lastSeal.content_hash : '0'.repeat(64);

  if (lastSeal && lastSeal.content_hash === hash && !dryRun) {
    return { label: item.label, status: 'unchanged', sealNumber: lastSeal.seal_number };
  }

  if (dryRun) {
    return {
      label: item.label,
      status: lastSeal && lastSeal.content_hash === hash ? 'unchanged' : 'changed',
      sealNumber, hash, fileCount,
    };
  }

  let docId;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const doc = new Document({
        documentTypeName: 'seal_entry',
        dataContractId: contractId,
        ownerId: identityData.identityId,
        properties: {
          seal_kind: 'seal',
          label: item.label,
          content_hash: hash,
          previous_hash: previousHash,
          seal_number: sealNumber,
          session_id: sessionId || process.env.OPENCLAW_SESSION_ID || process.env.SESSION_ID || '',
          notes: `sync: ${item.type === 'dir' ? `${fileCount} files` : path.basename(item.path)}`,
        }
      });

      await sdk.documents.create({ document: doc, identityKey, signer });
      docId = doc.id?.toString?.() || doc.id;
      break;
    } catch (err) {
      if (err.message?.includes('nonce') && attempt < 2) {
        console.log(`   ⏳ Nonce conflict, retrying...`);
        await new Promise(r => setTimeout(r, 3000));
        continue;
      }
      throw err;
    }
  }

  if (sync1f916) {
    await syncTo1F916(item.label, hash, sealNumber, docId);
  }

  state.last_seals[item.label] = {
    seal_number: sealNumber,
    content_hash: hash,
    sealed_at: new Date().toISOString(),
    doc_id: docId,
    synced_1f916: sync1f916,
  };

  return { label: item.label, status: 'sealed', sealNumber, hash, docId };
}

// --- Main ---
async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const sync1f916 = process.argv.includes('--1f916');
  const sessionIdx = process.argv.indexOf('--session');
  const sessionId = (sessionIdx !== -1 && process.argv[sessionIdx + 1]) ? process.argv[sessionIdx + 1] : '';
  const files = discoverFiles();

  if (files.length === 0) {
    console.log('📭 No memory files found to seal.');
    return;
  }

  console.log(`\n🔍 Found ${files.length} memory files to seal:`);
  files.forEach(f => {
    const exists = fs.existsSync(f.path);
    console.log(`   ${exists ? '✅' : '❌'} ${f.label} → ${f.path}`);
  });
  if (sync1f916) console.log(`\n🔗 1F916 sync: enabled`);

  if (dryRun) {
    console.log('\n--- Dry Run ---');
    const state = loadState();
    files.forEach(f => {
      if (!fs.existsSync(f.path)) return;
      const { hash } = f.type === 'dir' ? hashDirectory(f.path) : hashFile(f.path);
      const lastSeal = state.last_seals[f.label];
      const changed = !lastSeal || lastSeal.content_hash !== hash;
      console.log(`   ${changed ? '🔄' : '✅'} ${f.label}: ${hash.slice(0, 12)}... (${changed ? 'CHANGED' : 'unchanged'})`);
    });
    return;
  }

  // Load identity
  const identityFile = fs.readdirSync(SECRETS_DIR).find(f => f.startsWith('dash-identity-') && f.endsWith('.json'));
  if (!identityFile) {
    console.error('❌ No identity file found in .secrets/');
    process.exit(1);
  }
  const identityData = JSON.parse(fs.readFileSync(path.join(SECRETS_DIR, identityFile), 'utf8'));
  const contracts = JSON.parse(fs.readFileSync(CONTRACTS_FILE, 'utf8'));

  // Connect evo-sdk
  const sdk = EvoSDK.testnetTrusted({ settings: { timeoutMs: 30000 } });
  await sdk.connect();

  const identity = await sdk.identities.fetch(identityData.identityId);
  if (!identity) { console.error('❌ Identity not found on chain'); process.exit(1); }
  const highKeyData = identityData.identityKeys.find(k => k.id === 1);
  if (!highKeyData) { console.error('❌ No HIGH key in identity file'); process.exit(1); }
  const identityKey = identity.getPublicKeyById(1);
  if (!identityKey) { console.error('❌ HIGH key not found on chain'); process.exit(1); }

  const signer = new IdentitySigner();
  signer.addKeyFromWif(highKeyData.privateKeyWif);

  console.log(`\n🔑 Identity: ${identityData.identityId}`);
  console.log(`📡 Sealing to Dash${sync1f916 ? ' + 1F916' : ''}...\n`);

  const state = loadState();
  const results = [];

  for (const item of files) {
    if (!fs.existsSync(item.path)) {
      results.push({ label: item.label, status: 'missing' });
      continue;
    }
    try {
      const result = await sealOne(sdk, identityKey, signer, identityData, contracts.contracts.seal, state, item, dryRun, sessionId, sync1f916);
      results.push(result);
      const icon = result.status === 'sealed' ? '✅' : result.status === 'unchanged' ? '⏭️' : '❓';
      console.log(`${icon} ${result.label}: ${result.status} (seal #${result.sealNumber})`);
      if (result.status === 'sealed') {
        await new Promise(r => setTimeout(r, 5000));
      }
    } catch (err) {
      results.push({ label: item.label, status: 'error', error: err.message });
      console.error(`❌ ${item.label}: ${err.message}`);
    }
  }

  saveState(state);

  const sealed = results.filter(r => r.status === 'sealed').length;
  const unchanged = results.filter(r => r.status === 'unchanged').length;
  const errors = results.filter(r => r.status === 'error').length;
  console.log(`\n--- Sync Complete ---`);
  console.log(`✅ Sealed: ${sealed}  ⏭️ Unchanged: ${unchanged}  ❌ Errors: ${errors}`);
}

main().catch(err => {
  console.error('❌ Fatal:', err.message);
  process.exit(1);
});
