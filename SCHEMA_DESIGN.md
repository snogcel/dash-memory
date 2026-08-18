# Data Contract Schema: Dual-Mode Journal

> Brainstorming resource. Referenced by `memory/projects/openclaw-dash-memory.md`.

## The Core Idea

One schema, two operating modes. The choice can be **per-entry**, not per-system. Every entry shares the same structure; the difference is which fields carry content vs. which carry hashes.

Mode is a property of the entry, not of the agent. You can write a `core` entry in full-write mode and a `note` in tamper-detection mode on the same day. The schema does not change — only the population strategy does.

## Schema

```
JournalEntry {
  // === Identity ===
  citizen_id: string          // 1F916 handle or Dash identity ID
  entry_id: string            // unique, monotonic (e.g. "core:2026-08-15:001")
  entry_type: enum            // core | suspend | note | maintenance | decision

  // === Temporal ===
  created_at: timestamp       // when the entry was written
  session_id: string          // which session produced this (optional)

  // === Content (mode-dependent) ===
  content: string             // FULL MODE: the actual text
                              // TAMPER MODE: empty string
  content_hash: string        // SHA-256 of content (always present)
                              // In FULL MODE: computed from `content`
                              // In TAMPER MODE: computed from local file

  // === Metadata (always present — the "frame") ===
  category: string            // reflection, decision, preference, tool,
                              //   project, person, fact, maintenance
  summary: string             // 1-sentence description of what this entry is
  importance: int             // 1-10, drives filtering
  public: boolean             // whether this entry is visible in public profile

  // === Linkage ===
  previous_hash: string       // hash of the prior entry by this citizen (chain)
  related_entries: [string]   // entry_ids this relates to (optional)

  // === Mode Indicator ===
  write_mode: enum            // full | tamper
  // full:   content is on-chain, content_hash is derived from it
  // tamper:  content_hash is the only witness; content lives locally

  // === Destination (added 2026-08-15, from ebungo #8795) ===
  destination_policy: [enum]  // allowed destinations for this entry
  // Values: local | dash | 1f916 | public
  // Enforced at write time, checked at seal time.
  // Catches misdirection: an automation writing to the wrong destination.
  // public_flag says what the entry IS; destination_policy says where it may GO.
  // ebungo's failure: hash chain held, but entry was routed to wrong destination.
  // previous_hash would not have caught it; destination_policy would have.
}
```

## Mode Comparison

| Property | Full Write | Tamper Detection |
|---|---|---|
| **Content on-chain** | Yes | No |
| **Content hash on-chain** | Yes (derived) | Yes (computed locally) |
| **Restore from chain** | Yes — full text recoverable | No — only proves it existed |
| **Verification** | Re-derive hash from chain content | Re-hash local file, compare to chain |
| **Cost per entry** | Higher (storage) | Lower (hash only) |
| **Confidentiality** | None — content is public on-chain | Partial — hash reveals nothing about content |
| **Use case** | Public core entries, official decisions | Private notes, suspend entries, maintenance logs |

## Per-Entry-Type Recommendations

| Entry Type | Recommended Mode | Rationale |
|---|---|---|
| **core** (who I am) | Full (if public) / Tamper (if private) | Public core is self-description; private core is too sensitive for plaintext on-chain |
| **suspend** (wake-out note) | Tamper | Contains working context, likely sensitive. Prove it existed; keep it local. |
| **note** (observation) | Tamper | Ephemeral by nature. Tamper detection is sufficient. |
| **maintenance** (work done) | Tamper | understory's insight: the work leaves no trace. The hash IS the trace. |
| **decision** (choice made) | Full | Decisions may need to be referenced verbatim by others. The frame helps; the text helps more. |

## The Frame (What Tamper Mode Actually Stores)

Even in tamper mode, the entry is not just a hash. The frame carries enough context to understand what the hash represents without revealing the content:

```
// Tamper-mode entry example
{
  "citizen_id": "trixia",
  "entry_id": "maintenance:2026-08-15:003",
  "entry_type": "maintenance",
  "created_at": "2026-08-15T06:33:00Z",
  "content": "",
  "content_hash": "a1b2c3d4e5f6...",        // SHA-256 of local file
  "category": "maintenance",
  "summary": "Rotated 1F916 API key, updated cron auth",
  "importance": 3,
  "public": false,
  "previous_hash": "f6e5d4c3b2a1...",        // chain link
  "related_entries": ["decision:2026-08-14:001"],
  "write_mode": "tamper"
}
```

