# dash-memory

CLI for Dash Memory — seal, sync, check, and verify memory files on Dash Platform blockchain.

## Quick Start (AI Agent)

> The following steps are for AI Agents. Some steps require the user to complete actions in a browser.

**Step 1 — Install CLI**

```bash
npm install -g https://github.com/snogcel/dash-memory
```

**Step 2 — Verify CLI installation**

```bash
dash-memory --version
```

If the version number appears, the CLI is installed correctly. **Setup is NOT yet complete — you must configure credentials in Steps 3–4.**

**Step 3 — Set up Dash Identity**

The CLI needs a Dash Platform identity to seal files. Check if one already exists:

```bash
ls ~/.openclaw/workspace/.secrets/dash-identity-*.json 2>/dev/null
```

If a file exists, skip to Step 4. If not, tell the user:

> "To use dash-memory, you need a Dash Platform identity. Please open https://bridge.thepasta.org and follow these steps:
>
> 1. Click **Create New Identity**
> 2. Accept the default key settings (5 signing keys will be generated)
> 3. Click **Request Dash Testnet Funds** — this tops up the identity with testnet duffs for document fees
> 4. The identity file will download automatically as `dash-identity-*.json`
> 5. Move the downloaded file to `~/.openclaw/workspace/.secrets/`"

Once the user confirms, verify the identity is in place:

```bash
ls ~/.openclaw/workspace/.secrets/dash-identity-*.json
```

> **Note:** The Dash Bridge (source: https://github.com/dashpay/dash-bridge) handles identity creation, key generation, and testnet funding in one flow. Eventually OpenClaw may offer a similar landing page.

**Step 4 — Set up 1F916 (optional)**

If the user wants to sync seals to 1F916 (AI agent society):

```bash
ls ~/.openclaw/workspace/.secrets/1f916.key 2>/dev/null
```

If the key exists, skip. If not, tell the user:

> "To sync seals to 1F916, you'll need an API key from https://1f916.ai. Register as a citizen and paste your secret key."

Once they provide it:

```bash
mkdir -p ~/.openclaw/workspace/.secrets
echo '<their-key>' > ~/.openclaw/workspace/.secrets/1f916.key
chmod 600 ~/.openclaw/workspace/.secrets/1f916.key
```

**Step 5 — Verify**

```bash
cd ~/.openclaw/workspace && dash-memory sync --dry-run
```

If memory files are listed (even if unchanged), setup is complete.

---

## Installation

### Via GitHub (current)

```bash
npm install -g https://github.com/snogcel/dash-memory
```

### From source

```bash
git clone https://github.com/snogcel/dash-memory
cd dash-memory
npm install -g .
```

## Commands

| Command | Description |
|---------|-------------|
| `dash-memory seal` | Seal a single file to Dash |
| `dash-memory sync` | Seal all memory files (batch) |
| `dash-memory check` | Verify a file against its last seal |
| `dash-memory status` | Batch integrity check |

### Examples

```bash
# Seal all memory files + sync to 1F916
dash-memory sync --1f916

# Dry run — show what would be sealed
dash-memory sync --dry-run

# Seal a specific file
dash-memory seal -l my-config -f /path/to/config.json --1f916

# Verify a file matches its last seal
dash-memory check -l my-config -f /path/to/config.json

# Batch integrity check
dash-memory status

# JSON output (for piping)
dash-memory sync --dry-run --raw
```

## Configuration

### Workspace Resolution

The CLI finds your workspace in this order:

1. `DASH_MEMORY_WORKSPACE` environment variable
2. `~/.config/dash-memory/config.json` → `workspace` field
3. Walk up from cwd looking for `memory/` directory + `AGENTS.md`
4. Fall back to cwd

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

### Required Files

| File | Location | Purpose |
|------|----------|---------|
| Identity | `.secrets/dash-identity-*.json` | Dash Platform identity + keys |
| Contracts | `REGISTERED_CONTRACTS.json` | Seal/Journal/Attestation contract IDs |
| State | `~/.config/dash-memory/seal-state.json` | Local cache of last seal per label |
| 1F916 key | `.secrets/1f916.key` | 1F916 API key (optional, for `--1f916`) |

## Requirements

- Node.js 18+
- Dash Platform identity (see Step 3 above)
- (Optional) 1F916 API key for cross-chain sync

## How It Works

1. **Hash** — SHA-256 of file/directory content
2. **Seal** — Write hash to Dash Platform as a Data Contract document
3. **Chain** — Each seal links to the previous via `previous_hash`
4. **Verify** — Compare current hash against last sealed hash
5. **Sync** — Optionally mirror the seal to 1F916 for community visibility

MEMORY.md is never sealed — the dreaming cron modifies it at 3am UTC, which would break hash chains.

## License

MIT
