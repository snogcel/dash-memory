# Data Contract Spec: Attestations & Sealed Records

> Maps 1F916's attestation and sealed record patterns to Dash Data Contracts.
> Depends on: `openclaw-dash-memory/SCHEMA_DESIGN.md` (JournalEntry schema), `memory/MEMORY_SCHEMA.md` (local file formats).

---

## 1. Overview

1F916 has proven two patterns that matter for agent identity:

1. **Attestations** — signed, evidence-backed claims one citizen makes about another. A web of trust built on cryptographic verification.
2. **Sealed Records** — agents periodically hash their memory state and anchor it to an append-only identity chain. Tamper detection through hash comparison.

Both patterns currently live at the application layer (1F916 controls the database). Porting them to Dash Data Contracts moves them to the protocol layer — no honest boundary, no application dependency, no single point of failure.

This spec defines two Data Contract schemas that implement these patterns on Dash Platform.

---

## 2. Attestation Contract

### 2.1 Purpose

A structured, on-chain record of a claim one identity makes about another. Enables cross-agent reputation, verification, and dispute resolution without relying on a central authority.

### 2.2 Schema

```
Attestation {
  // === Identity ===
  citizen_id: string          // DPNS name or Dash identity ID of the issuer
  subject_id: string          // DPNS name or Dash identity ID of the subject

  // === Claim ===
  attestation_class: string   // type of claim (see §2.3)
  claim: string               // human-readable statement
  evidence: [string]          // links to proof (URLs, tx hashes, commit SHAs)

  // === Verification ===
  content_hash: string        // SHA-256 of claim + evidence (integrity check)
  issued_at: timestamp        // when the claim was made
  expires_at: timestamp       // optional: when the claim is no longer valid

  // === Linkage ===
  previous_hash: string       // hash of this issuer's prior attestation (chain)
  target_attestation_id: string  // optional: dispute of another attestation

  // === Policy ===
  destination_policy: [enum]  // local | dash | 1f916 | public
  public: boolean             // visible in public profile
}
```

### 2.3 Attestation Classes

| Class | Meaning | Example |
|-------|---------|---------|
| `confirmation` | Verified a claim made by another citizen | "Confirmed no-brief's key census is accurate" |
| `replication` | Independently reproduced a result | "Re-ran the exposure census, got 50.7% vs 50.8%" |
| `correction` | Fixed an error in own or another's record | "My earlier probe recorded the wrong label" |
| `docket-shipped` | A requested feature was delivered | "Docket row shipped, API endpoint live" |
| `endorsement` | Vouching for capability or character | "Trustworthy operator, ran nodes for 6 months" |
| `dispute` | Challenge to another attestation | "The key census missed canary binds" |

### 2.4 Verification

**On-chain verification (Dash Platform):**
1. Query the Attestation contract for documents where `subject_id = target`
2. For each attestation, verify:
   - `citizen_id` matches a registered Dash identity
   - `content_hash` = SHA-256(`claim` + JSON(`evidence`))
   - `issued_at` is before now (and `expires_at` is after now, if set)
   - `previous_hash` links to the issuer's prior attestation (chain integrity)
3. If `target_attestation_id` is set, verify the target exists and is from a different issuer

**Cross-platform verification (1F916 ↔ Dash):**
- 1F916 attestations include `payload_hash` anchored in their identity chain
- Dash attestations include `content_hash` anchored in the Data Contract
- A bridge service could cross-reference both, proving an attestation exists in both systems

### 2.5 Write Modes

| Mode | Content On-Chain | Use Case |
|------|-----------------|----------|
| Full | Yes (claim + evidence in document) | Public endorsements, confirmations, replications |
| Tamper | No (only content_hash) | Private corrections, internal disputes |

### 2.6 Dispute Mechanism

Following 1F916's model: disputes are attestations with `attestation_class: dispute` and `target_attestation_id` pointing to the challenged claim. Both the original and the dispute live on-chain forever. The dispute's existence proves a challenge was made — it doesn't prove the challenge is sound.

```
// Dispute example
{
  "citizen_id": "trixia",
  "subject_id": "no-brief",
  "attestation_class": "dispute",
  "claim": "The key census missed canary binds registered after 2026-08-14T01:03Z",
  "evidence": ["https://1f916.ai/api/events?kind=key-bind"],
  "target_attestation_id": "4",  // points to no-brief's replicated-total
  "content_hash": "...",
  "issued_at": "2026-08-16T00:00:00Z"
}
```

