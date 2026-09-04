#!/usr/bin/env node
// seal-check.js — Integrity check for sealed memory files
// Runs as a cron job, writes results to seal-check-status.json
// Does NOT auto-reseal — alerts only. Human decides what to do.
//
// Usage: node seal-check.js

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- Paths ---
const ROOT = path.resolve(__dirname, '..');
const WORKSPACE = path.resolve(ROOT, '..');
const STATE_FILE = path.join(ROOT, 'seal-state.json');
const CONFIG_FILE = path.join(ROOT, 'seal-check-config.json');
const STATUS_FILE = path.join(ROOT, 'seal-check-status.json');

// --- Hashing ---
function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function hashDirectory(dirPath) {
  const files = fs.readdirSync(dirPath)
    .filter(f => fs.statSync(path.join(dirPath, f)).isFile())
    .sort();
  const parts = files.map(f => fs.readFileSync(path.join(dirPath, f), 'utf8'));
  const combined = parts.join('\n---FILE_SEPARATOR---\n');
  return sha256(combined);
}

// --- Pattern matching ---
// Extract the directory and filename pattern from a filePattern like "memory/YYYY-MM-DD.md"
function parseFilePattern(filePattern) {
  const parts = filePattern.split('/');
  const fileName = parts.pop();
  const dir = path.join(WORKSPACE, ...parts);
  return { dir, fileName };
}

// Find all files matching a pattern like YYYY-MM-DD.md in a directory
function findMatchingFiles(dir, fileNamePattern) {
  if (!fs.existsSync(dir)) return [];
  const regex = new RegExp('^' + fileNamePattern
    .replace(/YYYY/g, '(\\d{4})')
    .replace(/MM/g, '(\\d{2})')
    .replace(/DD/g, '(\\d{2})')
    .replace(/\./g, '\\\.') + '$');
  return fs.readdirSync(dir)
    .filter(f => regex.test(f))
    .sort();
}

// --- Extract writer from file header ---
function extractWriter(content) {
  const match = content.match(/^<!--\s*writer:\s*(.+?)\s*-->/m);
  return match ? match[1] : null;
}

// --- Check a single file ---
function checkFile(label, filePath) {
  if (!fs.existsSync(filePath)) {
    return { status: 'missing', label, file: path.relative(WORKSPACE, filePath) };
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const currentHash = sha256(content);
  const writer = extractWriter(content);

  // Load seal state
  if (!fs.existsSync(STATE_FILE)) {
    return { status: 'no_state', label, file: path.relative(WORKSPACE, filePath) };
  }

  const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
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
      sealed_at: lastSeal.sealed_at,
      writer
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
      doc_id: lastSeal.doc_id,
      writer
    };
  }
}

// --- Check a directory ---
function checkDir(label, dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return { status: 'missing', label, file: path.relative(WORKSPACE, dirPath) };
  }

  const currentHash = hashDirectory(dirPath);

  // Find most recent writer from files in directory
  let mostRecentWriter = null;
  let mostRecentMtime = 0;
  const files = fs.readdirSync(dirPath).filter(f => fs.statSync(path.join(dirPath, f)).isFile());
  for (const f of files) {
    const filePath = path.join(dirPath, f);
    const content = fs.readFileSync(filePath, 'utf8');
    const writer = extractWriter(content);
    const stat = fs.statSync(filePath);
    if (writer && stat.mtimeMs > mostRecentMtime) {
      mostRecentMtime = stat.mtimeMs;
      mostRecentWriter = writer;
    }
  }

  // Load seal state
  if (!fs.existsSync(STATE_FILE)) {
    return { status: 'no_state', label, file: path.relative(WORKSPACE, dirPath) };
  }

  const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const lastSeal = state.last_seals[label];

  if (!lastSeal) {
    return { status: 'never_sealed', label, file: path.relative(WORKSPACE, dirPath) };
  }

  if (currentHash === lastSeal.content_hash) {
    return {
      status: 'match',
      label,
      file: path.relative(WORKSPACE, dirPath),
      seal_number: lastSeal.seal_number,
      sealed_at: lastSeal.sealed_at,
      writer: mostRecentWriter
    };
  } else {
    return {
      status: 'mismatch',
      label,
      file: path.relative(WORKSPACE, dirPath),
      seal_number: lastSeal.seal_number,
      sealed_at: lastSeal.sealed_at,
      current_hash: currentHash,
      sealed_hash: lastSeal.content_hash,
      doc_id: lastSeal.doc_id,
      writer: mostRecentWriter
    };
  }
}

// --- Main ---
function main() {
  if (!fs.existsSync(CONFIG_FILE)) {
    console.error(`No config at ${CONFIG_FILE}`);
    process.exit(1);
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  const results = {};
  const mismatches = [];

  for (const entry of config.labels) {
    if (entry.filePattern) {
      // Dynamic pattern — find all matching files
      const { dir, fileName } = parseFilePattern(entry.filePattern);
      const matchingFiles = findMatchingFiles(dir, fileName);
      for (const file of matchingFiles) {
        const dateStr = file.replace(/\.md$/, '');
        const label = `${entry.label}-${dateStr}`;
        const filePath = path.join(dir, file);
        const result = checkFile(label, filePath);
        results[label] = result;
        if (result.status === 'mismatch') mismatches.push(result);
      }
      // Also check sealed files that no longer exist on disk
      const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : { last_seals: {} };
      for (const [label, seal] of Object.entries(state.last_seals)) {
        if (label.startsWith(entry.label + '-') && !results[label]) {
          results[label] = { status: 'missing', label, file: entry.filePattern.replace('YYYY-MM-DD', label.replace(entry.label + '-', '')) };
        }
      }
    } else if (entry.isDir) {
      // Directory — hash contents like seal.js does
      const dirPath = path.join(WORKSPACE, entry.file);
      const result = checkDir(entry.label, dirPath);
      results[entry.label] = result;
      if (result.status === 'mismatch') mismatches.push(result);
    } else {
      // Static file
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
      sealed_at: m.sealed_at,
      writer: m.writer || null
    }))
  };

  fs.writeFileSync(STATUS_FILE, JSON.stringify(status, null, 2));

  // Console output for cron logs
  const matchCount = Object.values(results).filter(r => r.status === 'match').length;
  const missingCount = Object.values(results).filter(r => r.status === 'missing' || r.status === 'never_sealed').length;

  console.log(`Seal check: ${matchCount} ok, ${mismatches.length} mismatches, ${missingCount} missing/never-sealed`);

  if (mismatches.length > 0) {
    console.log('\nMISMATCHES:');
    for (const m of mismatches) {
      const writerInfo = m.writer ? ` [writer: ${m.writer}]` : '';
      console.log(`  ⚠️  ${m.label} (${m.file}) — sealed #${m.seal_number} at ${m.sealed_at}${writerInfo}`);
    }
    console.log('\nDO NOT AUTO-RESEAL. Investigate and reseal manually if legitimate.');
  }
}

main();
