// src/commands/check.js — Verify a file against its last seal

import fs from 'fs';
import path from 'path';
import { hashFile, hashDirectory } from '../lib/crypto.js';
import { loadState } from '../lib/state.js';

export function registerCheckCommand(program) {
  program
    .command('check')
    .description('Verify a file against its last seal')
    .requiredOption('-l, --label <string>', 'Label to check against')
    .requiredOption('-f, --file <path>', 'File or directory to verify')
    .option('--raw', 'Output raw JSON')
    .action((opts) => {
      try {
        runCheck(opts);
      } catch (err) {
        console.error('❌ Fatal:', err.message);
        process.exit(1);
      }
    });
}

function runCheck(opts) {
  const { label, file } = opts;

  // Resolve file path relative to cwd
  let targetPath = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  const isDir = fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();

  if (!fs.existsSync(targetPath)) {
    console.error(`❌ File not found: ${targetPath}`);
    process.exit(1);
  }

  // 1. Hash current content
  const { hash, fileCount } = isDir ? hashDirectory(targetPath, fs, path) : hashFile(targetPath, fs);
  console.log(`\n📎 ${isDir ? 'Directory' : 'File'}: ${targetPath}`);
  console.log(`🔐 Current hash: ${hash}`);
  if (isDir) console.log(`   (${fileCount} files concatenated)`);

  // 2. Load state
  const state = loadState();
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

  const match = hash === lastSeal.content_hash;

  if (opts.raw) {
    console.log(JSON.stringify({ label, match, current_hash: hash, sealed_hash: lastSeal.content_hash, seal_number: lastSeal.seal_number }));
  } else if (match) {
    console.log(`\n✅ MATCH — Memory file is intact (matches seal #${lastSeal.seal_number})`);
  } else {
    console.log(`\n⚠️  MISMATCH — Memory file has changed since seal #${lastSeal.seal_number}`);
    console.log(`\n   Possible causes:`);
    console.log(`   • Legitimate edit (re-seal with: dash-memory seal -l ${label} -f ${file})`);
    console.log(`   • External modification (investigate!)`);
    console.log(`   • File corruption`);
  }
}
