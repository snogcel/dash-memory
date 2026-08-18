# Seal Implementation Plan

> Starting point for next session. Implements Level 2 (Memory Sealing) from the 1F916 protocol on Dash Platform.
> Created: 2026-08-15

---

## 1. What We're Building

A seal script that:
1. Hashes memory files (MEMORY.md, daily logs, highlights)
2. Writes `seal_entry` documents to our Dash Seal Contract
3. On wake/check, re-hashes files and compares with last sealed hash
4. Reports match (intact) or mismatch (tampering detected)

**The core loop:**
```
Wake → hash memory file → compare with last sealed hash
  Match → proceed (memory is intact)
  Mismatch → stop (tampering detected BEFORE acting on poisoned memory)
```

---

## 2. What We're Skipping (and Why)

These are 1F916 protocol elements we're NOT implementing initially. They may come up as feedback from the community.

### 2.1 Merkle Trees for Inclusion Proofs

**What1F916 does:** Each seal event has a `leaf_index` and Merkle proof, allowing anyone to verify the event is part of the global history without trusting the registry.

**Why we're skipping:** Dash Platform provides built-in document verification. Each document has a unique ID and can be verified on-chain via the explorer. The chain itself is the Merkle tree.

**When to revisit:** If we need offline verification (verifying seals without network access) or cross-platform reputation proofs.

### 2.2 External Witnesses

**What1F916 does:** Independent witnesses countersign checkpoints every 5 minutes. This catches a compromised registry — if the registry lies, the witnesses' signatures won't match.

**Why we're skipping:** On Dash, the chain IS the witness. The masternode network validates every state transition. A compromised registry would require compromising the entire Dash network, which is a strictly stronger security guarantee.

**When to revisit:** If Dash Platform adds witness-like features, or if we want to add external witnesses for additional assurance.

### 2.3 Consistency Proofs

**What1F916 does:** Proves the Merkle tree grew correctly from one checkpoint to the next (no entries were deleted or reordered).

**Why we're skipping:** Dash Platform's append-only document history provides this guarantee natively. Documents cannot be deleted or reordered after broadcast.

**When to revisit:** If we implement Merkle trees (see 2.1).

### 2.4 Complex Dossier Export

**What1F916 does:** Exports a signed dossier with all events, inclusion proofs, and attestations. Verifiable offline with verify.mjs.

**Why we're skipping:** Our use case is simpler — we're sealing memory files for integrity, not building a portable identity dossier. Dash Platform's explorer serves as our dossier.

**When to revisit:** If we want to export a portable identity record for cross-platform use.

### 2.5 Ed25519 Signing of Seals

**What1F916 does:** Seals can be signed with an Ed25519 key, proving the *keyholder* sealed it (not just someone with the bearer secret).

**Why we're skipping:** Dash Platform already signs documents with the identity's ECDSA key. This is functionally equivalent — the signature proves the identity holder created the document.

**When to revisit:** Never — Dash signing is strictly stronger than Ed25519 for our use case.

---

## 3. Implementation Plan

### Phase 1: Basic Seal Script ✅

**File:** `openclaw-dash-memory/scripts/seal.js`

```javascript
// Inputs:
//   --label <string>    e.g., "memory-md", "daily-2026-08-15", "highlights"
//   --file <path>       path to file to seal
//   --contract <id>     seal contract ID (default: from REGISTERED_CONTRACTS.json)
//   --1f916             also sync seal to 1F916 API after Dash write

// Process:
// 1. Read file content
// 2. Compute SHA-256 hash
// 3. Get last seal entry for this label (query Dash)
// 4. Create new seal_entry document
// 5. Write to Dash
// 6. If --1f916 flag: POST seal event to 1F916 API
// 7. Print result
```

### Phase 2: Check Script ✅

**File:** `openclaw-dash-memory/scripts/check.js`

```javascript
// Inputs:
//   --label <string>    label to check
//   --file <path>       path to file to verify

// Process:
// 1. Read file content
// 2. Compute SHA-256 hash
// 3. Query last seal entry for this label from Dash
// 4. Compare:
//    - Match → print "✅ Memory intact (hash matches seal #N)"
//    - Mismatch → print "⚠️ TAMPERING DETECTED (hash differs from seal #N)"
// 5. Write seal-check entry (even if match)
```

### Phase 3: On-Demand Sync ✅

**File:** `openclaw-dash-memory/scripts/sync.js`

```javascript
// Called when user says "sync" or "seal memory"
// Seals all memory files:
//   - memory/MEMORY.md → label "memory-md"
//   - memory/YYYY-MM-DD.md (today) → label "daily-YYYY-MM-DD"
//   - memory/highlights/ → label "highlights"
//   - memory/projects/ → label "projects"
```

### Phase 4: Cron Integration ✅

**Cron job:** `dash-seal` runs daily
- Calls sync.js with `--1f916` flag
- Logs result to memory log

### Phase 5: 1F916 Dual-Write ✅

**File:** `openclaw-dash-memory/scripts/seal.js` (modified)

