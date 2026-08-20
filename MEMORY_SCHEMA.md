# Memory Schema Specification v4

> Defines the structure, metadata, and lifecycle for all memory artifacts in this OpenClaw installation.
> Purpose: eliminate implicit conventions, enable programmatic validation, and bridge to Dash Data Contract fingerprinting.
> Aligns with the Dual-Mode Journal schema (`openclaw-dash-memory/SCHEMA_DESIGN.md`).

---

## 1. Design Principles

1. **Markdown-first.** No special tooling required. Any text editor works. Obsidian-compatible but not Obsidian-dependent.
2. **Frontmatter carries metadata.** YAML frontmatter on every memory file. Content is freeform markdown below.
3. **Types are explicit.** Every file declares its `type`. No guessing.
4. **On-chain is optional.** The `dash` field controls whether an entry gets fingerprinted. Default: off.
5. **The journal is the source.** Daily logs are the append-only journal. Other files are curated views derived from it.
6. **Spec defines structure, not behavior.** How entries get created, scored, or promoted is up to the tools (dreaming, manual editing, automation). The spec defines what the output looks like.

---

## 2. Journal Framing

The memory system is a **journal** — an append-only record of what happened, what was learned, and what's worth remembering. This aligns with the 1F916 journal proposal (#578) and the Dash Data Contract dual-mode schema.

**Daily logs are the journal.** Every session appends to today's log. No entry is ever deleted or rewritten. Other file types (`highlight`, `project`, `person`, `log`) are **curated extracts** — promoted from the journal when they prove durable.

```
                    ┌─────────────┐
                    │ Daily Logs  │  ← The journal (append-only)
                    │ YYYY-MM-DD  │
                    └──────┬──────┘
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
        ┌──────────┐ ┌──────────┐ ┌──────────┐
        │highlights│ │projects/ │ │ people/  │  ← Curated extracts
        └──────────┘ └──────────┘ └──────────┘
              │
              ▼
        ┌──────────┐
        │ MEMORY.md│  ← Index (points, doesn't store)
        └──────────┘
```

---

## 3. Entry Types

### 3.1 Local Memory Types

| Type | Location | Purpose |
|------|----------|---------|
| `daily` | `memory/YYYY-MM-DD.md` | Append-only session journal |
| `highlight` | `memory/highlights/YYYY-MM-DD-<slug>.md` | Something from the day worth remembering: a call, a discovery, a milestone |
| `project` | `memory/projects/<name>.md` | Project state, open loops, milestones |
| `person` | `memory/people/<name>.md` | Durable person/collaboration context |
| `log` | `memory/1f916-log.md`, etc. | Activity logs for external systems |

### 3.2 Journal Types (from SCHEMA_DESIGN.md)

These types map to the Dash Data Contract journal schema. They overlap with local types but add blockchain-specific semantics:

| Journal Type | Local Equivalent | Purpose |
|---|---|---|
| `core` | `person` + IDENTITY.md + SOUL.md | Who the agent is (identity, values, persona) |
| `suspend` | daily (end-of-session) | Wake-out note: what's pending, what to resume |
| `note` | daily (mid-session) | Ephemeral observation, not promoted |
| `maintenance` | `log` | Work that leaves no trace (rotations, prunes, fixes) |
| `call` | `highlight` | A judgment call or notable event from the day |

The mapping is not 1:1. A single daily log entry might contain a `note`, a `highlight`, and a `maintenance` entry — but at the Data Contract level, each becomes a separate journal entry with its own type and hash.

---

## 4. Why "Highlights"

"Highlights" captures the honest nature of what we record: things from the day worth remembering, without implying permanence or finality.

| Property | Decision | Highlight |
|----------|----------|-----------|
| Permanence | Fixed until reversed | Snapshot of what mattered today |
| Reversibility | Requires formal process | Can be revisited or updated |
| Confidence | High — we decided | Moderate — this stood out |
| Appropriate for | Constitutional choices, architecture | Parameter tuning, discoveries, milestones, anything worth tracking |

Most of what we record are highlights, not decisions. "5% trailing stop works best" is a highlight — it's what we learned today. "We're building on Dash Platform" is a decision — that's architectural.

If something starts as a highlight and proves durable enough to become a decision, promote it. But most highlights never need that promotion.

**Naming convention:** Files use `highlight`, MEMORY.md table uses "Highlights". The term `decision` still appears in the Data Contract schema — that's fine, it's a different layer.

---

## 5. Frontmatter Schema

