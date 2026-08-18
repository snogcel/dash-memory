// src/lib/paths.js — Path resolution for global/local installs

import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '../..');

// Config file location
const CONFIG_DIR = path.join(os.homedir(), '.config', 'dash-memory');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

// Resolve workspace: env var > config file > walk up from cwd > fallback to cwd
export function resolveWorkspace() {
  // 1. Environment variable
  if (process.env.DASH_MEMORY_WORKSPACE) {
    return process.env.DASH_MEMORY_WORKSPACE;
  }

  // 2. Config file
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (config.workspace) return config.workspace;
    } catch {}
  }

  // 3. Walk up from cwd looking for memory/ directory + AGENTS.md
  let dir = process.cwd();
  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(path.join(dir, 'memory')) && fs.existsSync(path.join(dir, 'AGENTS.md'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  // 4. Fall back to cwd
  return process.cwd();
}

export function resolveSecretsDir(workspace) {
  return path.join(workspace || resolveWorkspace(), '.secrets');
}

// Always use ~/.config/dash-memory/ for state — single source of truth
export function resolveStateFile() {
  return path.join(CONFIG_DIR, 'seal-state.json');
}

// Contracts file: look in workspace first, then pkg root
export function resolveContractsFile(workspace) {
  const ws = workspace || resolveWorkspace();
  const wsContracts = path.join(ws, 'openclaw-dash-memory', 'REGISTERED_CONTRACTS.json');
  if (fs.existsSync(wsContracts)) return wsContracts;
  return path.join(PKG_ROOT, 'REGISTERED_CONTRACTS.json');
}

// Seal-check config: look in workspace first, then pkg root
export function resolveCheckConfig(workspace) {
  const ws = workspace || resolveWorkspace();
  const wsConfig = path.join(ws, 'openclaw-dash-memory', 'seal-check-config.json');
  if (fs.existsSync(wsConfig)) return wsConfig;
  return path.join(PKG_ROOT, 'seal-check-config.json');
}

// Seal-check status: always in config dir
export function resolveCheckStatus() {
  return path.join(CONFIG_DIR, 'seal-check-status.json');
}

export { PKG_ROOT, CONFIG_DIR, CONFIG_FILE };