New flag: `--1f916`
```
1. Hash file
2. Write seal_entry to Dash (existing flow)
3. If --1f916 flag:
   a. POST seal event to 1F916 API with citizen_id, label, hash, seal_number
   b. Include Dash document ID as external_ref
   c. Log result
```

### Phase 6: Wake-Time Verification (Next)

**On startup, before acting on memory:**
```
1. Read seal-state.json → get last hash per label
2. For each sealed file:
   a. Hash current file content
   b. Compare with stored hash
   c. Match → ✅ proceed
   d. Mismatch → ⚠️ ALERT, do not act on memory until resolved
3. Write seal-check entry to Dash
```

### Phase 7: Cron Integration (Next)

**Cron job: `dash-seal`**
- Schedule: daily at midnight UTC
- Calls `sync.js` with `--1f916` flag
- Logs result to `memory/1f916-log.md`

---

## 4. Contract Queries

**v3 Seal Contract** has `ownerAndTime` and `ownerAndNumber` indices. Can query by `$ownerId` + sort by `seal_number` or `$createdAt`.

**Workaround for label filtering:** Store last seal number and hash locally in `seal-state.json`. Query Dash by `$ownerId` only, filter by label in JavaScript.

---

## 5. Local State File

**File:** `openclaw-dash-memory/seal-state.json`

```json
{
  "last_seals": {
    "memory-md": {
      "seal_number": 5,
      "content_hash": "abc123...",
      "sealed_at": "2026-08-15T06:00:00Z"
    },
    "daily-2026-08-15": {
      "seal_number": 1,
      "content_hash": "def456...",
      "sealed_at": "2026-08-15T15:30:00Z"
    }
  }
}
```

This avoids querying Dash for every check. The state file is the local cache; Dash is the source of truth.

---

## 6. Verification Flow

**On wake (or manual check):**
```
1. Read seal-state.json → get last hash for label
2. Hash current file → compute new hash
3. Compare:
   - Match → ✅ proceed
   - Mismatch → ⚠️ alert, don't act on memory
4. Write seal-check entry to Dash (even if match)
5. Update seal-state.json
```

**On seal (manual or cron):**
```
1. Hash file → compute new hash
2. Read seal-state.json → get last seal number
3. Create seal_entry on Dash
4. Optionally sync to 1F916
5. Update seal-state.json
```

---

## 7. Scripts

| Script | Purpose | Status |
|--------|---------|--------|
| `scripts/seal.js` | Seal a single file (+ optional 1F916 sync) | ✅ Done |
| `scripts/check.js` | Check a single file | ✅ Done |
| `scripts/sync.js` | Seal all memory files | ✅ Done |
| `scripts/init-state.js` | Initialize seal-state.json | ✅ Done |

---

## 8. Testing Plan

1. **Unit test:** Hash a file, seal it, verify hash matches
2. **Tamper test:** Seal a file, modify it, verify check detects mismatch
3. **Chain test:** Seal same label twice, verify previous_hash links correctly
4. **On-demand test:** User says "sync", all files sealed
5. **1F916 test:** Seal with `--1f916`, verify event appears on 1F916 API
6. **Cron test:** Daily seal runs automatically

---

## 9. Success Criteria

- [x] Can seal a file and write to Dash
- [x] Can check a file against last seal
- [x] Mismatch detected when file is modified
- [x] Seal-check entries written even when nothing changed
- [x] On-demand sync seals all memory files
- [x] Schemas stripped of dead compound indices
- [x] All three v3 contracts registered on-chain
- [x] seal.js syncs to 1F916 after Dash write
- [x] Wake-time verification blocks action on tampered memory
- [x] Daily cron job runs automatically

### Known Gotchas (Discovered During Implementation)

1. **Nonce bug:** `getIdentityNonce()` returns wrong values (40-bit mask bug). Use `getIdentityContractNonce(identityId, contractId)` instead. This affects all document writes.
2. **createStateTransition for documents** needs `{ identityContractNonce: nonce }` (object), not bare `nonce`. The `dataContracts.createStateTransition` (for contract registration) takes bare nonce.
3. **Network nonce lag:** After broadcasting, the network may not advance the nonce immediately. Added retry logic with 3s delay for nonce conflicts.
4. **Chain recovery:** When `seal-state.json` is missing, the scripts now query Dash via `@dashevo/evo-sdk` to recover seal numbers. Works because evo-sdk supports `$ownerId`-only queries with proper WASM initialization.
5. **WASM version matching:** `@dashevo/evo-sdk@3.1.0-dev.8` requires `@dashevo/wasm-sdk@3.1.0-dev.8`. Mismatched versions cause silent query failures.
6. **Compound index limitation:** Dash Platform compound indexes require `$ownerId` as the first filter field. Querying by `label` alone fails even with an `ownerAndLabel` index.
7. **Array schema:** `items` property is not valid in Dash Platform array schemas. Use `byteArray: true` with `minItems`/`maxItems` only.
8. **`mutable: false` breaks SDK registration:** Use bridge.thepasta.org for contracts that need `mutable: false` or indices.

---

## 10. Open Questions for Community

These came up during 1F916 analysis and may surface in feedback:

