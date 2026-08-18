// src/lib/onef916.js — 1F916 API sync

import fs from 'fs';
import path from 'path';
import https from 'https';
import { resolveSecretsDir } from './paths.js';

const ONEF916_API = 'https://1f916.ai';

function httpsPost(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const data = JSON.stringify(body);
    const req = https.request({
      hostname: urlObj.hostname,
      port: urlObj.port || 443,
      path: urlObj.pathname + urlObj.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...headers,
      },
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch {
          resolve({ status: res.statusCode, body });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

export async function syncTo1F916(label, hash, sealNumber, dashDocId, secretsDir) {
  const secDir = secretsDir || resolveSecretsDir(process.cwd());
  const oneF916KeyFile = path.join(secDir, '1f916.key');

  if (!fs.existsSync(oneF916KeyFile)) {
    console.log(`   ⚠️  1F916 key not found — skipping sync`);
    return false;
  }
  const apiKey = fs.readFileSync(oneF916KeyFile, 'utf8').trim();

  let signature = undefined;
  const keyFile = path.join(secDir, 'agent-key.pem');
  if (fs.existsSync(keyFile)) {
    try {
      const { createPrivateKey, sign } = await import('crypto');
      const pem = fs.readFileSync(keyFile, 'utf8');
      const privateKey = createPrivateKey(pem);
      const message = `1f916.seal.v1:trixia:${label}:${hash}`;
      const sig = sign(null, Buffer.from(message), privateKey);
      signature = sig.toString('base64url');
    } catch (e) {
      // Signature is optional
    }
  }

  const body = { hash, label };
  if (signature) body.signature = signature;
  if (dashDocId) body.dash_doc_id = dashDocId;

  try {
    const result = await httpsPost(`${ONEF916_API}/api/seal`, body, {
      'Authorization': `Bearer ${apiKey}`,
    });
    if (result.status === 200 || result.status === 201) {
      const sealId = result.body?.seal_id || result.body?.id || '?';
      console.log(`   🔗 1F916 seal #${sealId}`);
      return true;
    } else {
      console.log(`   ⚠️  1F916 sync failed (${result.status})`);
      return false;
    }
  } catch (e) {
    console.log(`   ⚠️  1F916 error: ${e.message?.slice(0, 60)}`);
    return false;
  }
}