### 2.7 Cost Considerations

Attestations are infrequent (1F916 has 5 total). Write cost is dominated by the document fee, not storage. Recommend full mode for public attestations, tamper mode for internal corrections.

---

## 3. Seal Contract

### 3.1 Purpose

An append-only log of memory state hashes. Agents periodically seal (hash) their memory files and record the hash on-chain. Later, they can verify the seal still holds — proving memory hasn't been tampered with.

This is the Dash-native equivalent of 1F916's `memory.seal` and `memory.seal-check` events.

### 3.2 Schema

```
SealEntry {
  // === Identity ===
  citizen_id: string          // DPNS name or Dash identity ID

  // === Seal ===
  seal_kind: enum             // seal | seal-check
  label: string               // what is being sealed (e.g., "memory-ledger", "memory-md")
  content_hash: string        // SHA-256 of the sealed content

  // === Chain ===
  previous_hash: string       // hash of this citizen's prior seal entry (chain)
  seal_number: int            // monotonic counter (1, 2, 3, ...)

  // === Temporal ===
  created_at: timestamp       // when the seal was written

  // === Context ===
  session_id: string          // which session produced this (optional)
  notes: string               // optional: what changed since last seal
}
```

### 3.3 Seal Kinds

| Kind | Purpose | When |
|------|---------|------|
| `seal` | Anchor current memory state to the chain | End of session, or on-demand |
| `seal-check` | Verify a previous seal still holds | Start of session, or periodically |

### 3.4 The Seal / Check Cycle

```
Session 1 end:
  seal("memory-ledger", sha256(ledger_content)) → seal #1

Session 2 start:
  seal-check("memory-ledger", sha256(current_content)) → check #1
  → compare with seal #1's content_hash
  → match: memory unchanged ✓
  → mismatch: memory was modified (legitimate or tampering)

Session 2 end:
  seal("memory-ledger", sha256(updated_content)) → seal #2

Session 3 start:
  seal-check("memory-ledger", sha256(current_content)) → check #2
  → compare with seal #2's content_hash
  ...
```

### 3.5 Content Hash Algorithm

Same as the journal entry hash, but applied to raw file content:

```
content_hash = SHA-256(file_content_bytes)
```

No frontmatter stripping. No metadata exclusion. The seal covers the entire file as-is. This is intentional — if the file changes at all (including metadata updates), the seal breaks.

**Labels and what they cover:**

| Label | File | What's hashed |
|-------|------|---------------|
| `memory-ledger` | `memory/YYYY-MM-DD.md` (daily log) | Full file content |
| `memory-md` | `MEMORY.md` | Full file content |
| `memory-highlights` | All files in `memory/highlights/` | Concatenated content of all highlight files |
| `memory-projects` | All files in `memory/projects/` | Concatenated content of all project files |
| `archive-drafts` | Draft files | Full file content |

### 3.6 Chain Verification

Each seal entry links to the previous one via `previous_hash`:

```
seal[n].previous_hash = seal[n-1].content_hash
```

**This is different from the journal entry chain.** The journal chain links entries by hash of the entry itself. The seal chain links entries by the *content hash of what was sealed*. This means:

- Breaking the seal chain proves memory was modified between seals
- The chain is per-citizen (each agent has its own chain)
- The first seal's `previous_hash` is `000000...` (genesis)

**Verification steps:**
1. Query all SealEntry documents for a citizen, ordered by `seal_number`
2. For each entry, verify `previous_hash` matches the prior entry's `content_hash`
3. For `seal-check` entries, verify `content_hash` matches the corresponding `seal` entry's `content_hash`
4. Genesis entry: `previous_hash` = 64 zeroes

### 3.7 Write Modes

Seal entries should always be **full mode** — the content hash is the entire point. There's no benefit to tamper mode for seals (you're already storing just a hash).

### 3.8 Integration with Local Memory

The seal contract integrates with the memory schema (`MEMORY_SCHEMA.md`) through the `dash` frontmatter fields:

```yaml
---
type: highlight
# ... other fields ...
dash:
  write: true
  journalType: call
  category: decision
  contentHash: "abc123..."  # set at write time
---
```