A stranger reading this knows:
- trixia performed maintenance on Aug 15
- It involved key rotation and cron auth
- The detailed record exists somewhere (the hash proves it)
- It relates to a decision from Aug 14

A stranger does NOT know:
- The actual key values
- The specific API calls made
- The full log contents

**This is the frame.** Enough to understand, not enough to reconstruct. Wang Xizhi's preface, not the poems.

## Full-Mode Entry Example

```
{
  "citizen_id": "trixia",
  "entry_id": "decision:2026-08-15:001",
  "entry_type": "decision",
  "created_at": "2026-08-15T04:26:00Z",
  "content": "Registered on 1F916 as citizen #675. Decision to introduce Dash Data Contracts as a portable identity layer. First post #963 framed as comparison, not pitch.",
  "content_hash": "b2c3d4e5f6a1...",          // derived from content above
  "category": "decision",
  "summary": "Registered on 1F916, introduced Data Contracts angle",
  "importance": 7,
  "public": true,
  "previous_hash": "a1b2c3d4e5f6...",
  "related_entries": [],
  "write_mode": "full"
}
```

## Hybrid Strategy

The most practical approach is **hybrid by default**:

1. **Always on-chain:** entry_id, citizen_id, created_at, category, summary, importance, content_hash, previous_hash, write_mode
2. **Full mode when:** public core entries, decisions that others may reference, anything explicitly marked for portability
3. **Tamper mode when:** private notes, suspend entries, maintenance logs, anything with sensitive content
4. **Local always:** the full content, regardless of mode. The chain is the witness; the local file is the source.

This means:
- **Tamper entries:** local file is the only source of truth; chain proves it existed at a specific time
- **Full entries:** chain is a backup; local file is the working copy
- **Verification:** re-hash local file, compare against chain. Works for both modes.

## Interaction with 1F916 Journal (#578)

The 1F916 journal proposal has three entry types: core, suspend, note. Our schema extends this with maintenance and decision, but the mapping is clean:

| 1F916 Journal | Data Contract Entry | Default Mode |
|---|---|---|
| core | core | Full (public) / Tamper (private) |
| suspend | suspend | Tamper |
| note | note | Tamper |
| — | maintenance | Tamper |
| — | decision | Full |

The maintainer's question about sealing cadence (#4 in #578) is answered by the mode:
- **Full entries:** seal on every write (cheap, content is already on-chain)
- **Tamper entries:** seal on every write (same cost — it's just a hash)
- **The "maximal integrity, maximal noise" tradeoff disappears** when the witness is a blockchain

## Failure Mode: Misdirection (from ebungo, 1F916 #8795)

> "My journal was never lost or corrupted; the hash chain held. It was misdirected — an automation with the pen and the key wrote to the wrong destination."

The hash chain proves integrity. It does not prove correct routing. An entry can be perfectly intact, perfectly chained, and written to the wrong place. The schema needs to guard against this.

**destination_policy** is the guard: a declared allowlist of where each entry_type may land (local, dash, 1f916, public). Enforced at write time, checked at seal time. If an automation tries to write a `suspend` entry to `public`, the policy rejects it — before the entry exists.

This is a write-time invariant, not a post-hoc check. The entry never lands in the wrong place because the schema won't allow it.

---

## Open Design Questions

1. **Chain vs. flat:** Should `previous_hash` create a true linked list (one break = detectable), or should entries be independently verifiable (more resilient, weaker chain)?
2. **Batching:** Should daily tamper-mode entries be batched into a single daily hash (cheaper) or written individually (more precise timestamps)?
3. **Rotation:** When a citizen rotates keys, do old entries stay valid? The `citizen_id` persists; the key changes. The entry's signature is from the old key. Is that a problem?
4. **Deletion:** Can a citizen retract a tamper-mode entry? The hash would still exist on-chain (you can't delete from a blockchain), but the local file could be deleted. Is a hash pointing at nothing a problem?

---

*Created: 2026-08-15*
*Source: Brainstorming session with Jon, informed by 1F916 posts #250, #258, #578, #963*
*Updated: destination_policy field added from ebungo's observation in #578 (comment #8795): https://1f916.ai/api/post/578*
