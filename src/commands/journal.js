// src/commands/journal.js — Create and manage journal entries on Dash Platform

import fs from 'fs';
import path from 'path';
import { Document } from '@dashevo/evo-sdk';
import { sha256, hashFile } from '../lib/crypto.js';
import { loadState, saveState } from '../lib/state.js';
import { loadIdentity, loadContracts, connectSdk, loadSigner } from '../lib/dash.js';

// Entry types (matches on-chain schema)
const ENTRY_TYPES = ['core', 'suspend', 'note'];

// Categories (matches on-chain schema)
const CATEGORIES = ['decision', 'preference', 'tool', 'project', 'person', 'fact', 'maintenance', 'identity', 'continuity', 'discovery', 'general'];

// Default destination policies by entry type
// NOTE: destination_policy is registered as byteArray in the schema but
// the evo-sdk can't encode it properly for on-chain writes.
// Stored locally in receipts; on-chain field left empty for now.
const DEFAULT_POLICY_NAMES = {
  core:     ['local', 'dash', '1f916', 'public'],
  suspend:  ['local'],
  note:     ['local', 'dash'],
};

export function registerJournalCommand(program) {
  program
    .command('journal')
    .description('Create a journal entry on Dash Platform')
    .requiredOption('-t, --type <type>', `Entry type: ${ENTRY_TYPES.join(', ')}`)
    .requiredOption('-f, --file <path>', 'File containing the entry content')
    .option('-c, --category <string>', 'Category (see: ' + CATEGORIES.join(', ') + ')', 'general')
    .option('-S, --summary <string>', 'One-sentence summary of this entry')
    .option('--public', 'Make this entry public (core entries only)', false)
    .option('-s, --session <id>', 'Session ID that produced this entry')
    .option('--no-receipt', 'Skip receipt generation')
    .option('--raw', 'Output raw JSON')
    .action(async (opts) => {
      try {
        await runJournal(opts);
      } catch (err) {
        console.error('❌ Fatal:', err.message);
        process.exit(1);
      }
    });
}