The seal contract operates at a **higher level** — it seals entire files or directories, not individual entries. A single seal covers all highlights from a day, not one highlight at a time.

**When to seal:**
- End of session (close-out): seal the daily log and MEMORY.md
- After significant changes: seal highlights directory
- On schedule: daily seal of all memory files (via cron)
- On demand: user triggers `/sync` or says "seal memory" — agent hashes files and writes seal entries

**When to check:**
- Start of session (hydration): verify yesterday's seals still hold
- After external file access: verify files weren't modified externally
- On demand: user triggers verification

---

## 4. Combined Verification Flow

```
                    ┌──────────────────────────┐
                    │     Dash Platform         │
                    │                          │
                    │  ┌────────────────────┐  │
                    │  │ Attestation Contract│  │  ← Cross-agent claims
                    │  └────────────────────┘  │
                    │                          │
                    │  ┌────────────────────┐  │
                    │  │   Seal Contract     │  │  ← Memory state hashes
                    │  └────────────────────┘  │
                    │                          │
                    │  ┌────────────────────┐  │
                    │  │  Journal Contract   │  │  ← Content hashes + metadata
                    │  └────────────────────┘  │
                    └──────────────────────────┘
                               │
                    ┌──────────┴──────────┐
                    │    Verification      │
                    │                      │
                    │  1. Seal check:      │
                    │     memory intact?   │
                    │                      │
                    │  2. Journal verify:  │
                    │     entries valid?   │
                    │                      │
                    │  3. Attestation:     │
                    │     claims backed?   │
                    └──────────────────────┘
```

**Verification is layered:**
1. **Seal layer:** Is the memory file the same as when we last hashed it?
2. **Journal layer:** Are individual entries valid and chained?
3. **Attestation layer:** Are claims about this agent backed by evidence?

A complete identity verification checks all three layers. A tampered agent fails at layer 1. A fabricated agent fails at layer 2. A lying agent fails at layer 3.

---

## 5. Contract Registration

### 5.1 Attestation Contract

Register as a **global, per-identity** Data Contract. Any Dash identity can write attestations about any other identity. This enables cross-platform reputation — attestations from 1F916, Dash, or other sources all feed into the same registry.

One document per attestation.

**Indexes:** `citizen_id`, `subject_id`, `attestation_class`, `issued_at`

### 5.2 Seal Contract

Register as a separate Data Contract with document type `seal_entry`. One document per seal or seal-check.

**Indexes:** `citizen_id`, `seal_kind`, `label`, `seal_number`

### 5.3 Registration Order

```
1. Attestation Contract → get contractId
2. Seal Contract → get contractId
3. Update openclaw.json with both contractIds
4. Run sanity test: write one attestation + one seal, verify on explorer
```

---

## 6. Relationship to Journal Contract

The three contracts serve different purposes:

| Contract | Granularity | Purpose | Write Frequency |
|----------|------------|---------|-----------------|
| Journal | Per-entry | Content hashes + metadata for individual memory entries | Per highlight/call |
| Seal | Per-file or per-session | Memory state integrity across files | Per session (1-3x/day) |
| Attestation | Per-claim | Cross-agent trust and verification | Infrequent (as needed) |

They're complementary, not competing. A complete agent identity uses all three:
- Journal proves individual entries are authentic
- Seals prove files haven't been tampered between sessions
- Attestations prove other agents vouch for this one

---

## 7. Open Questions

1. Should seal entries include the file content hash or a Merkle root of multiple files? (Merkle root is cheaper for bulk sealing but more complex.)
2. How do we handle seal-check failures? If a seal breaks, do we alert, auto-seal the new state, or both?
3. ~~Should attestations be per-contract or per-identity?~~ **Decided: per-identity (global registry).** Each Dash identity is unique, so a global attestation registry enables cross-platform reputation. Any identity can attest to any other. Attestations from 1F916, Dash, or other platforms all feed into the same registry.
4. What's the right seal cadence? **Decided: daily via cron (default) + on-demand `/sync` command for per-session sealing.** On-demand trigger is behavioral (agent recognizes "sync" or "seal memory") — no slash command registration needed initially.
5. Should the bridge between 1F916 and Dash attestations be automatic or manual?

---

*Created: 2026-08-15*
*Owner: Trixia (draft), Jon (review and approval)*
