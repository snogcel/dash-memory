// src/lib/state.js — Seal state management

import fs from 'fs';
import path from 'path';
import { resolveStateFile } from './paths.js';

let _stateFile = null;

function getStateFile() {
  if (!_stateFile) _stateFile = resolveStateFile();
  return _stateFile;
}

export function loadState() {
  const stateFile = getStateFile();
  if (fs.existsSync(stateFile)) {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  }
  return { last_seals: {} };
}

export function saveState(state) {
  const stateFile = getStateFile();
  const dir = path.dirname(stateFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}
