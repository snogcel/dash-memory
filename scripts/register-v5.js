#!/usr/bin/env node
// register-v5.js — Re-register journal contract with simplified fields
//
// v5 changes from v4:
// - REMOVED: related_entries (variable-length array, not needed for v1)
// - CHANGED: destination_policy from byteArray array to plain string
// - Fixes testnet encoding issues, enables on-chain destination policy
//
// Only the journal contract is re-registered. Seal and attestation unchanged.
//
// Usage: node scripts/register-v5.js [--dry-run]

import { DataContract, EvoSDK, IdentitySigner } from '@dashevo/evo-sdk';
import { initSync } from '@dashevo/wasm-sdk/compressed';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SECRETS_DIR = path.join(ROOT, '..', '.secrets');
const CONTRACTS_FILE = path.join(ROOT, 'REGISTERED_CONTRACTS.json');
const SCHEMAS_DIR = path.join(ROOT, 'schemas');
const WASM_PATH = path.join(ROOT, 'node_modules', '@dashevo', 'wasm-sdk', 'dist', 'raw', 'wasm_sdk_bg.wasm');

initSync(fs.readFileSync(WASM_PATH));

const DRY_RUN = process.argv.includes('--dry-run');

async function main() {
  console.log(`\n🚀 Register v5 journal contract${DRY_RUN ? ' (DRY RUN)' : ''}\n`);
  console.log('Changes from v4:');
  console.log('  - REMOVED: related_entries (variable-length array)');
  console.log('  - CHANGED: destination_policy from byteArray → string\n');

  // Load identity
  const identityFile = fs.readdirSync(SECRETS_DIR).find(f => f.startsWith('dash-identity-') && f.endsWith('.json'));
  if (!identityFile) { console.error('❌ No identity file'); process.exit(1); }
  const identityData = JSON.parse(fs.readFileSync(path.join(SECRETS_DIR, identityFile), 'utf8'));

  // Connect
  const sdk = EvoSDK.testnetTrusted({ settings: { timeoutMs: 30000 } });
  await sdk.connect();
  console.log('✅ Connected to testnet');

  // Load identity + signer
  const identity = await sdk.identities.fetch(identityData.identityId);
  if (!identity) { console.error('❌ Identity not found'); process.exit(1); }

  const criticalKeyData = identityData.identityKeys.find(k => k.id === 2);
  if (!criticalKeyData) { console.error('❌ No CRITICAL key (ID 2)'); process.exit(1); }
  const identityKey = identity.getPublicKeyById(2);
  if (!identityKey) { console.error('❌ CRITICAL key not found on chain'); process.exit(1); }

  const signer = new IdentitySigner();
  signer.addKeyFromWif(criticalKeyData.privateKeyWif);

  console.log(`🔑 Identity: ${identityData.identityId}`);

  let nonce = await sdk.identities.nonce(identityData.identityId);
  console.log(`📊 Current nonce: ${nonce}\n`);

  // Load journal schema
  const schemaPath = path.join(SCHEMAS_DIR, 'journal.json');
  const schemaRaw = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const docSchema = schemaRaw['journal_entry'];

  console.log(`📝 Journal schema loaded (${Object.keys(docSchema.properties).length} properties)`);
  console.log(`📝 Required: ${JSON.stringify(docSchema.required)}`);
  console.log(`📝 destination_policy: ${JSON.stringify(docSchema.properties.destination_policy)}`);

  if (DRY_RUN) {
    console.log(`\n🔍 DRY RUN — would register with nonce ${nonce + 1n}`);
    return;
  }

  // Build schemas object
  const schemas = { 'journal_entry': docSchema };

  // Create DataContract
  nonce += 1n;
  const dataContract = new DataContract({
    ownerId: identityData.identityId,
    identityNonce: nonce,
    schemas,
    fullValidation: false
  });

  console.log(`\n📤 Publishing with nonce ${nonce}...`);

  try {
    const result = await sdk.contracts.publish({ dataContract, identityKey, signer });
    const contractId = result?.getId?.()?.toString?.() || result?.id?.toString?.() || 'unknown';
    console.log(`\n✅ Registered! Contract ID: ${contractId}`);

    // Update REGISTERED_CONTRACTS.json
    const existing = JSON.parse(fs.readFileSync(CONTRACTS_FILE, 'utf8'));
    const v4JournalId = existing.contracts.journal;

    const updated = {
      ...existing,
      contracts: {
        ...existing.contracts,
        journal: contractId,
      },
      previous_versions: {
        ...existing.previous_versions,
        v4: {
          ...existing.previous_versions?.v4,
          journal: v4JournalId,
        }
      }
    };

    fs.writeFileSync(CONTRACTS_FILE, JSON.stringify(updated, null, 2));
    console.log(`💾 Updated ${CONTRACTS_FILE}`);
    console.log(`   v4 journal ID archived: ${v4JournalId}`);
    console.log(`   v5 journal ID: ${contractId}`);

  } catch (e) {
    console.error(`\n❌ Failed: ${e.message?.slice(0, 300)}`);
    process.exit(1);
  }

  console.log('\n✅ Journal contract v5 registered successfully');
}

main().catch(err => {
  console.error('❌ Fatal:', err.message);
  process.exit(1);
});