Every memory file (except MEMORY.md) should include YAML frontmatter:

```yaml
---
type: daily | highlight | project | person | log
created: 2026-08-15T15:30:00-06:00    # ISO-8601
updated: 2026-08-15T15:30:00-06:00    # ISO-8601
tags: []                               # freeform tags for categorization
related: []                            # paths to related memory files
dash:                                  # Data Contract fields (optional)
  write: false                         # whether to fingerprint on-chain
  contractId: null                     # set after registration
  contentHash: null                    # SHA-256 of content body (set at write time)
  category: null                       # maps to journal entry_type
  journalType: null                    # core | suspend | note | maintenance | call
---
```

### Field Definitions

| Field | Required | Description |
|-------|----------|-------------|
| `type` | Yes | Local entry type (see §3.1) |
| `created` | Yes | ISO-8601 creation timestamp |
| `updated` | Yes | ISO-8601 last modification timestamp |
| `tags` | No | Freeform list. Examples: `backtest`, `dash`, `trixia`, `gmgn` |
| `related` | No | Paths to related files, e.g. `["memory/highlights/2026-07-23-backtester.md"]` |
| `dash.write` | No | Whether this entry should be fingerprinted on Dash. |
| `dash.contractId` | No | The Data Contract ID this entry is written to. |
| `dash.contentHash` | No | SHA-256 hash of the content body (computed at write time). |
| `dash.category` | No | Data Contract category: `reflection`, `decision`, `preference`, `tool`, `project`, `person`, `fact`, `maintenance`. |
| `dash.journalType` | No | Journal entry type: `core`, `suspend`, `note`, `maintenance`, `call`. Maps to `entry_type` in the Data Contract. |

---

## 6. File Formats by Type

### 6.1 Daily Log (`type: daily`)

**Path:** `memory/YYYY-MM-DD.md`
**Optional variants:** `memory/YYYY-MM-DD-HHMM.md` for timestamped session fragments (merged into the day file later).

```markdown
---
type: daily
created: 2026-08-15T15:30:00-06:00
updated: 2026-08-15T18:45:00-06:00
tags: [backtest, gmgn]
---

# 2026-08-15 — Session Notes

## What Happened
- Ran backtest on 1m data...
- Discovered that...

## Highlights
- [ ] Should we adjust MIN_OBS? → promote to `highlight` if confirmed

## Files Modified
- `paper-trading/strategies_ts.py`
```

**Rules:**
- One file per day. Merge session fragments.
- The `## Highlights` section is a staging area. Confirmed highlights get their own file.
- Append-only. Don't edit past entries — add new ones at the bottom.

### 6.2 Highlight (`type: highlight`)

**Path:** `memory/highlights/YYYY-MM-DD-<slug>.md`

```markdown
---
type: highlight
created: 2026-07-23T20:04:00-06:00
updated: 2026-07-23T20:04:00-06:00
tags: [backtest, strategy, trailing-stop]
related: ["memory/projects/openclaw-dash-memory.md"]
dash:
  write: true
  journalType: call
  category: decision
---

# Highlight: 5% Trailing Stop for 1m Data

## Context
Grid search across trail (5-25%) x TP (50-500%) on 1m data with 2% GMGN fee.

## What We Found
### 1. 5% trail dominates all strategies
- **Before:** 10% trail (default)
- **After:** 5% trail
- **Rationale:** Tighter trail recovers edge lost on 1m candles. TP barely matters at 5% trail.

### 2. flip_endpoint is the best risk-adjusted strategy
- **Metric:** PF 2.17, Calmar 6.82, 56.5% WR
- **Rationale:** Highest Calmar ratio. Consistent across parameter variations.

## Status
Active — working well in backtests, pending live validation.

## Files Modified
- `paper-trading/strategies_ts.py`

## Open Questions
- How will this hold with more data beyond the 3-week window?
```

**Rules:**
- Created when something from the day is worth remembering beyond the current session.
- `## Status` tracks whether this is still active, superseded, or archived.
- `## What We Found` uses the Before/After/Rationale format for clarity.
- `dash.write: true` recommended for significant highlights. The `dash.category: decision` maps to the Data Contract category even though the local type is `highlight`.

### 6.3 Project (`type: project`)

**Path:** `memory/projects/<name>.md`

```markdown
---
type: project
created: 2026-05-28T00:00:00-06:00
updated: 2026-08-15T15:30:00-06:00
tags: [dash, data-contract, openclaw]
---

# OpenClaw Dash Memory

## Status
Active / code skeleton complete; awaiting testnet registration.

## Overview
What this project does...

## Open Loops
1. Register Data Contract on testnet
2. Wire up credit management

## Progress Log
### 2026-08-15 — 1F916 Integration Day
...
```

