#!/usr/bin/env node
// seal.js — Seal a single memory file to Dash Platform (+ optional 1F916 sync)
// Phase 1 + Phase 5 of SEAL_IMPLEMENTATION_PLAN.md
//
// Migrated to @dashevo/evo-sdk (Aug 17, 2026)
//
// Usage:
//   node scripts/seal.js --label memory-md --file ../../MEMORY.md --session <session-id>
//   node scripts/seal.js --label daily-2026-08-16 --file ../../memory/2026-08-16.md --session <session-id>
//   node scripts/seal.js --label highlights --file ../../memory/highlights/ --dir --session <session-id>
//   node scripts/seal.js --label memory-md --file ../../MEMORY.md --1f916 --session <session-id>
//   node scripts/seal.js --label memory-md --file ../../MEMORY.md --1f916 --force --session <session-id>
//
// Session ID: short UUID from runtime context (not the full session key).
// Records which session produced this seal for audit trail purposes.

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
const ONEF916_KEY_FILE = path.join(SECRETS_DIR, '1f916.key');
const ONEF916_API = 'https://1f916.ai';
const WASM_PATH = path.join(ROOT, 'node_modules', '@dashevo', 'wasm-sdk', 'dist', 'raw', 'wasm_sdk_bg.wasm');

// --- Init WASM ---
initSync(fs.readFileSync(WASM_PATH));

// --- Parse args ---
function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {};
  const flags = new Set();
  for (let i = 0; i < args.length; i++) {
    if (args[i]?.startsWith('--')) {
      const key = args[i].replace(/^--/, '');
      if (i + 1 >= args.length || args[i + 1]?.startsWith('--')) {
        flags.add(key);
      } else {
        opts[key] = args[i + 1];
        i++;
      }
    }
  }
  if (!opts.label || !opts.file) {
    console.error('Usage: node seal.js --label <string> --file <path> --session <id> [--notes <string>] [--1f916] [--force]');
    process.exit(1);
  }
  return { ...opts, flags };
}

// --- Hashing ---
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
  const parts = files.map(f => fs.readFileSync(path.join(dirPath, f), 'utf8'));
  const combined = parts.join('\n---FILE_SEPARATOR---\n');
  return { content: combined, hash: sha256(combined), fileCount: files.length };
}

// --- State management ---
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
    console.log(`   ⚠️  1F916 key not found at ${ONEF916_KEY_FILE} — skipping sync`);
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

  console.log(`\n🔗 Syncing to 1F916...`);
  try {
    const result = await httpsPost(`${ONEF916_API}/api/seal`, body, {
      'Authorization': `Bearer ${apiKey}`,
    });
    if (result.status === 200 || result.status === 201) {
      const sealId = result.body?.seal_id || result.body?.id || '?';
      console.log(`   ✅ 1F916 seal #${sealId} recorded (label=${label})`);
      return true;
    } else {
      console.log(`   ⚠️  1F916 sync failed (${result.status}): ${JSON.stringify(result.body).slice(0, 120)}`);
      return false;
    }
  } catch (e) {
    console.log(`   ⚠️  1F916 sync error: ${e.message?.slice(0, 80)}`);
    return false;
  }
}

