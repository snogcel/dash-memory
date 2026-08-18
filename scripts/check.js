#!/usr/bin/env node
// check.js — Verify a memory file against its last seal
// Phase 2 of SEAL_IMPLEMENTATION_PLAN.md
//
// Usage:
//   node scripts/check.js --label memory-md --file ../../MEMORY.md
//   node scripts/check.js --label daily-2026-08-16 --file ../../memory/2026-08-16.md

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- Paths ---
const ROOT = path.resolve(__dirname, '..');
const STATE_FILE = path.join(ROOT, 'seal-state.json');

// --- Parse args ---
function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]?.replace(/^--/, '');
    const val = args[i + 1];
    if (key && val) opts[key] = val;
  }
  if (!opts.label || !opts.file) {
    console.error('Usage: node check.js --label <string> --file <path>');
    process.exit(1);
  }
  return opts;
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

// --- Main ---
function main() {
  const opts = parseArgs();
  const { label, file } = opts;

  // Resolve file path relative to cwd
  let targetPath = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  const isDir = fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();

  if (!fs.existsSync(targetPath)) {
    console.error(`❌ File not found: ${targetPath}`);
    process.exit(1);
  }

  // 1. Hash current content
  const { hash, fileCount } = isDir ? hashDirectory(targetPath) : hashFile(targetPath);
  console.log(`\n📎 ${isDir ? 'Directory' : 'File'}: ${targetPath}`);
  console.log(`🔐 Current hash: ${hash}`);
  if (isDir) console.log(`   (${fileCount} files concatenated)`);

  // 2. Load state
  if (!fs.existsSync(STATE_FILE)) {
    console.error(`❌ No seal state found at ${STATE_FILE}`);
    console.error(`   Run seal.js first to create an initial seal.`);
    process.exit(1);
  }

  const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const lastSeal = state.last_seals[label];

  if (!lastSeal) {
    console.error(`❌ No seal found for label "${label}"`);
    console.error(`   Available labels: ${Object.keys(state.last_seals).join(', ') || '(none)'}`);
    process.exit(1);
  }

  // 3. Compare
  console.log(`📦 Last seal:    #${lastSeal.seal_number}`);
  console.log(`🔐 Sealed hash:  ${lastSeal.content_hash}`);
  console.log(`📅 Sealed at:    ${lastSeal.sealed_at}`);
  console.log(`📄 Doc ID:       ${lastSeal.doc_id || '(unknown)'}`);

  if (hash === lastSeal.content_hash) {
    console.log(`\n✅ MATCH — Memory file is intact (matches seal #${lastSeal.seal_number})`);
    process.exit(0);
  } else {
    console.log(`\n⚠️  MISMATCH — Memory file has changed since seal #${lastSeal.seal_number}`);
    console.log(`\n   Possible causes:`);
    console.log(`   • Legitimate edit (re-seal with: node scripts/seal.js --label ${label} --file ${file})`);
    console.log(`   • External modification (investigate!)`);
    console.log(`   • File corruption`);
    process.exit(0);  // informational, not an error — agent decides what to do
  }
}

main();