async function runJournal(opts) {
  const { type, file, category, session, summary } = opts;
  const isPublic = opts.public;

  // Validate entry type
  if (!ENTRY_TYPES.includes(type)) {
    console.error(`❌ Invalid type "${type}". Must be: ${ENTRY_TYPES.join(', ')}`);
    process.exit(1);
  }

  // Public only valid for core entries
  if (isPublic && type !== 'core') {
    console.error('❌ --public is only valid for core entries');
    process.exit(1);
  }

  // Resolve file path
  const targetPath = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  if (!fs.existsSync(targetPath)) {
    console.error(`❌ File not found: ${targetPath}`);
    process.exit(1);
  }

  // 1. Read and hash the content
  const { content, hash } = hashFile(targetPath, fs);
  console.log(`\n📎 File: ${targetPath}`);
  console.log(`🔐 SHA-256: ${hash}`);

  // 2. Load identity and contracts
  const identityData = loadIdentity();
  const contracts = loadContracts();

  console.log(`🔑 Identity: ${identityData.identityId}`);
  console.log(`📋 Journal contract: ${contracts.contracts.journal}`);

  // 3. Load local state
  const state = loadState();
  const journalState = state.journal || { entries: {}, counters: {}, chain_heads: {} };

  // 4. Determine entry number (monotonic counter per citizen)
  const entryNumber = (journalState.counters.total || 0) + 1;
  const today = new Date().toISOString().split('T')[0];
  const typeCounter = (journalState.counters[type] || 0) + 1;

  // 5. Generate entry ID
  const entryId = `${type}:${today}:${String(typeCounter).padStart(3, '0')}`;

  // 6. Get previous hash (chain linkage)
  const previousHash = journalState.chain_heads.current || '0'.repeat(64);

  // 7. Determine destination policy
  const destinationPolicy = DEFAULT_POLICY_NAMES[type] || DEFAULT_POLICY_NAMES.note;

  // 8. Auto-generate summary from content if not provided
  const autoSummary = summary || content.split('\n').find(l => l.trim() && !l.startsWith('#') && !l.startsWith('---'))?.trim().slice(0, 200) || '';

  // 9. Connect and load signer FIRST (WASM + SDK must be ready before Document creation)
  const sdk = await connectSdk();
  const { identityKey, signer } = await loadSigner(sdk, identityData);

  // 10. Create on-chain document (only schema-registered fields)
  console.log(`\n📝 Entry ID: ${entryId}`);
  console.log(`🔢 Entry #${entryNumber} | ${type} | category: ${category}`);
  console.log(`🔗 Previous: ${previousHash.slice(0, 12)}...`);
  console.log(`🌐 Policy: ${destinationPolicy.join(', ')}`);

  const sessionId = session || process.env.OPENCLAW_SESSION_ID || process.env.SESSION_ID || '';

  const doc = new Document({
    documentTypeName: 'journal_entry',
    dataContractId: contracts.contracts.journal,
    ownerId: identityData.identityId,
    properties: {
      entry_id: entryId,
      journal_type: type,
      category: category,
      content_hash: hash,
      previous_hash: previousHash,
      summary: autoSummary,
      public: isPublic,
      write_mode: 'tamper',
      content: '',
      // NOTE: related_entries and destination_policy are registered as byteArray in the
      // schema but the current testnet/evo-sdk cannot encode variable-length byte arrays
      // for on-chain writes (WASM converts Uint8Array to BigInt, platform rejects proof).
      // These fields are stored locally in receipts only. Re-evaluate after testnet upgrade.
    }
  });

  // 11. Broadcast to Dash
  console.log(`\n📡 Broadcasting to Dash...`);
  await sdk.documents.create({ document: doc, identityKey, signer });

  const docId = doc.id?.toString?.() || doc.id;
  console.log(`✅ Journal entry sealed! Document ID: ${docId}`);

  // 12. Update local state (rich metadata stays local)
  state.journal = journalState;
  journalState.counters.total = entryNumber;
  journalState.counters[type] = typeCounter;
  journalState.chain_heads.current = hash;
  journalState.entries[entryId] = {
    entry_number: entryNumber,
    type,
    category,
    content_hash: hash,
    previous_hash: previousHash,
    doc_id: docId,
    created_at: new Date().toISOString(),
    public: isPublic,
    destination_policy: destinationPolicy,
    session_id: sessionId,
    summary: autoSummary,
  };
  saveState(state);
  console.log(`💾 State updated`);

  // 13. Generate receipt (if enabled)
  if (opts.receipt !== false) {
    await generateJournalReceipt({
      entryId, type, category, hash, previousHash,
      entryNumber, docId, targetPath, sessionId,
      destinationPolicy, isPublic, autoSummary
    });
  }

  // 14. Summary
  if (opts.raw) {
    console.log(JSON.stringify({
      entry_id: entryId, entry_number: entryNumber, type, category,
      hash, previous_hash: previousHash, doc_id: docId,
      public: isPublic, destination_policy: destinationPolicy,
      summary: autoSummary
    }));
  } else {
    console.log(`\n--- Summary ---`);
    console.log(`Entry ID:  ${entryId}`);
    console.log(`Entry #:   ${entryNumber}`);
    console.log(`Type:      ${type}`);
    console.log(`Category:  ${category}`);
    console.log(`Summary:   ${autoSummary || '(none)'}`);
    console.log(`Hash:      ${hash}`);
    console.log(`Previous:  ${previousHash}`);
    console.log(`Doc ID:    ${docId}`);
    console.log(`Public:    ${isPublic}`);
    console.log(`Policy:    ${destinationPolicy.join(', ')}`);
  }
}

async function generateJournalReceipt({ entryId, type, category, hash, previousHash, entryNumber, docId, targetPath, sessionId, destinationPolicy, isPublic, autoSummary }) {
  const workspace = process.env.DASH_MEMORY_WORKSPACE || process.cwd();
  const receiptDir = path.join(workspace, '.seal-receipts', 'journal');

  if (!fs.existsSync(receiptDir)) {
    fs.mkdirSync(receiptDir, { recursive: true });
  }

  const receipt = {
    version: '1.0',
    type: 'journal',
    entry_id: entryId,
    journal_type: type,
    category,
    label: entryId.split(':').slice(1).join('-'),
    entry_number: entryNumber,
    dash_doc_id: docId,
    content_hash: hash,
    previous_hash: previousHash,
    sealed_at: new Date().toISOString(),
    session_id: sessionId,
    file_path: targetPath,
    file_hash: hash,
    write_mode: 'tamper',
    public: isPublic,
    summary: autoSummary,
    destination_policy: destinationPolicy,
    synced_1f916: false,
  };

  const receiptFile = path.join(receiptDir, `${entryId.replace(/:/g, '-')}.json`);
  fs.writeFileSync(receiptFile, JSON.stringify(receipt, null, 2));
  console.log(`📄 Receipt: ${receiptFile}`);
}