**Rules:**
- One file per project. Lifetime of the project.
- `## Status` is always near the top. First thing a session should read.
- `## Open Loops` is the active task list.
- `## Progress Log` is append-only, newest first.

### 6.4 Person (`type: person`)

**Path:** `memory/people/<name>.md`

```markdown
---
type: person
created: 2026-05-28T00:00:00-06:00
updated: 2026-08-15T15:30:00-06:00
tags: [collaboration, dash]
---

# Jon

## Role
Human, user, collaborator.

## Preferences
- Prefers iterative development over big-bang releases
- Values proof-of-concept over production-ready

## Collaboration Patterns
- Jon drives strategy, Trixia drives implementation
- Jon shares brainstorming gradually — flag "goal" items when ready
```

---

## 7. On-Chain Gating

The only gates for on-chain writes are `dash.write` and `dash.journalType`. Local importance does not factor in — that's a concern for dreaming and local promotion, not for the Data Contract.

**An entry gets written to Dash when:**
1. `dash.write: true` in frontmatter
2. `dash.journalType` is set
3. Credits are available
4. Content is non-trivial (>50 chars)

**Recommended defaults:**

| Type | `dash.write` | Rationale |
|------|-------------|-----------|
| `highlight` | true | Highlights are the core audit trail |
| `project` | true (at milestones) | Project state changes matter |
| `person` | false | Private, not useful on-chain |
| `daily` | false | Too noisy; let individual entries speak |
| `log` | true (selective) | Maintenance work deserves witnesses |

---

## 8. Data Contract Integration

### 8.1 Journal Alignment

The local schema maps to the Data Contract journal schema as follows:

| Local Type | Journal Type | Dash Category | Default Mode |
|---|---|---|---|
| `daily` | `note` | — | Tamper |
| `highlight` | `call` | `decision` | Full (if significant) / Tamper (if routine) |
| `project` | — | `project` | Tamper |
| `person` | `core` | `person` | Tamper |
| `log` | `maintenance` | `maintenance` | Tamper |

Not all local entries need a journal entry. The daily log itself might produce zero on-chain entries (if nothing in it is worth fingerprinting) or multiple (if several highlights and a maintenance event happen).

### 8.2 Content Hash Algorithm

```
hash = SHA-256(
  entry.created_at + "|" +
  entry.journal_type + "|" +
  content_body_markdown
)
```

The hash covers the substance (what was learned, what was done) but not mutable metadata (tags, related links). This ensures the hash proves the content existed at a point in time, even if metadata is updated later.

### 8.3 Tamper vs. Full Mode

Following SCHEMA_DESIGN.md:

- **Full mode:** Content is on-chain. Hash is derived from on-chain content. Restore possible. Use for significant highlights, public core entries.
- **Tamper mode:** Content stays local. Hash is the only on-chain witness. Verification by re-hashing local file. Use for maintenance, routine notes, project snapshots.

The choice is per-entry, not per-system. A significant highlight gets full mode. A routine parameter tweak gets tamper mode. Both are valid journal entries.

### 8.4 Verification

To verify an entry hasn't been tampered with:
1. Read local file, strip frontmatter
2. Compute SHA-256 using the algorithm above
3. Query Data Contract for matching `content_hash`
4. If match: content is unchanged since write time
5. If no match: content was modified (could be legitimate — highlights get updated)

---

## 9. MEMORY.md Format

