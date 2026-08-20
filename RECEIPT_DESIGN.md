# Receipt System Design

> Seal and Journal operations generate local JSON receipts as proof of on-chain write.

---

## Receipt Directory Structure

```
.seal-receipts/
├── index.json                     # Master index (optional, for quick lookups)
├── seal/
│   ├── daily-2026-08-18.json
│   ├── daily-2026-08-19.json
│   ├── daily-2026-08-20.json
│   ├── memory-highlights.json
│   └── memory-projects.json
└── journal/
    ├── 2026-08-20-cli-milestone.json
    └── 2026-08-20-seal-system.json
```

**Rationale:**
- `seal/` mirrors the label structure from `seal-state.json`
- `journal/` uses entry slugs for human readability
- `index.json` is optional — receipts are self-contained, index is for convenience

---

## Receipt Schema

### Seal Receipt

```json
{
  "version": "1.0",
  "type": "seal",
  "label": "daily-2026-08-20",
  "seal_number": 4,
  "dash_doc_id": "2UbMDXegqtRtfiPmcU9XtXsCjGfYxBtzKFr8btz5ptrY",
  "content_hash": "d9ff825ce4a4378403bae9af71c3b8d3ee8c4b7ef7e94ee1114c1aac1b041969",
  "previous_hash": "7c8ff81596a4978103bae9af71c3b8d3ee8c4b7ef7e94ee1114c1aac1b041969",
  "sealed_at": "2026-08-20T05:17:00Z",
  "session_id": "f7563ab6-df27-44f2-aaa6-1a5b07cf6bde",
  "file_path": "memory/2026-08-20.md",
  "file_hash": "d9ff825ce4a4378403bae9af71c3b8d3ee8c4b7ef7e94ee1114c1aac1b041969",
  "synced_1f916": true,
  "onef916_seal_id": 517
}
```

### Journal Receipt

```json
{
  "version": "1.0",
  "type": "journal",
  "entry_id": "core:2026-08-20:001",
  "journal_type": "memory.seal",
  "category": "integrity",
  "label": "cli-milestone",
  "seal_number": 1,
  "dash_doc_id": "...",
  "content_hash": "...",
  "previous_hash": "...",
  "sealed_at": "2026-08-20T05:17:00Z",
  "session_id": "f7563ab6-df27-44f2-aaa6-1a5b07cf6bde",
  "file_path": "memory/highlights/2026-08-20-cli-milestone.md",
  "file_hash": "...",
  "write_mode": "full",
  "destination_policy": ["dash", "1f916"],
  "synced_1f916": true,
  "onef916_seal_id": 518
}
```

---

## CLI Flags

### Global Flags (all commands)

| Flag | Default | Description |
|------|---------|-------------|
| `--receipt` | `true` | Generate receipt after successful write |
| `--no-receipt` | — | Skip receipt generation |
| `--receipt-dir <path>` | `.seal-receipts/` | Custom receipt directory |

### seal Command

```bash
# Seal with receipt (default behavior)
dash-memory seal -l daily-2026-08-20 -f memory/2026-08-20.md

# Seal without receipt
dash-memory seal -l daily-2026-08-20 -f memory/2026-08-20.md --no-receipt

# Seal to custom receipt directory
dash-memory seal -l daily-2026-08-20 -f memory/2026-08-20.md --receipt-dir /path/to/receipts
```

### sync Command

```bash
# Sync all files with receipts (default)
dash-memory sync

# Sync without receipts
dash-memory sync --no-receipt

# Sync with 1F916 and receipts
dash-memory sync --1f916
```

### journal Command (future)

```bash
# Create journal entry with receipt
dash-memory journal -l cli-milestone -f memory/highlights/2026-08-20-cli-milestone.md \
  --type memory.seal --category integrity --public

# Journal entry without receipt
dash-memory journal -l cli-milestone -f ... --no-receipt
```

### receipts Command (new)

```bash
# List all receipts
dash-memory receipts --list

# List only seal receipts
dash-memory receipts --list --type seal

# List only journal receipts
dash-memory receipts --list --type journal

# Verify a receipt against Dash
dash-memory receipts --verify daily-2026-08-20

# Verify all receipts
dash-memory receipts --verify-all

# Show receipt details
dash-memory receipts --show daily-2026-08-20
```

---

## Seal vs Journal: The Divide

| Aspect | Seal | Journal |
|--------|------|---------|
| **Purpose** | Integrity verification | Structured logging |
| **Question answered** | "Has this file changed?" | "What happened and when?" |
| **Metadata** | Minimal (hash, label, chain) | Rich (type, category, policy) |
| **Content on-chain** | Hash only | Hash + optional metadata |
| **Use cases** | Daily logs, config, any file | Highlights, decisions, discoveries |
| **Queryability** | By label only | By type, category, destination |
| **Receipt type** | `seal` | `journal` |

**When to use which:**
- **Seal:** "I want to prove this file hasn't been tampered with"
- **Journal:** "I want to record that this event happened, categorized as X, visible to Y"

---

## Index File (Optional)

`index.json` provides a quick lookup without reading all receipts:

```json
{
  "version": "1.0",
  "updated_at": "2026-08-20T05:17:00Z",
  "seals": {
    "daily-2026-08-20": {
      "seal_number": 4,
      "sealed_at": "2026-08-20T05:17:00Z",
      "receipt_path": "seal/daily-2026-08-20.json"
    },
    "memory-projects": {
      "seal_number": 3,
      "sealed_at": "2026-08-20T05:17:00Z",
      "receipt_path": "seal/memory-projects.json"
    }
  },
  "journals": {
    "core:2026-08-20:001": {
      "journal_type": "memory.seal",
      "sealed_at": "2026-08-20T05:17:00Z",
      "receipt_path": "journal/2026-08-20-cli-milestone.json"
    }
  }
}
```

---

## Implementation Order

1. **Receipt generation** — Add to `seal` and `sync` commands
2. **Receipt verification** — `receipts --verify` checks hash against Dash
3. **Journal command** — Create journal entries with receipts
4. **Index maintenance** — Update `index.json` on each write
5. **1F916 integration** — Receipts include `onef916_seal_id` when synced
