#!/usr/bin/env node
// register-v4.js — Register v4 contracts with `required` fields from the start
//
// Creates fresh seal, attestation, and journal contracts on testnet.
// Uses CRITICAL security level key (ID 2) for contract operations.
//
// Usage: node scripts/register-v4.js [--dry-run]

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

// Schema files and their document type names
const CONTRACTS_TO_REGISTER = [
  { name: 'seal', schemaFile: 'seal.json', docType: 'seal_entry' },
  { name: 'attestation', schemaFile: 'attestation.json', docType: 'attestation' },
  { name: 'journal', schemaFile: 'journal.json', docType: 'journal_entry' },
];

async function main() {
  console.log(`\n🚀 Register v4 contracts (with required fields)${DRY_RUN ? ' (DRY RUN)' : ''}\n`);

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

  // Use CRITICAL key (ID 2) for contract operations
  const criticalKeyData = identityData.identityKeys.find(k => k.id === 2);
  if (!criticalKeyData) { console.error('❌ No CRITICAL key (ID 2)'); process.exit(1); }
  const identityKey = identity.getPublicKeyById(2);
  if (!identityKey) { console.error('❌ CRITICAL key not found on chain'); process.exit(1); }

  const signer = new IdentitySigner();
  signer.addKeyFromWif(criticalKeyData.privateKeyWif);

  console.log(`🔑 Identity: ${identityData.identityId}`);

  // Get starting nonce
  let nonce = await sdk.identities.nonce(identityData.identityId);
  console.log(`📊 Current nonce: ${nonce}\n`);

  const newContractIds = {};

  for (const contract of CONTRACTS_TO_REGISTER) {
    console.log(`\n--- Registering: ${contract.name} ---`);

    // Load schema
    const schemaPath = path.join(SCHEMAS_DIR, contract.schemaFile);
    const schemaRaw = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
    const docSchema = schemaRaw[contract.docType];

    if (!docSchema) {
      console.log(`   ❌ Schema type "${contract.docType}" not found in ${contract.schemaFile}`);
      continue;
    }

    console.log(`   📝 Schema loaded (${docSchema.properties ? Object.keys(docSchema.properties).length : 0} properties)`);
    console.log(`   📝 Required: ${JSON.stringify(docSchema.required)}`);

    if (DRY_RUN) {
      console.log(`   🔍 DRY RUN — would register with nonce ${nonce}`);
      nonce += 1n;
      newContractIds[contract.name] = '(dry-run)';
      continue;
    }

    // Build schemas object: { documentTypeName: schema }
    const schemas = { [contract.docType]: docSchema };

    // Create DataContract
    nonce += 1n;
    const dataContract = new DataContract({
      ownerId: identityData.identityId,
      identityNonce: nonce,
      schemas,
      fullValidation: false
    });

    console.log(`   📤 Publishing with nonce ${nonce}...`);

    try {
      const result = await sdk.contracts.publish({ dataContract, identityKey, signer });
      const contractId = result?.getId?.()?.toString?.() || result?.id?.toString?.() || 'unknown';
      console.log(`   ✅ Registered! Contract ID: ${contractId}`);
      newContractIds[contract.name] = contractId;
    } catch (e) {
      console.log(`   ❌ Failed: ${e.message?.slice(0, 200)}`);
    }
  }

  // Summary
  console.log('\n\n=== REGISTRATION SUMMARY ===');
  for (const [name, id] of Object.entries(newContractIds)) {
    console.log(`✅ ${name}: ${id}`);
  }

  if (!DRY_RUN && Object.keys(newContractIds).length > 0) {
    // Load existing contracts for merge
    const existing = JSON.parse(fs.readFileSync(CONTRACTS_FILE, 'utf8'));

    // Update with new v4 IDs (keep old v3 IDs archived)
    const updated = {
      ...existing,
      contracts: {
        ...existing.contracts,
        ...newContractIds,
      },
      // Archive v3 IDs
      v3_archive: {
        seal: existing.contracts.seal,
        attestation: existing.contracts.attestation,
        journal: existing.contracts.journal,
      }
    };

    fs.writeFileSync(CONTRACTS_FILE, JSON.stringify(updated, null, 2));
    console.log(`\n💾 Updated ${CONTRACTS_FILE}`);

    // Reset seal state since we're on new contracts
    const stateFile = path.join(ROOT, 'seal-state.json');
    if (fs.existsSync(stateFile)) {
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      state.v3_last_seals = { ...state.last_seals };
      state.last_seals = {};
      state.note = 'Reset for v4 contract migration — v3 seals archived';
      fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
      console.log(`💾 Reset ${stateFile} (v3 state archived)`);
    }
  }

  const failures = CONTRACTS_TO_REGISTER.length - Object.keys(newContractIds).length;
  if (failures > 0) {
    console.log(`\n⚠️  ${failures} contract(s) failed to register`);
    process.exit(1);
  } else if (!DRY_RUN) {
    console.log('\n✅ All v4 contracts registered successfully');
  }
}

main().catch(err => {
  console.error('❌ Fatal:', err.message);
  process.exit(1);
});
