// src/commands/status.js — Batch integrity check for sealed memory files

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { loadState } from '../lib/state.js';
import { resolveWorkspace, resolveCheckConfig, resolveCheckStatus } from '../lib/paths.js';

const WORKSPACE = resolveWorkspace();
const CONFIG_FILE = resolveCheckConfig();
const STATUS_FILE = resolveCheckStatus();

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function getTodayTomorrow() {
  const now = new Date();
  const fmt = (d) => d.toISOString().slice(0, 10);
  const today = fmt(now);
  const yesterday = fmt(new Date(now.getTime() - 86400000));
  return [today, yesterday];
}

function checkFile(label, filePath) {
  if (!fs.existsSync(filePath)) {
    return { status: 'missing', label, file: path.relative(WORKSPACE, filePath) };
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const currentHash = sha256(content);

  const state = loadState();
  const lastSeal = state.last_seals[label];

  if (!lastSeal) {
    return { status: 'never_sealed', label, file: path.relative(WORKSPACE, filePath) };
  }

  if (currentHash === lastSeal.content_hash) {
    return {
      status: 'match',
      label,
      file: path.relative(WORKSPACE, filePath),
      seal_number: lastSeal.seal_number,
      sealed_at: lastSeal.sealed_at
    };
  } else {
    return {
      status: 'mismatch',
      label,
      file: path.relative(WORKSPACE, filePath),
      seal_number: lastSeal.seal_number,
      sealed_at: lastSeal.sealed_at,
      current_hash: currentHash,
      sealed_hash: lastSeal.content_hash,
      doc_id: lastSeal.doc_id
    };
  }
}

export function registerStatusCommand(program) {
  program
    .command('status')
    .description('Batch integrity check for sealed memory files')
    .option('--raw', 'Output raw JSON')
    .action((opts) => {
      try {
        runStatus(opts);
      } catch (err) {
        console.error('❌ Fatal:', err.message);
        process.exit(1);
      }
    });
}

function runStatus(opts) {
  if (!fs.existsSync(CONFIG_FILE)) {
    console.error(`No config at ${CONFIG_FILE}`);
    process.exit(1);
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  const results = {};
  const mismatches = [];

  for (const entry of config.labels) {
    if (entry.filePattern) {
      const dates = getTodayTomorrow();
      for (const dateStr of dates) {
        const label = `${entry.label}-${dateStr}`;
        const filePath = path.join(WORKSPACE, entry.filePattern.replace('YYYY-MM-DD', dateStr));
        const result = checkFile(label, filePath);
        results[label] = result;
        if (result.status === 'mismatch') mismatches.push(result);
      }
    } else {
      const filePath = path.join(WORKSPACE, entry.file);
      const result = checkFile(entry.label, filePath);
      results[entry.label] = result;
      if (result.status === 'mismatch') mismatches.push(result);
    }
  }

  const status = {
    checked_at: new Date().toISOString(),
    results,
    has_mismatches: mismatches.length > 0,
    mismatch_count: mismatches.length,
    mismatches: mismatches.map(m => ({
      label: m.label,
      file: m.file,
      seal_number: m.seal_number,
      sealed_at: m.sealed_at
    }))
  };

  fs.writeFileSync(STATUS_FILE, JSON.stringify(status, null, 2));

  const matchCount = Object.values(results).filter(r => r.status === 'match').length;
  const missingCount = Object.values(results).filter(r => r.status === 'missing' || r.status === 'never_sealed').length;

  if (opts.raw) {
    console.log(JSON.stringify(status));
  } else {
    console.log(`Seal check: ${matchCount} ok, ${mismatches.length} mismatches, ${missingCount} missing/never-sealed`);

    if (mismatches.length > 0) {
      console.log('\nMISMATCHES:');
      for (const m of mismatches) {
        console.log(`  ⚠️  ${m.label} (${m.file}) — sealed #${m.seal_number} at ${m.sealed_at}`);
      }
      console.log('\nDO NOT AUTO-RESEAL. Investigate and reseal manually if legitimate.');
    }
  }
}
