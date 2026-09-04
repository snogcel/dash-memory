---
name: dash-memory
description: Seal, sync, check, and verify memory files on Dash Platform blockchain. Use when user asks to seal memory, check integrity, verify hashes, sync to blockchain, run seal-check, manage memory integrity on Dash, create journal entries, or list/verify receipts. Provides cryptographic audit trail for agent memory via Dash Data Contracts.
argument-hint: "seal -l <label> -f <file> [--1f916] [--force] | sync [--dry-run] [--1f916] | check -l <label> -f <file> | status | journal -t <type> -f <file> | receipts [--list|--show|--verify]"
metadata:
  cliHelp: "dash-memory --help"
---

**IMPORTANT: Always use `dash-memory` commands below. Do NOT manually hash files, run raw evo-sdk scripts, or bypass the CLI. The CLI handles WASM initialization, identity loading, Dash connection, and state management automatically.**

**IMPORTANT: If `dash-memory` is not installed, tell the user to run `npm install -g <path-to-tarball>` or `npm install -g dash-memory`. Do NOT fall back to running scripts directly.**

Use the `dash-memory` CLI to seal memory files to Dash Platform, verify integrity, and sync to 1F916.

## Commands

| Command | Description | Use When |
|---------|-------------|----------|
| `dash-memory seal` | Seal a single file to Dash | User wants to seal one specific file |
| `dash-memory sync` | Seal all memory files (batch) | User wants to seal everything, or says "seal memory" |
| `dash-memory check` | Verify a file against its last seal | User wants to check if a file has been tampered with |
| `dash-memory status` | Batch integrity check | User wants to verify all sealed files at once |
| `dash-memory journal` | Write a structured journal entry | User wants to record what happened (not just hash) |
| `dash-memory receipts` | List/verify receipts | User wants to see proof of on-chain writes |

## Sub-command Reference

### seal

```bash
dash-memory seal -l <label> -f <file> [--1f916] [--force] [--session <id>] [--notes <text>]
```

| Flag | Required | Description |
|------|----------|-------------|
| `-l, --label` | Yes | Label for this seal (e.g. `daily-2026-08-18`) |
| `-f, --file` | Yes | File or directory to seal |
| `--1f916` | No | Also sync to 1F916 after Dash write |
| `--force` | No | Write even if hash is unchanged |
| `-s, --session` | No | Session ID that produced this seal |
| `-n, --notes` | No | Notes about what changed |
| `--raw` | No | Output raw JSON |

### sync

```bash
dash-memory sync [--dry-run] [--1f916] [--session <id>]
```

| Flag | Description |
|------|-------------|
| `--dry-run` | Show what would be sealed without writing |
| `--1f916` | Also sync to 1F916 after each Dash write |
| `-s, --session` | Session ID that produced this seal |
| `--raw` | Output raw JSON |

**Auto-discovers:** today + yesterday daily logs, `memory/highlights/`, `memory/projects/`. MEMORY.md is excluded (dreaming cron would break seals).

### check

```bash
dash-memory check -l <label> -f <file>
```

| Flag | Required | Description |
|------|----------|-------------|
| `-l, --label` | Yes | Label to check against |
| `-f, --file` | Yes | File or directory to verify |
| `--raw` | No | Output raw JSON |

### status

```bash
dash-memory status [--raw]
```

Runs batch integrity check against `seal-check-config.json`. Writes results to `seal-check-status.json`. Use this for startup verification.

### journal

```bash
dash-memory journal -t <type> -f <file> [-c <category>] [-S <summary>] [--public]
```

| Flag | Required | Description |
|------|----------|-------------|
| `-t, --type` | Yes | Entry type: `core`, `suspend`, `note` |
| `-f, --file` | Yes | File containing the entry content |
| `-c, --category` | No | Category (decision, preference, tool, project, person, fact, maintenance, identity, continuity, discovery, general) |
| `-S, --summary` | No | One-sentence summary |
| `-p, --policy` | No | Destination policy (pipe-delimited: `local|dash|1f916|public`) |
| `--public` | No | Make entry public (core entries only) |
| `--no-receipt` | No | Skip receipt generation |
| `--raw` | No | Output raw JSON |

**Seal vs Journal:** Seal = "has this file changed?" (integrity). Journal = "what happened and when?" (structured logging).

### receipts

```bash
dash-memory receipts [--list] [--show <id>] [--verify <id>] [--verify-all]
```

| Flag | Description |
|------|-------------|
| `--list` | List all receipts (default) |
| `--type <type>` | Filter by type: seal, journal, or all |
| `--show <id>` | Show full receipt details |
| `--verify <id>` | Verify receipt hash against Dash |
| `--verify-all` | Verify all receipts |
| `--raw` | Output raw JSON |

## Configuration

### Workspace Resolution

The CLI finds your workspace in this order:

1. `DASH_MEMORY_WORKSPACE` environment variable
2. `~/.config/dash-memory/config.json` → `workspace` field
3. Walk up from cwd looking for `memory/` directory + `AGENTS.md`
4. Fall back to cwd

### Required Files

| File | Location | Purpose |
|------|----------|---------|
| Identity | `.secrets/dash-identity-*.json` | Dash Platform identity + keys |
| Contracts | `REGISTERED_CONTRACTS.json` | Seal/Journal/Attestation contract IDs |
| State | `seal-state.json` | Local cache of last seal per label |
| 1F916 key | `.secrets/1f916.key` | 1F916 API key (optional, for --1f916) |

### Global Config (optional)

For non-standard workspace locations:

```bash
mkdir -p ~/.config/dash-memory
cat > ~/.config/dash-memory/config.json << 'EOF'
{
  "workspace": "/path/to/your/workspace"
}
EOF
```

## Common Workflows

### Daily Seal (end of session)

```bash
dash-memory sync --1f916
```

### Startup Verification

```bash
dash-memory status
# Check exit code: 0 = all match, 1 = mismatches found
```

### Seal a Specific File

```bash
dash-memory seal -l my-config -f /path/to/config.json --notes "Updated API key"
```

### Verify a File

```bash
dash-memory check -l my-config -f /path/to/config.json
```

## Notes

- All commands output human-readable text by default. Add `--raw` for JSON output (pipe-friendly).
- MEMORY.md is never sealed — the dreaming cron modifies it at 3am UTC, which would break hash chains.
- The CLI uses Dash testnet by default. No mainnet configuration.
- 1F916 sync is optional and only runs with the `--1f916` flag.
- Sealing to Dash costs a small amount of testnet duffs. No real funds involved.
