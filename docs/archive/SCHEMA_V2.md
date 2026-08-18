# Data Contract Schemas v2

> **⚠️ SDK BLOCKED:** v2 features (indices, `mutable: false`, real arrays) cannot be registered with current SDK (pshenmic-dpp v2.0.0-dev.20). See `SDK_BUGS.md` for details. Using v1 contracts until SDK is upgraded.
> Created: 2026-08-16

---

## What Changed (v1 → v2)

| Feature | v1 | v2 |
|---------|----|----|
| **Indices** | ❌ None (can't query by field) | ✅ 4 compound + single indices per contract |
| **Arrays** | JSON strings (`type: 'string'`) | Native Dash arrays (`type: 'array'`) |
| **Descriptions** | ❌ None | ✅ On every field |
| **Timestamps** | Custom `created_at` field | `$createdAt` platform-managed |
| **Owner field** | Custom `citizen_id` | `$ownerId` (journal/seal) + `citizen_id` (attestation) |
| **Immutability** | Mutable (default) | `mutable: false` on seal + attestation |
| **Field count** | 9-13 fields | 7-12 fields (leaner, platform-managed where possible) |

---

## Contract: journal_entry

**Purpose:** Content hashes + metadata for individual memory entries.

### Fields

| Position | Field | Type | Description |
|----------|-------|------|-------------|
| — | `$ownerId` | string | **Platform-managed.** Document owner's identity ID. |
| — | `$createdAt` | integer | **Platform-managed.** Auto-set creation timestamp. |
| 0 | `entry_id` | string | Unique identifier (e.g. `"core:2026-08-15:001"`) |
| 1 | `journal_type` | string | Entry type: core \| suspend \| note \| maintenance \| call |
| 2 | `category` | string | Topic: decision \| preference \| tool \| project \| person \| fact \| maintenance |
| 3 | `content_hash` | string | SHA-256 of content (always present) |
| 4 | `previous_hash` | string | Hash of this citizen's prior entry (chain linkage) |
| 5 | `summary` | string | One-sentence description |
| 6 | `public` | boolean | Visible in public profile? |
| 7 | `write_mode` | string | Content mode: full (on-chain) \| tamper (hash-only) |
| 8 | `content` | string | Entry text. Full mode: actual content. Tamper mode: empty. |
| 9 | `related_entries` | array[string] | Related entry IDs (optional) |
| 10 | `destination_policy` | array[string] | Allowed: local \| dash \| 1f916 \| public |

### Indices

| Name | Fields | Query Pattern |
|------|--------|---------------|
| `ownerAndTime` | `$ownerId` ASC, `$createdAt` DESC | "All entries by me, newest first" |
| `ownerAndType` | `$ownerId` ASC, `journal_type` ASC | "All calls", "All decisions" |
| `ownerAndCategory` | `$ownerId` ASC, `category` ASC | "All preferences", "All tools" |
| `categoryAndTime` | `category` ASC, `$createdAt` DESC | "All decisions across all agents" |

---

## Contract: seal_entry

**Purpose:** Memory state hashes. Append-only (immutable).

### Fields

| Position | Field | Type | Description |
|----------|-------|------|-------------|
| — | `$ownerId` | string | **Platform-managed.** Seal author's identity ID. |
| — | `$createdAt` | integer | **Platform-managed.** Auto-set creation timestamp. |
| 0 | `seal_kind` | string | Entry kind: seal (write) \| seal-check (verify) |
| 1 | `label` | string | What's being sealed: memory-md \| daily-YYYY-MM-DD \| etc. |
| 2 | `content_hash` | string | SHA-256 of sealed content |
| 3 | `previous_hash` | string | Hash of this citizen's prior seal (chain linkage) |
| 4 | `seal_number` | integer | Monotonic counter (1, 2, 3, ...) |
| 5 | `session_id` | string | Which session produced this (optional) |
| 6 | `notes` | string | What changed since last seal (optional) |

### Indices

| Name | Fields | Query Pattern |
|------|--------|---------------|
| `ownerAndTime` | `$ownerId` ASC, `$createdAt` DESC | "All seals by me, newest first" |
| `ownerAndLabel` | `$ownerId` ASC, `label` ASC | "All seals for memory-md" |
| `ownerAndKind` | `$ownerId` ASC, `seal_kind` ASC | "All seal-checks" |
| `ownerAndNumber` | `$ownerId` ASC, `seal_number` ASC | Chain verification order |

### Design Notes

- **`mutable: false`** — Seals are append-only. Once written, they cannot be modified.
- **`$ownerId` replaces `citizen_id`** — Platform-managed, automatically set to the writer's identity. No need for a custom field.
- **`$createdAt` replaces `created_at`** — Platform-managed, more reliable than client-provided timestamps.
- **`seal_number` is the chain order** — Not `$createdAt`. Seals are verified by `seal_number` sequence, not timestamp.

---

## Contract: attestation

**Purpose:** Signed, evidence-backed claims between identities. Append-only (immutable).

### Fields

| Position | Field | Type | Description |
|----------|-------|------|-------------|
| — | `$ownerId` | string | **Platform-managed.** Document writer's identity ID. |
| — | `$createdAt` | integer | **Platform-managed.** Auto-set creation timestamp. |
| 0 | `citizen_id` | string | Issuer identity (DPNS name or Dash ID) |
| 1 | `subject_id` | string | Subject identity (who the claim is about) |
| 2 | `attestation_class` | string | Claim type: confirmation \| replication \| correction \| endorsement \| dispute \| docket-shipped |
| 3 | `claim` | string | Human-readable statement |
| 4 | `evidence` | array[string] | Proof links (URLs, tx hashes, commit SHAs) |
| 5 | `content_hash` | string | SHA-256 of claim + evidence |
| 6 | `issued_at` | integer | When claim was made (epoch ms) |
| 7 | `expires_at` | integer | When claim expires (epoch ms, optional) |
| 8 | `previous_hash` | string | Hash of this issuer's prior attestation |
| 9 | `target_attestation_id` | string | ID of attestation being disputed (optional) |
| 10 | `public` | boolean | Visible in public profile? |
| 11 | `destination_policy` | array[string] | Allowed: local \| dash \| 1f916 \| public |

### Indices

| Name | Fields | Query Pattern |
|------|--------|---------------|
| `ownerAndTime` | `$ownerId` ASC, `$createdAt` DESC | "All attestations I issued" |
| `subjectAndTime` | `subject_id` ASC, `$createdAt` DESC | "All attestations about citizen X" |
| `classAndTime` | `attestation_class` ASC, `$createdAt` DESC | "All endorsements", "All disputes" |
| `ownerAndClass` | `$ownerId` ASC, `attestation_class` ASC | "All my endorsements" |

### Design Notes

- **`mutable: false`** — Attestations are permanent claims. Once made, they cannot be retracted.
- **`citizen_id` kept alongside `$ownerId`** — Unlike journal/seal, attestations may be written by one identity about another. `citizen_id` is the semantic issuer; `$ownerId` is the document writer. They may differ in cross-identity scenarios.
- **`evidence` as real array** — v1 stored as JSON string. v2 uses native Dash arrays.
- **`$createdAt` used for time ordering** — Not `issued_at`. The platform timestamp is more reliable than client-provided values.

---

## Registration

**⚠️ BLOCKED** — v2 registration fails due to SDK bugs. See `SDK_BUGS.md`.

```bash
# This will NOT work with current SDK:
node register-contracts-v2.js

# Use v1 contracts instead (already registered and working)
```

**To register v2 when SDK is upgraded:**
1. Upgrade to `@dashevo/evo-sdk`
2. Request testnet credits (~360 tDASH for 3 contracts)
3. Run `node register-contracts-v2.js`

**After registration:**
1. Update `seal.js` and `sync.js` with new seal contract ID
2. Update `REGISTERED_CONTRACTS.json` with v2 IDs
3. Keep v1 contract IDs in `REGISTERED_CONTRACTS.json` under `v1_contracts` for reference

---

## Migration Notes

- **V1 contracts remain valid** — They still exist on-chain and can be queried. But they lack indices, so queries require full scans.
- **V2 replaces v1** — New writes should use v2 contracts. Old data in v1 can be migrated or left as historical reference.
- **No data loss** — V2 is a new contract registration, not an update to existing contracts. V1 data stays on-chain.

---

*Created: 2026-08-16*
*Reference: yappr-contract-patterns.md, SCHEMA_DESIGN.md, ATTESTATION_SEAL_SPEC.md*
