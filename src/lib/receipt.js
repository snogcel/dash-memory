// src/lib/receipt.js — Shared receipt generation and management

import fs from 'fs';
import path from 'path';
import { resolveWorkspace } from './paths.js';

const RECEIPT_DIR_NAME = '.seal-receipts';

/**
 * Get the receipts directory path.
 * @param {string} [receiptDir] - Custom receipt directory override
 * @returns {string} Absolute path to receipts directory
 */
export function getReceiptDir(receiptDir) {
  const workspace = process.env.DASH_MEMORY_WORKSPACE || resolveWorkspace();
  return receiptDir || path.join(workspace, RECEIPT_DIR_NAME);
}

/**
 * Generate a seal receipt after successful on-chain write.
 */
export function generateSealReceipt({ label, sealNumber, hash, previousHash, docId, filePath, sessionId, synced1f916, receiptDir, onef916SealId }) {
  const dir = getReceiptDir(receiptDir);
  const sealDir = path.join(dir, 'seal');
  fs.mkdirSync(sealDir, { recursive: true });

  const receipt = {
    version: '1.0',
    type: 'seal',
    label,
    seal_number: sealNumber,
    dash_doc_id: docId,
    content_hash: hash,
    previous_hash: previousHash,
    sealed_at: new Date().toISOString(),
    session_id: sessionId || '',
    file_path: filePath || '',
    file_hash: hash,
    synced_1f916: !!synced1f916,
    ...(onef916SealId ? { onef916_seal_id: onef916SealId } : {}),
  };

  const receiptFile = path.join(sealDir, `${label}.json`);
  fs.writeFileSync(receiptFile, JSON.stringify(receipt, null, 2));
  console.log(`📄 Receipt: ${receiptFile}`);
  return receipt;
}

/**
 * Generate a journal receipt after successful on-chain write.
 */
export function generateJournalReceipt({ entryId, type, category, hash, previousHash, entryNumber, docId, filePath, sessionId, destinationPolicy, isPublic, summary, receiptDir }) {
  const dir = getReceiptDir(receiptDir);
  const journalDir = path.join(dir, 'journal');
  fs.mkdirSync(journalDir, { recursive: true });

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
    session_id: sessionId || '',
    file_path: filePath || '',
    file_hash: hash,
    write_mode: 'tamper',
    public: isPublic,
    summary: summary || '',
    destination_policy: destinationPolicy,
    synced_1f916: false,
  };

  const receiptFile = path.join(journalDir, `${entryId.replace(/:/g, '-')}.json`);
  fs.writeFileSync(receiptFile, JSON.stringify(receipt, null, 2));
  console.log(`📄 Receipt: ${receiptFile}`);
  return receipt;
}

/**
 * List all receipts of a given type.
 * @param {'seal'|'journal'|'all'} type
 * @param {string} [receiptDir]
 * @returns {Array<object>} Array of receipt objects with _file property
 */
export function listReceipts(type = 'all', receiptDir) {
  const dir = getReceiptDir(receiptDir);
  const results = [];

  const types = type === 'all' ? ['seal', 'journal'] : [type];

  for (const t of types) {
    const subDir = path.join(dir, t);
    if (!fs.existsSync(subDir)) continue;

    const files = fs.readdirSync(subDir).filter(f => f.endsWith('.json'));
    for (const f of files) {
      try {
        const receipt = JSON.parse(fs.readFileSync(path.join(subDir, f), 'utf8'));
        receipt._file = path.join(subDir, f);
        results.push(receipt);
      } catch {
        // Skip malformed receipts
      }
    }
  }

  return results.sort((a, b) => (a.sealed_at || '').localeCompare(b.sealed_at || ''));
}

/**
 * Load a single receipt by label or entry ID.
 */
export function loadReceipt(identifier, receiptDir) {
  const dir = getReceiptDir(receiptDir);

  // Try seal first, then journal
  for (const t of ['seal', 'journal']) {
    const subDir = path.join(dir, t);
    if (!fs.existsSync(subDir)) continue;

    // For journal, identifier might have colons — convert to filename
    const fileName = t === 'journal' ? `${identifier.replace(/:/g, '-')}.json` : `${identifier}.json`;
    const filePath = path.join(subDir, fileName);
    if (fs.existsSync(filePath)) {
      const receipt = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      receipt._file = filePath;
      return receipt;
    }
  }

  return null;
}
