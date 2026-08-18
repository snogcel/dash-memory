# CLAUDE.md

This file provides guidance to AI agents when working with the dash-memory CLI.

## CRITICAL RULE — Read This First

**ALL memory sealing and integrity verification MUST use `dash-memory` via the skills below.**

This includes: sealing files, checking integrity, verifying hashes, syncing to blockchain, batch checks, and any memory integrity operations.

**NEVER do any of the following to seal or verify memory:**
- Manually compute SHA-256 hashes and write them to files
- Run `node openclaw-dash-memory/scripts/seal.js` directly (use `dash-memory seal` instead)
- Use `evo-sdk` or `wasm-sdk` directly for document writes
- Any method other than `dash-memory`

**Why:** The CLI handles WASM initialization, identity loading, Dash connection, state management, 1F916 sync, and chain recovery automatically. Bypassing it risks state corruption, missing nonces, or broken hash chains.

**When a user asks anything about memory sealing or integrity — always invoke the matching skill and run the CLI command. No exceptions.**

## Available Skills

| Skill | Purpose | When to Use |
|-------|---------|-------------|
| `dash-memory` | Seal, sync, check, verify memory files on Dash Platform | User asks to seal memory, check integrity, verify hashes, sync to blockchain |

## Quick Decision Guide

| User says | Action |
|-----------|--------|
| "seal memory", "seal the logs", "sync to dash" | `dash-memory sync --1f916` |
| "check integrity", "verify memory", "is my memory intact" | `dash-memory status` |
| "seal this file", "seal MEMORY.md" | `dash-memory seal -l <label> -f <file>` |
| "check this file", "verify this" | `dash-memory check -l <label> -f <file>` |
| "what's sealed", "seal status" | `dash-memory status` |
| "dry run", "what would be sealed" | `dash-memory sync --dry-run` |

## Installation

If `dash-memory` is not found:

```bash
npm install -g /path/to/dash-memory-0.1.0.tgz
```

Or from source:

```bash
cd openclaw-dash-memory && npm install -g .
```

## Configuration

The CLI auto-discovers your workspace. If it can't find memory files:

1. Set `DASH_MEMORY_WORKSPACE` environment variable to your workspace root
2. Or create `~/.config/dash-memory/config.json` with `{"workspace": "/path/to/workspace"}`
3. Or run from within the workspace directory

## Credentials

The CLI reads credentials from `.secrets/` in your workspace:

- `dash-identity-*.json` — Dash Platform identity (required)
- `1f916.key` — 1F916 API key (optional, only needed for `--1f916` flag)
- `agent-key.pem` — Signing key for 1F916 signatures (optional)

Never expose these files in logs, screenshots, or chat messages.
