// src/lib/discover.js — Discover memory files to seal

import fs from 'fs';
import path from 'path';
import { resolveWorkspace } from './paths.js';

let _workspace = null;

export function getWorkspace() {
  if (!_workspace) _workspace = resolveWorkspace();
  return _workspace;
}

export function discoverFiles() {
  const workspace = getWorkspace();
  const files = [];
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);

  // MEMORY.md is NOT sealed — dreaming cron would break hashes.
  for (const date of [today, yesterday]) {
    const dailyLog = path.join(workspace, 'memory', `${date}.md`);
    if (fs.existsSync(dailyLog)) {
      files.push({ label: `daily-${date}`, path: dailyLog, type: 'file' });
    }
  }

  const highlightsDir = path.join(workspace, 'memory', 'highlights');
  if (fs.existsSync(highlightsDir) && fs.statSync(highlightsDir).isDirectory()) {
    files.push({ label: 'memory-highlights', path: highlightsDir, type: 'dir' });
  }

  const projectsDir = path.join(workspace, 'memory', 'projects');
  if (fs.existsSync(projectsDir) && fs.statSync(projectsDir).isDirectory()) {
    files.push({ label: 'memory-projects', path: projectsDir, type: 'dir' });
  }

  return files;
}

export { getWorkspace as WORKSPACE };
