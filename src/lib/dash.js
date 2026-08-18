// src/lib/dash.js — Dash Platform connection, identity, and chain recovery

import { EvoSDK, Document, IdentitySigner } from '@dashevo/evo-sdk';
import { initSync } from '@dashevo/wasm-sdk/compressed';
import fs from 'fs';
import path from 'path';
import { resolveSecretsDir, resolveContractsFile } from './paths.js';

const WASM_PATH = path.join(path.dirname(new URL(import.meta.url).pathname), '../../node_modules/@dashevo/wasm-sdk/dist/raw/wasm_sdk_bg.wasm');

let wasmInitialized = false;

export function initWasm() {
  if (!wasmInitialized) {
    initSync(fs.readFileSync(WASM_PATH));
    wasmInitialized = true;
  }
}

export function loadIdentity(workspace) {
  const secretsDir = workspace
    ? path.join(workspace, '.secrets')
    : resolveSecretsDir(workspace || process.cwd());
  const identityFile = fs.readdirSync(secretsDir).find(f => f.startsWith('dash-identity-') && f.endsWith('.json'));
  if (!identityFile) {
    throw new Error('No identity file found in .secrets/');
  }
  return JSON.parse(fs.readFileSync(path.join(secretsDir, identityFile), 'utf8'));
}

export function loadContracts() {
  return JSON.parse(fs.readFileSync(resolveContractsFile(), 'utf8'));
}

export async function connectSdk() {
  initWasm();
  const sdk = EvoSDK.testnetTrusted({ settings: { timeoutMs: 30000 } });
  await sdk.connect();
  return sdk;
}

export async function loadSigner(sdk, identityData) {
  const identity = await sdk.identities.fetch(identityData.identityId);
  if (!identity) throw new Error('Identity not found on chain');

  const highKeyData = identityData.identityKeys.find(k => k.id === 1);
  if (!highKeyData) throw new Error('No HIGH key in identity file');

  const identityKey = identity.getPublicKeyById(1);
  if (!identityKey) throw new Error('HIGH key not found on chain');

  const signer = new IdentitySigner();
  signer.addKeyFromWif(highKeyData.privateKeyWif);

  return { identity, identityKey, signer };
}

export async function getMaxSealNumbers(sdk, sealContractId, identityId) {
  const response = await sdk.documents.query({
    dataContractId: sealContractId,
    documentTypeName: 'seal_entry',
    where: [['$ownerId', '==', identityId]],
    orderBy: [['seal_number', 'desc']],
    limit: 50
  });

  const maxByLabel = {};
  for (const doc of response.values()) {
    if (!doc?.toObject) continue;
    const obj = doc.toObject();
    const label = typeof obj.label === 'string' ? obj.label : '';
    const sealNumber = typeof obj.seal_number === 'bigint'
      ? Number(obj.seal_number)
      : Number(obj.seal_number || 0);
    const contentHash = obj.content_hash || '';

    if (label && (!maxByLabel[label] || sealNumber > maxByLabel[label].seal_number)) {
      maxByLabel[label] = { seal_number: sealNumber, content_hash: contentHash };
    }
  }

  return maxByLabel;
}
