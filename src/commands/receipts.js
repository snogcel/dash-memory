// src/commands/receipts.js — List, show, and verify receipts

import { listReceipts, loadReceipt } from '../lib/receipt.js';
import { loadIdentity, loadContracts, connectSdk } from '../lib/dash.js';

export function registerReceiptsCommand(program) {
  program
    .command('receipts')
    .description('List, show, and verify receipts')
    .option('--list', 'List all receipts')
    .option('--type <type>', 'Filter by type: seal, journal, or all', 'all')
    .option('--show <identifier>', 'Show details for a specific receipt')
    .option('--verify <identifier>', 'Verify a receipt against Dash')
    .option('--verify-all', 'Verify all receipts against Dash')
    .option('--receipt-dir <path>', 'Custom receipt directory')
    .option('--raw', 'Output raw JSON')
    .action(async (opts) => {
      try {
        await runReceipts(opts);
      } catch (err) {
        console.error('❌ Fatal:', err.message);
        process.exit(1);
      }
    });
}

async function runReceipts(opts) {
  const { list, show, verify, verifyAll, type, receiptDir, raw } = opts;

  // Default to --list if no action specified
  if (!list && !show && !verify && !verifyAll) {
    opts.list = true;
  }

  if (opts.list || verifyAll) {
    const receipts = listReceipts(type, receiptDir);

    if (receipts.length === 0) {
      console.log('📭 No receipts found.');
      return;
    }

    if (raw) {
      console.log(JSON.stringify(receipts.map(r => {
        const { _file, ...rest } = r;
        return rest;
      })));
      return;
    }

    console.log(`\n📋 ${receipts.length} receipt(s):\n`);

    const sealReceipts = receipts.filter(r => r.type === 'seal');
    const journalReceipts = receipts.filter(r => r.type === 'journal');

    if (sealReceipts.length > 0) {
      console.log('  🔒 Seal Receipts:');
      for (const r of sealReceipts) {
        console.log(`     ${r.label}  seal #${r.seal_number}  ${r.sealed_at?.slice(0, 16)}  ${r.content_hash?.slice(0, 12)}...`);
      }
    }

    if (journalReceipts.length > 0) {
      console.log('  📝 Journal Receipts:');
      for (const r of journalReceipts) {
        console.log(`     ${r.entry_id}  ${r.category}  ${r.sealed_at?.slice(0, 16)}  ${r.content_hash?.slice(0, 12)}...`);
      }
    }

    if (verifyAll) {
      console.log('\n🔍 Verifying against Dash...\n');
      await verifyReceipts(receipts, receiptDir);
    }

    return;
  }

  if (show) {
    const receipt = loadReceipt(show, receiptDir);
    if (!receipt) {
      console.error(`❌ Receipt not found: ${show}`);
      process.exit(1);
    }

    if (raw) {
      const { _file, ...rest } = receipt;
      console.log(JSON.stringify(rest, null, 2));
    } else {
      console.log(`\n📄 Receipt: ${show}\n`);
      for (const [key, value] of Object.entries(receipt)) {
        if (key === '_file') continue;
        console.log(`  ${key}: ${value}`);
      }
    }
    return;
  }

  if (verify) {
    const receipt = loadReceipt(verify, receiptDir);
    if (!receipt) {
      console.error(`❌ Receipt not found: ${verify}`);
      process.exit(1);
    }

    await verifyReceipts([receipt], receiptDir);
    return;
  }
}

async function verifyReceipts(receipts, receiptDir) {
  const identityData = loadIdentity();
  const contracts = loadContracts();
  const sdk = await connectSdk();

  let verified = 0;
  let failed = 0;
  let errors = 0;

  for (const receipt of receipts) {
    const docId = receipt.dash_doc_id;
    if (!docId) {
      console.log(`  ❓ ${receipt.label || receipt.entry_id}: no doc ID — skipped`);
      errors++;
      continue;
    }

    try {
      const contractId = receipt.type === 'seal'
        ? contracts.contracts.seal
        : contracts.contracts.journal;

      const result = await sdk.documents.get(contractId, identityData.identityId, docId);
      const doc = result?.data?.[0] || result?.data?.documents?.[0];

      if (!doc) {
        console.log(`  ❌ ${receipt.label || receipt.entry_id}: document not found on Dash`);
        failed++;
        continue;
      }

      const onChainHash = doc.properties?.content_hash;
      const match = onChainHash === receipt.content_hash;

      if (match) {
        console.log(`  ✅ ${receipt.label || receipt.entry_id}: verified (seal #${receipt.seal_number || receipt.entry_number})`);
        verified++;
      } else {
        console.log(`  ⚠️  ${receipt.label || receipt.entry_id}: HASH MISMATCH`);
        console.log(`     Receipt: ${receipt.content_hash?.slice(0, 16)}...`);
        console.log(`     On-chain: ${onChainHash?.slice(0, 16)}...`);
        failed++;
      }
    } catch (err) {
      console.log(`  ❌ ${receipt.label || receipt.entry_id}: error — ${err.message?.slice(0, 60)}`);
      errors++;
    }
  }

  console.log(`\n--- Verification ---`);
  console.log(`✅ Verified: ${verified}  ❌ Failed: ${failed}  ❓ Errors: ${errors}`);
}