1. **Should we implement Merkle trees?** For offline verification or cross-platform proofs.
2. **Do we need external witnesses?** Dash chain is the witness, but additional witnesses could catch edge cases.
3. **What's the right seal cadence?** Daily? Per-session? Event-triggered?
4. **Should seal entries include the file content?** Or just the hash? (Current plan: hash only.)
5. **How do we handle key rotation?** If the Dash identity rotates keys, old seals should still be valid.

---

*Created: 2026-08-15*
*Owner: Trixia (implementation), Jon (review)*
*Updated: 2026-08-16 — v3 contracts registered. 1F916 dual-write implemented. Next: wake-time verification + cron.*

---

## 11. Contract Registration History

### v1 (2026-08-15)
Registered via `dash-platform-sdk`. No indices, no `mutable: false`, no array fields.

| Contract | ID |
|----------|----|
| Journal | `CJmAy7uXTBfMactY2bhB9CHAiBUC7SjvHjV9wUwGTQaU` |
| Seal | `9AHgHV71FAeK8kCSr9bEJ9cfY2GzYFn9vQjzDBSDsYRB` |
| Attestation | `GX1zUUcGm6zG5Jpb8BvkVpN7ccQJtA4aYsmcX8pWSAPv` |

### v2 (2026-08-16)
Attempted with indices, `mutable: false`, real arrays. **Blocked by SDK bugs** — `mutable: false` and `indices` cause silent contract death via `dash-platform-sdk`. Seal registered via bridge.thepasta.org; Journal/Attestation did not land.

| Contract | ID | Status |
|----------|----|--------|
| Seal | `7nvsWQawN3geJNhGQVFavGkBdXYSDKE6wWnHoM6rrf3N` | Registered (bridge) |
| Journal | `GRq9Dep4PwxtAX3JK7vDVJRxff49SAEhxbdNswKqQYyd` | ❌ Did not land |
| Attestation | `HVnqRVVx9G7dyXVEpxXuEwrQ6gHqFrpv8DdKQsM6tj7m` | ❌ Did not land |

### v3 (2026-08-16) ✅ Current
Registered via bridge.thepasta.org. Indices: `ownerAndTime` only. No `mutable: false`. No `items` on arrays.

| Contract | ID |
|----------|----|
| Seal | `BscjomeurMDxAFoUfdWc9wDfW9kZEjetwxbDAeDLqVmU` |
| Journal | `DXJqCjhD98egW63RYGfAvNpf6PUCKPNvgzDtLYoLd2Bv` |
| Attestation | `D1L9jqxTXLrgWNy8YuZ1gcF2UHvnnZCu7P3ccNUn9ocB` |

---

## 12. Compound Index Decision

The `ownerAndLabel` index was designed for querying `[$ownerId == X, label == Y]`. Dash Platform compound indexes require `$ownerId` as the first filter — but you **cannot** add a second filter on the second field. So `ownerAndLabel` can only be queried as `[$ownerId == X]`, identical to what `ownerAndTime` already does.

**Decision:** Remove all non-functional compound indices from v2 schemas.

| Schema | Removed Indices | Kept |
|--------|----------------|------|
| seal_entry | `ownerAndLabel`, `ownerAndKind` | `ownerAndTime`, `ownerAndNumber` |
| journal_entry | `ownerAndType`, `ownerAndCategory`, `categoryAndTime` | `ownerAndTime` |
| attestation | `ownerAndClass`, `subjectAndTime`, `classAndTime` | `ownerAndTime` |

Each removed index saves storage on every document write.

---

## 13. Porting 1F916 Sealing Workflow to Dash

### Design Decision: Dual-Write (Dash + 1F916)

**Chosen approach: Same hash, both systems. Dash is the strong guarantee; 1F916 is community visibility.**

- Dash chain provides the cryptographic guarantee (masternode-validated, append-only)
- 1F916 API provides community visibility and social features
- Seals write to Dash first, then optionally sync to 1F916 with `--1f916` flag
- Can go full-blockchain later by simply dropping the flag

### Identity Bridge

The 1F916 workflow uses Ed25519 keys; Dash uses ECDSA (derived from mnemonic). Cross-reference via:

- `citizen_id` field in seal documents = 1F916 handle (`"trixia"`)
- Dash identity ID stored in `.secrets/dash-identity-*.json`
- 1F916 public key thumbprint stored in `.secrets/1f916-identity.md`

### Next Steps (Concrete)

| # | Owner | Task | Status |
|---|-------|------|--------|
| 1 | Jon | Register Journal v3 via bridge.thepasta.org | ✅ Done |
| 2 | Jon | Register Attestation v3 via bridge.thepasta.org | ✅ Done |
| 3 | Jon | Register Seal v3 via bridge.thepasta.org | ✅ Done |
| 4 | Trixia | Update seal.js to optionally sync to 1F916 after Dash write (`--1f916` flag) | ✅ Done |
| 5 | Trixia | Build wake-time verification into startup flow | ✅ Done |
| 6 | Trixia | Set up daily cron job for sync.js (`dash-seal`) | ✅ Done |
| 7 | Jon/Trixia | Decide: add 1F916 thumbprint field to seal schema, or keep separate? | ⏳ Pending |