MEMORY.md is the curated index. No frontmatter (it's the root, not an entry).

```markdown
# MEMORY.md — Trixia Long-Term Memory Index

## Active Context
<!-- Brief state of what's happening now -->

## People
| Name | Role | Detail | Triggers |
|------|------|--------|----------|
| Jon | Human/user | `memory/people/jon.md` | Jon, user |

## Projects
| Project | Status | Detail | Triggers |
|---------|--------|--------|----------|
| Dash Memory | Active | `memory/projects/openclaw-dash-memory.md` | dash, data-contract |

## Highlights
| Date | Highlight | Detail |
|------|-----------|--------|
| 2026-08-14 | 5% trail optimal | `memory/highlights/2026-08-14-trailing-stop.md` |

## Drill-Down Rules
<!-- When to load which files -->

## Reference Files
| File | Purpose |
|------|---------|
| `AGENTS.md` | Operating rules |
| `SOUL.md` | Tone and values |
```

**Rules:**
- Tables for people, projects, highlights — scannable in one glance.
- Triggers column tells future sessions when to load the linked file.
- `## Active Context` is the first section — loads when the session starts.
- No entries without a linked detail file. MEMORY.md points, it doesn't store.

---

## 10. Validation

A valid memory file satisfies:

1. Has YAML frontmatter with `type` and `created` fields
2. `type` matches its directory location (a `highlight` type file is in `memory/highlights/`)
3. `related` paths point to files that exist (if present)
4. Content body is non-empty
5. `updated` ≥ `created`

Validation script:

```bash
find memory/ -name "*.md" -exec grep -l "^---" {} \; | while read f; do
  type=$(grep "^type:" "$f" | head -1 | awk '{print $2}')
  echo "$f → type=$type"
done
```

---

## 11. Migration from Current State

Current files don't have frontmatter. Migration is optional but recommended.

1. **Daily logs:** Add frontmatter to new entries. Existing files can be migrated opportunistically.
2. **Decisions → highlights:** Existing `memory/decisions/` files should be renamed to `memory/highlights/`. Update `type` in frontmatter from `decision` to `highlight`. Keep `dash.category: decision` for Data Contract alignment.
3. **Projects:** Add frontmatter.
4. **People:** Add frontmatter.
5. **MEMORY.md:** Rename "Recent Decisions" table to "Highlights". Update paths from `decisions/` to `highlights/`.

No rush. New entries follow the schema. Existing files migrated opportunistically.

---

## 12. Open Questions

1. Should the content hash include or exclude frontmatter? (Current spec: excludes.)
2. How do we handle highlight updates? If we revise a highlight, do we write a new journal entry or update the existing one? (Dash doesn't support update-in-place.)
3. Should `related` be bidirectional? (If A lists B, should B auto-list A?)
4. What's the right cadence for sealing journal entries to Dash? Per-write, daily batch, or event-triggered?

---

## 13. Backlog

### 13.1 Receipt System (v1.1)

**Status:** Designed, not yet implemented
**Design doc:** `openclaw-dash-memory/RECEIPT_DESIGN.md`

Seal and Journal operations generate local JSON receipts as proof of on-chain write. Receipts are created after the Dash document write, not before — eliminating the frontmatter enforcement burden.

**Key decisions:**
- Receipts stored in `.seal-receipts/{seal,journal}/` directories
- CLI flags: `--receipt` (default on), `--no-receipt`, `--receipt-dir`
- New `dash-memory receipts` command for listing and verifying
- Receipts include: seal_number, dash_doc_id, content_hash, session_id, 1f916_seal_id
- Index file (`index.json`) optional — receipts are self-contained

**Depends on:** Journal command implementation

### 13.2 Journal Command (v1.1)

**Status:** Schema defined, not yet implemented
**Schema:** `openclaw-dash-memory/schemas/journal.json`

`dash-memory journal` creates structured journal entries on Dash with rich metadata (entry_type, category, destination_policy). Distinct from `seal` which is pure integrity verification.

**Seal vs Journal divide:**
- **Seal:** "Has this file changed?" — hash chain, minimal metadata
- **Journal:** "What happened and when?" — structured logging, queryable by type/category

**Depends on:** Receipt system for local proof of on-chain write

### 13.3 ATTESTATION_SEAL_SPEC.md Update

**Status:** Needs alignment with dash-memory CLI

Update the spec to reflect:
- CLI commands for creating seals and attestations
- v4 contract IDs (current spec references older contracts)
- Receipt system as the announcement-ready feature
- Workflow section: "Seal your memory" → CLI → on-chain → receipt

**Timing:** After Journal command is implemented

### 13.4 Frontmatter as Receipt (Design Note)

**Status:** Design discussion complete

Instead of requiring frontmatter before sealing, generate frontmatter as a receipt after the on-chain write. This flips the model:

- **Before:** Frontmatter required → seal
- **After:** Seal → frontmatter as receipt

**Benefits:**
- No enforcement burden on agent
- Deterministic (CLI generates receipts)
- Queryable locally without hitting Dash
- Audit trail of what's on-chain

**Implemented as part of:** Receipt System (§13.1)

---

*Created: 2026-08-15*
*Updated: 2026-08-20 — Added Backlog section (§13) with Receipt System, Journal Command, SPEC update, and Frontmatter-as-Receipt design.*
*Owner: Trixia (draft), Jon (review and approval)*
