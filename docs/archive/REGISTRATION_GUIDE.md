# Data Contract Registration — Testnet

> ✅ Registration complete 2026-08-15.
> Owner: Jon (execution), Trixia (verification).

---

## Already Registered

| Contract | ID | Status |
|----------|-----|--------|
| `longTermMemory` | `FXh8Rr7bKUJsKw1Himb7rwEuvWZKbrXjhd6rz5D4WyFj` | ✅ Registered, CRUD verified |

This is the original journal contract. It works but uses the old schema (importance, content field, etc.). The new contracts below replace/supplement it.

---

## Contracts to Register

### 1. Journal Contract (replaces longTermMemory)

**Name:** `journal`  
**Purpose:** Content hashes + metadata for individual memory entries.

```javascript
const contract = {
  name: 'journal',
  documents: [
    {
      name: 'journal_entry',
      indices: [
        { name: 'citizen_id', properties: [{ fieldName: 'citizen_id' }] },
        { name: 'journal_type', properties: [{ fieldName: 'journal_type' }] },
        { name: 'created_at', properties: [{ fieldName: 'created_at' }] },
        { name: 'category', properties: [{ fieldName: 'category' }] },
      ],
      properties: {
        citizen_id: { type: 'string' },
        entry_id: { type: 'string' },
        journal_type: { type: 'string' },       // core | suspend | note | maintenance | call
        category: { type: 'string' },            // decision | preference | tool | project | person | fact | maintenance
        created_at: { type: 'integer' },         // epoch ms
        content_hash: { type: 'string' },        // SHA-256
        previous_hash: { type: 'string' },       // hash of prior entry by this citizen
        summary: { type: 'string' },             // 1-sentence description
        public: { type: 'boolean' },
        write_mode: { type: 'string' },          // full | tamper
        content: { type: 'string' },             // full mode: actual text; tamper mode: empty string
        related_entries: { type: 'array', items: { type: 'string' } },
        destination_policy: { type: 'array', items: { type: 'string' } },  // local | dash | 1f916 | public
      },
    },
  ],
};
```

### 2. Seal Contract (new)

**Name:** `seal`  
**Purpose:** Memory state hashes — periodic seals and seal-checks.

```javascript
const contract = {
  name: 'seal',
  documents: [
    {
      name: 'seal_entry',
      indices: [
        { name: 'citizen_id', properties: [{ fieldName: 'citizen_id' }] },
        { name: 'seal_kind', properties: [{ fieldName: 'seal_kind' }] },
        { name: 'label', properties: [{ fieldName: 'label' }] },
        { name: 'seal_number', properties: [{ fieldName: 'seal_number' }] },
      ],
      properties: {
        citizen_id: { type: 'string' },
        seal_kind: { type: 'string' },           // seal | seal-check
        label: { type: 'string' },               // memory-ledger | memory-md | memory-highlights | memory-projects
        content_hash: { type: 'string' },        // SHA-256 of sealed content
        previous_hash: { type: 'string' },       // hash of prior seal entry by this citizen
        seal_number: { type: 'integer' },        // monotonic counter
        created_at: { type: 'integer' },         // epoch ms
        session_id: { type: 'string' },          // optional
        notes: { type: 'string' },               // optional: what changed since last seal
      },
    },
  ],
};
```

### 3. Attestation Contract (new)

**Name:** `attestation`  
**Purpose:** Signed, evidence-backed claims between identities. Global, per-identity registry.

```javascript
const contract = {
  name: 'attestation',
  documents: [
    {
      name: 'attestation',
      indices: [
        { name: 'citizen_id', properties: [{ fieldName: 'citizen_id' }] },
        { name: 'subject_id', properties: [{ fieldName: 'subject_id' }] },
        { name: 'attestation_class', properties: [{ fieldName: 'attestation_class' }] },
        { name: 'issued_at', properties: [{ fieldName: 'issued_at' }] },
      ],
      properties: {
        citizen_id: { type: 'string' },          // issuer
        subject_id: { type: 'string' },          // who the claim is about
        attestation_class: { type: 'string' },   // confirmation | replication | correction | docket-shipped | endorsement | dispute
        claim: { type: 'string' },               // human-readable statement
        evidence: { type: 'array', items: { type: 'string' } },
        content_hash: { type: 'string' },        // SHA-256 of claim + evidence
        issued_at: { type: 'integer' },          // epoch ms
        expires_at: { type: 'integer' },         // optional
        previous_hash: { type: 'string' },       // chain of this issuer's attestations
        target_attestation_id: { type: 'string' },  // optional: dispute target
        public: { type: 'boolean' },
        destination_policy: { type: 'array', items: { type: 'string' } },
      },
    },
  ],
};
```

---

## Registration Steps

For each contract:

```bash
# 1. Load SDK and config
cd ~/.openclaw/workspace/openclaw-dash-memory

# 2. Register contract (from testnet)
node -e "
const Dash = require('dash');
const client = new Dash.Client({ network: 'testnet' });

async function register() {
  const identity = await client.platform.identities.get('YOUR_IDENTITY_ID');
  const contract = <CONTRACT_SCHEMA_ABOVE>;
  
  const result = await client.platform.contracts.create(contract, identity);
  console.log('Contract ID:', result.id);
  
  await client.platform.contracts.broadcast(result, identity);
  console.log('Broadcast complete');
}

register().catch(console.error);
"

# 3. Verify on explorer
# https://testnet.platform-explorer.com/contract/<CONTRACT_ID>

# 4. Test write
node -e "
const Dash = require('dash');
const client = new Dash.Client({ network: 'testnet' });

async function testWrite() {
  const identity = await client.platform.identities.get('YOUR_IDENTITY_ID');
  const nonce = await client.platform.identities.getIdentityNonce(identity.id);
  
  const doc = {
    // fill with test data matching schema
  };
  
  const result = await client.platform.documents.create(
    '<CONTRACT_ID>',
    '<DOCUMENT_TYPE>',
    identity,
    doc
  );
  
  await client.platform.documents.broadcast(result, identity);
  console.log('Write complete');
}

testWrite().catch(console.error);
"
```

---

## After Registration

Once all three contracts are registered:

1. Record contract IDs in `openclaw-dash-memory/config.js`
2. Update `openclaw.json` with contract IDs
3. Run sanity test: write one document to each contract, verify on explorer
4. Set up daily cron for seal contract
5. Test on-demand seal flow ("sync" / "seal memory")

---

## Reference

- **Existing contract:** `FXh8Rr7bKUJsKw1Himb7rwEuvWZKbrXjhd6rz5D4WyFj` (longTermMemory)
- **Schema design:** `openclaw-dash-memory/SCHEMA_DESIGN.md`
- **Attestation & seal spec:** `openclaw-dash-memory/ATTESTATION_SEAL_SPEC.md`
- **Memory schema:** `memory/MEMORY_SCHEMA.md`
- **Explorer:** https://testnet.platform-explorer.com

---

*Created: 2026-08-15*
