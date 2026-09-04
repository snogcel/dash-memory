// src/commands/sync.js — Seal all memory files to Dash Platform

import fs from 'fs';
import path from 'path';
import { Document } from '@dashevo/evo-sdk';
import { hashFile, hashDirectory } from '../lib/crypto.js';
import { loadState, saveState } from '../lib/state.js';
import { loadIdentity, loadContracts, connectSdk, loadSigner, getMaxSealNumbers } from '../lib/dash.js';
import { syncTo1F916 } from '../lib/onef916.js';
import { discoverFiles } from '../lib/discover.js';
import { generateSealReceipt } from '../lib/receipt.js';

export function registerSyncCommand(program) {
  program
    .command('sync')
    .description('Seal all memory files to Dash Platform')
    .option('--dry-run', 'Show what would be sealed without writing')
    .option('--1f916', 'Also sync to 1F916 after each Dash write')
    .option('-s, --session <id>', 'Session ID that produced this seal')
    .option('--no-receipt', 'Skip receipt generation')
    .option('--receipt-dir <path>', 'Custom receipt directory')
    .option('--raw', 'Output raw JSON')
    .action(async (opts) => {
      try {
        await runSync(opts);
      } catch (err) {
        console.error('❌ Fatal:', err.message);
        process.exit(1);
      }
    });
}

async function runSync(opts) {
  const dryRun = opts.dryRun;
  const sync1f916 = opts['1f916'];
  const sessionId = opts.session || process.env.OPENCLAW_SESSION_ID || process.env.SESSION_ID || '';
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
      const { hash } = f.type === 'dir' ? hashDirectory(f.path, fs, path) : hashFile(f.path, fs);
      const lastSeal = state.last_seals[f.label];
      const changed = !lastSeal || lastSeal.content_hash !== hash;
      console.log(`   ${changed ? '🔄' : '✅'} ${f.label}: ${hash.slice(0, 12)}... (${changed ? 'CHANGED' : 'unchanged'})`);
    });
    return;
  }

  // Load identity and connect
  const identityData = loadIdentity();
  const contracts = loadContracts();
  const sdk = await connectSdk();
  const { identityKey, signer } = await loadSigner(sdk, identityData);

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
      const result = await sealOne(sdk, identityKey, signer, identityData, contracts.contracts.seal, state, item, sessionId, sync1f916, opts);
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

  if (opts.raw) {
    console.log(JSON.stringify({ sealed, unchanged, errors, results }));
  } else {
    console.log(`\n--- Sync Complete ---`);
    console.log(`✅ Sealed: ${sealed}  ⏭️ Unchanged: ${unchanged}  ❌ Errors: ${errors}`);
  }
}

async function sealOne(sdk, identityKey, signer, identityData, contractId, state, item, sessionId, sync1f916, opts) {
  const { hash, fileCount } = item.type === 'dir' ? hashDirectory(item.path, fs, path) : hashFile(item.path, fs);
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

  if (lastSeal && lastSeal.content_hash === hash) {
    return { label: item.label, status: 'unchanged', sealNumber: lastSeal.seal_number };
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
          session_id: sessionId,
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

  // Generate receipt (if enabled)
  if (opts.receipt !== false) {
    generateSealReceipt({
      label: item.label, sealNumber, hash, previousHash, docId,
      filePath: item.path, sessionId, synced1f916: sync1f916,
      receiptDir: opts.receiptDir,
    });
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
