# dash-memory

CLI for Dash Memory — seal, sync, check, and verify memory files on Dash Platform blockchain.

## Installation

```bash
npm install -g dash-memory
```

Or from source:

```bash
git clone https://github.com/jonian/dash-memory
cd dash-memory
npm install -g .
```

## Quick Start

```bash
# Seal all memory files
dash-memory sync --1f916

# Check integrity
dash-memory status

# Seal a specific file
dash-memory seal -l my-config -f /path/to/config.json

# Verify a file
dash-memory check -l my-config -f /path/to/config.json
```

## Commands

| Command | Description |
|---------|-------------|
| `dash-memory seal` | Seal a single file to Dash |
| `dash-memory sync` | Seal all memory files (batch) |
| `dash-memory check` | Verify a file against its last seal |
| `dash-memory status` | Batch integrity check |

## Configuration

The CLI auto-discovers your workspace. If it can't find memory files:

1. Set `DASH_MEMORY_WORKSPACE` environment variable
2. Or create `~/.config/dash-memory/config.json` with `{"workspace": "/path/to/workspace"}`

## Requirements

- Node.js 18+
- Dash Platform identity in `.secrets/dash-identity-*.json`
- 1F916 API key in `.secrets/1f916.key` (optional, for `--1f916` flag)

## License

MIT
