// src/lib/crypto.js — Hashing utilities

import crypto from 'crypto';

export function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function hashFile(filePath, fs) {
  const content = fs.readFileSync(filePath, 'utf8');
  return { content, hash: sha256(content) };
}

export function hashDirectory(dirPath, fs, path) {
  const files = fs.readdirSync(dirPath)
    .filter(f => fs.statSync(path.join(dirPath, f)).isFile())
    .sort();
  const combined = files.map(f => fs.readFileSync(path.join(dirPath, f), 'utf8'))
    .join('\n---FILE_SEPARATOR---\n');
  return { content: combined, hash: sha256(combined), fileCount: files.length };
}