// --- Main ---
async function main() {
  const opts = parseArgs();
  const { label, file, notes, flags } = opts;
  const sync1f916 = flags.has('1f916');
  const force = flags.has('force');

  // Resolve file path
  let targetPath = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  const isDir = fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();

  if (!fs.existsSync(targetPath)) {
    console.error(`❌ File not found: ${targetPath}`);
    process.exit(1);
  }

  // 1. Hash the content
  console.log(`\n📎 ${isDir ? 'Directory' : 'File'}: ${targetPath}`);
  const { hash, fileCount } = isDir ? hashDirectory(targetPath) : hashFile(targetPath);
  console.log(`🔐 SHA-256: ${hash}`);
  if (isDir) console.log(`   (${fileCount} files concatenated)`);

  // 2. Load identity and contracts
  const identityFile = fs.readdirSync(SECRETS_DIR).find(f => f.startsWith('dash-identity-') && f.endsWith('.json'));
  if (!identityFile) {
    console.error('❌ No identity file found in .secrets/');
    process.exit(1);
  }
  const identityData = JSON.parse(fs.readFileSync(path.join(SECRETS_DIR, identityFile), 'utf8'));
  const contracts = JSON.parse(fs.readFileSync(CONTRACTS_FILE, 'utf8'));

  console.log(`\n🔑 Identity: ${identityData.identityId}`);
  console.log(`📋 Seal contract: ${contracts.contracts.seal}`);

  // 3. Connect evo-sdk
  const sdk = EvoSDK.testnetTrusted({ settings: { timeoutMs: 30000 } });
  await sdk.connect();

  // 4. Load identity + signer
  const identity = await sdk.identities.fetch(identityData.identityId);
  if (!identity) { console.error('❌ Identity not found on chain'); process.exit(1); }
  const highKeyData = identityData.identityKeys.find(k => k.id === 1);
  if (!highKeyData) { console.error('❌ No HIGH key in identity file'); process.exit(1); }
  const identityKey = identity.getPublicKeyById(1);
  if (!identityKey) { console.error('❌ HIGH key not found on chain'); process.exit(1); }

  const signer = new IdentitySigner();
  signer.addKeyFromWif(highKeyData.privateKeyWif);

  // 5. Load local state (with Dash fallback)
  const state = loadState();
  let lastSeal = state.last_seals[label];

  if (!lastSeal) {
    console.log(`   ↩️  No local state for "${label}" — querying Dash...`);
    try {
      const dashState = await getMaxSealNumbers(sdk, contracts.contracts.seal, identityData.identityId);
      if (dashState[label]) {
        lastSeal = dashState[label];
        state.last_seals[label] = { ...lastSeal, sealed_at: new Date().toISOString() };
        console.log(`   ✅ Recovered from Dash: seal #${lastSeal.seal_number}`);
      } else {
        console.log(`   ⚠️  No seals found on Dash for "${label}" — starting at #1`);
      }
    } catch (e) {
      console.log(`   ⚠️  Dash query failed: ${e.message?.slice(0, 80)}`);
      console.log(`   Starting chain from seal #1.`);
    }
  }

  const sealNumber = lastSeal ? lastSeal.seal_number + 1 : 1;
  const previousHash = lastSeal ? lastSeal.content_hash : '0'.repeat(64);

  console.log(`🔢 Seal #${sealNumber} (previous: ${previousHash.slice(0, 8)}...)`);

  // 6. Check if hash unchanged (no-op optimization)
  if (!force && lastSeal && lastSeal.content_hash === hash) {
    console.log(`✅ Hash unchanged from seal #${lastSeal.seal_number} — no write needed`);
    console.log(`   (use --force to write anyway)`);
    return;
  }

  // 7. Create seal_entry document
  const doc = new Document({
    documentTypeName: 'seal_entry',
    dataContractId: contracts.contracts.seal,
    ownerId: identityData.identityId,
    properties: {
      seal_kind: 'seal',
      label: label,
      content_hash: hash,
      previous_hash: previousHash,
      seal_number: sealNumber,
      session_id: opts.session || process.env.OPENCLAW_SESSION_ID || process.env.SESSION_ID || '',
      notes: notes || ''
    }
  });

  // 8. Broadcast to Dash
  console.log(`\n📡 Broadcasting to Dash...`);
  await sdk.documents.create({ document: doc, identityKey, signer });

  const docId = doc.id?.toString?.() || doc.id;
  console.log(`✅ Dash sealed! Document ID: ${docId}`);

  // 9. Sync to 1F916 (if flag set)
  if (sync1f916) {
    await syncTo1F916(label, hash, sealNumber, docId);
  }

  // 10. Update local state
  state.last_seals[label] = {
    seal_number: sealNumber,
    content_hash: hash,
    sealed_at: new Date().toISOString(),
    doc_id: docId,
    synced_1f916: sync1f916,
  };
  saveState(state);
  console.log(`💾 State updated: ${STATE_FILE}`);

  // 11. Summary
  console.log(`\n--- Summary ---`);
  console.log(`Label:     ${label}`);
  console.log(`Seal #:    ${sealNumber}`);
  console.log(`Hash:      ${hash}`);
  console.log(`Previous:  ${previousHash}`);
  console.log(`Doc ID:    ${docId}`);
  if (sync1f916) console.log(`1F916:     synced`);
}

main().catch(err => {
  console.error('❌ Fatal:', err.message);
  process.exit(1);
});
