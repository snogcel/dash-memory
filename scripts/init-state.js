#!/usr/bin/env node
// init-state.js — Initialize seal-state.json with empty state
// Run once before first seal.

const fs = require('fs');
const path = require('path');

const STATE_FILE = path.join(__dirname, '..', 'seal-state.json');

if (fs.existsSync(STATE_FILE)) {
  const existing = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  const labels = Object.keys(existing.last_seals || {});
  if (labels.length > 0) {
    console.log(`⚠️  State file already exists with ${labels.length} seal(s): ${labels.join(', ')}`);
    console.log(`   Delete it first if you want a fresh start.`);
    process.exit(0);
  }
}

const initialState = {
  last_seals: {},
  created_at: new Date().toISOString(),
};

fs.writeFileSync(STATE_FILE, JSON.stringify(initialState, null, 2));
console.log(`✅ Initialized: ${STATE_FILE}`);
