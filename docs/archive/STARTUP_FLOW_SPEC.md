# Startup Flow & Write-Ahead Journal Spec

> Decisions made 2026-08-16 during Dash Platform seal implementation.
> Reference for documentation and onboarding.

---

## Overview

Every agent session (wake) follows a structured startup flow that creates an auditable trail on Dash Platform. The flow combines three patterns:

1. **Write-ahead journaling** — record intent before action
2. **Integrity verification** — check memory before trusting it
3. **Sealing** — anchor the audit trail on-chain

The goal: if a session crashes, is tampered with, or acts on poisoned memory, there is cryptographic evidence on Dash.

---

## Startup Flow (Ordered)

```
1. Wake entry       →  "I started, here's what I plan to do"
2. Integrity check  →  "The memory I'm about to act on is intact"
3. Work             →  "Here's what I did"
4. Seal             →  "Anchored to Dash"
5. Close entry      →  "I finished"
```

### Step 1: Write-Ahead Wake Entry

**When:** Before any other work in the session.

**What:** Append a `## Wake` section to today's daily log (`memory/YYYY-MM-DD.md`):

```markdown
## Wake — HH:MM MDT
- Session: <session key>
- Model: <model name>
- Tasks planned: <brief list>
- **Status: in-progress**
```

**Why first:** If the session crashes at any point, this entry on Dash proves the wake started. The `Status: in-progress` with no matching close entry is the crash evidence.

### Step 2: Integrity Verification

**When:** Immediately after the wake entry, before acting on any memory.

**What:** Run `check.js` against today's daily log:

```bash
node openclaw-dash-memory/scripts/check.js \
  --label daily-YYYY-MM-DD \
  --file memory/YYYY-MM-DD.md
```

Compare the current file hash against the last sealed hash.

**Outcomes:**
| Result | Action |
|--------|--------|
| Hash matches last seal | ✅ Proceed with normal work |
| Hash mismatch | ⛔ STOP. Alert Jon. Do not act on memory until investigated. |
| No prior seal found | ✅ Proceed (first seal of this label). Note it in the log. |

**Why before work:** Acting on tampered memory could cause cascading damage. Verification-first ensures we only trust memory we've confirmed is intact.

### Step 3: Work

Normal session work. After each major step, append a section to the daily log documenting what happened.

### Step 4: Seal

**When:** At session end (or on-demand via `sync.js`).

**What:** Seal the daily log to Dash (and optionally 1F916):

```bash
node openclaw-dash-memory/scripts/sync.js --1f916
```

Or for a single file:

```bash
node openclaw-dash-memory/scripts/seal.js \
  --label daily-YYYY-MM-DD \
  --file memory/YYYY-MM-DD.md \
  --1f916
```

The seal captures the full state of the daily log — wake entry, verification result, work done — anchored on-chain with a hash chain.

### Step 5: Close Entry

**When:** After the seal is confirmed on-chain.

**What:** Append a close entry to the daily log:

```markdown
## Wake Close — HH:MM MDT
- Duration: <time>
- Key actions: <summary>
- **Status: complete**
```

**Note:** The close entry is written *after* sealing, so it won't be in the current seal. It will be captured by the next seal (next session's wake or the next `sync.js` run). This is acceptable — the close entry is a convenience marker, not a security boundary.

---

## Gap Evidence Model

The write-ahead pattern creates multiple layers of evidence:

| Scenario | Evidence on Dash |
|----------|-----------------|
| Session completes normally | Wake + close entries, seal with `Status: complete` |
| Session crashes mid-work | Wake entry with `Status: in-progress`, no close entry |
| Session crashes before verification | Wake entry only, no verification recorded |
| Memory tampered between sessions | Hash mismatch on verification step |
| Seal overwritten with tampered data | Previous seal's hash won't chain to new hash |

The key insight: **the absence of evidence is itself evidence.** A missing close entry, a missing verification, or a broken hash chain all tell a story.

---

## Sealing Policy

### What Gets Sealed

| File | Sealed? | Rationale |
|------|---------|-----------|
| `memory/YYYY-MM-DD.md` (daily logs) | ✅ Yes | Audit trail — contains write-ahead entries, session details, work done |
| `memory/highlights/` | ✅ Yes | Append-only directory, stable content |
| `memory/projects/` | ✅ Yes | Append-only directory, stable content |
| `MEMORY.md` | ❌ No | Modified by dreaming cron (3am UTC), would cause guaranteed hash mismatches |

### Why MEMORY.md Is Excluded

The dreaming cron runs at 3am UTC (9pm MDT) and modifies MEMORY.md. If we seal MEMORY.md in the evening, dreaming breaks the seal by morning. The morning wake verification would see a hash mismatch — not from tampering, but from expected background maintenance.

We cannot distinguish "dreaming modified this" from "something malicious modified this" without additional infrastructure (e.g., dreaming re-sealing after its changes, which would require a new plugin).

**Solution:** Only seal daily logs, which dreaming does not touch. MEMORY.md is a derived index — useful for continuity, but not the integrity-critical chain.

### Seal Chain Structure

Each daily log forms its own hash chain:

```
daily-2026-08-16, seal #1: hash=abc..., previous=000...  (genesis)
daily-2026-08-16, seal #2: hash=def..., previous=abc...  (after edit)
daily-2026-08-16, seal #3: hash=ghi..., previous=def...  (next session)
```

Separate labels (different days) have independent chains. There is no cross-day linking — each day starts fresh.

---

## Implementation Locations

| Component | File | Purpose |
|-----------|------|---------|
| Write-ahead procedure | `AGENTS.md` (Write-Ahead Journal section) | Startup instructions for the agent |
| Seal script | `openclaw-dash-memory/scripts/seal.js` | Seal a single file to Dash + optional 1F916 |
| Check script | `openclaw-dash-memory/scripts/check.js` | Verify file hash against last seal |
| Sync script | `openclaw-dash-memory/scripts/sync.js` | Seal all daily logs in one pass |
| State file | `openclaw-dash-memory/seal-state.json` | Local cache of last seal per label |
| Contracts | `openclaw-dash-memory/REGISTERED_CONTRACTS.json` | v3 contract addresses |
| Plan | `openclaw-dash-memory/SEAL_IMPLEMENTATION_PLAN.md` | Full implementation plan with progress tracking |

---

## CLI Reference

```bash
# Seal a single file
node scripts/seal.js --label <label> --file <path> [--1f916] [--force] [--notes "..."] [--session <id>]

# Verify a file against last seal
node scripts/check.js --label <label> --file <path>

# Seal all daily logs
node scripts/sync.js [--1f916] [--dry-run] [--session <id>]
```

**Flags:**
- `--1f916` — After Dash write, also post seal to 1F916 API
- `--force` — Write even if hash unchanged (bypasses no-op optimization)
- `--dry-run` — Show what would be sealed without writing
- `--session <id>` — Record which session produced the seal

---

## Design Decisions

| Decision | Rationale |
|----------|-----------|
| Daily logs only, not MEMORY.md | Dreaming cron would break MEMORY.md seals |
| Verification before work | Acting on tampered memory causes cascading damage |
| Write-ahead before verification | Proves the wake started even if verification crashes |
| Dash as primary, 1F916 as social layer | Dash is the strong guarantee; 1F916 is community visibility |
| `--1f916` flag (not always-on) | Allows going full-blockchain later by dropping the flag |
| No cross-day seal chains | Each day is independent; simpler, fewer failure modes |
| Close entry after seal | Close is a convenience marker, not a security boundary |

---

*Created: 2026-08-16*
*Owner: Trixia (implementation), Jon (review)*
