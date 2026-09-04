// src/commands/seal.js — Seal a single file to Dash Platform

import fs from 'fs';
import path from 'path';
import { Document } from '@dashevo/evo-sdk';
import { sha256, hashFile, hashDirectory } from '../lib/crypto.js';
import { loadState, saveState } from '../lib/state.js';
import { loadIdentity, loadContracts, connectSdk, loadSigner, getMaxSealNumbers } from '../lib/dash.js';
import { syncTo1F916 } from '../lib/onef916.js';
import { generateSealReceipt } from '../lib/receipt.js';

export function registerSealCommand(program) {
  program
    .command('seal')
    .description('Seal a single file to Dash Platform')
    .requiredOption('-l, --label <string>', 'Label for this seal (e.g. daily-2026-08-18)')
    .requiredOption('-f, --file <path>', 'File or directory to seal')
    .option('-s, --session <id>', 'Session ID that produced this seal')
    .option('-n, --notes <string>', 'Notes about what changed')
    .option('--1f916', 'Also sync to 1F916 after Dash write')
    .option('--force', 'Write even if hash is unchanged')
    .option('--no-receipt', 'Skip receipt generation')
    .option('--receipt-dir <path>', 'Custom receipt directory')
    .option('--raw', 'Output raw JSON')
    .action(async (opts) => {
      try {
        await runSeal(opts);
      } catch (err) {
        console.error('❌ Fatal:', err.message);
        process.exit(1);
      }
    });
}

async function runSeal(opts) {
  const { label, file, notes, force } = opts;
  const sync1f916 = opts['1f916'];
  const sessionId = opts.session || process.env.OPENCLAW_SESSION_ID || process.env.SESSION_ID || '';

  // Resolve file path
  let targetPath = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  const isDir = fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();

  if (!fs.existsSync(targetPath)) {
    console.error(`❌ File not found: ${targetPath}`);
    process.exit(1);
  }

  // 1. Hash the content
  console.log(`\n📎 ${isDir ? 'Directory' : 'File'}: ${targetPath}`);
  const { hash, fileCount } = isDir ? hashDirectory(targetPath, fs, path) : hashFile(targetPath, fs);
  console.log(`🔐 SHA-256: ${hash}`);
  if (isDir) console.log(`   (${fileCount} files concatenated)`);

  // 2. Load identity and contracts
  const identityData = loadIdentity();
  const contracts = loadContracts();

  console.log(`\n🔑 Identity: ${identityData.identityId}`);
  console.log(`📋 Seal contract: ${contracts.contracts.seal}`);

  // 3. Connect and load signer
  const sdk = await connectSdk();
  const { identityKey, signer } = await loadSigner(sdk, identityData);

  // 4. Load local state (with Dash fallback)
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

  // 5. Check if hash unchanged (no-op optimization)
  if (!force && lastSeal && lastSeal.content_hash === hash) {
    console.log(`✅ Hash unchanged from seal #${lastSeal.seal_number} — no write needed`);
    console.log(`   (use --force to write anyway)`);
    return;
  }

  // 6. Create seal_entry document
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
      session_id: sessionId,
      notes: notes || ''
    }
  });

  // 7. Broadcast to Dash
  console.log(`\n📡 Broadcasting to Dash...`);
  await sdk.documents.create({ document: doc, identityKey, signer });

  const docId = doc.id?.toString?.() || doc.id;
  console.log(`✅ Dash sealed! Document ID: ${docId}`);

  // 8. Sync to 1F916 (if flag set)
  let onef916SealId = null;
  if (sync1f916) {
    onef916SealId = await syncTo1F916(label, hash, sealNumber, docId);
  }

  // 9. Generate receipt (if enabled)
  if (opts.receipt !== false) {
    generateSealReceipt({
      label, sealNumber, hash, previousHash, docId,
      filePath: targetPath, sessionId, synced1f916: sync1f916,
      onef916SealId, receiptDir: opts.receiptDir,
    });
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
  console.log(`💾 State updated`);

  // 11. Summary
  if (opts.raw) {
    console.log(JSON.stringify({ label, seal_number: sealNumber, hash, previous_hash: previousHash, doc_id: docId, synced_1f916: sync1f916 }));
  } else {
    console.log(`\n--- Summary ---`);
    console.log(`Label:     ${label}`);
    console.log(`Seal #:    ${sealNumber}`);
    console.log(`Hash:      ${hash}`);
    console.log(`Previous:  ${previousHash}`);
    console.log(`   Doc ID:    ${docId}`);
    if (sync1f916) console.log(`   1F916:     synced`);
  }
}
