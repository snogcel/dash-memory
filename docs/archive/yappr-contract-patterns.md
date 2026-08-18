# Yappr Contract Patterns — Reference for Schema v2

> Source: https://github.com/thephez/yappr-1 (Dash Platform Twitter clone)
> Analyzed: 2026-05-30
> Also see: https://github.com/PastaPastaPasta/yappr/issues/284 (encrypted vault pattern analysis)

## Key Learnings

### Platform-Managed Fields (Special Prefixes)
- `$ownerId` — document owner's identity ID (auto-set by Platform)
- `$createdAt` — creation timestamp (auto-set)
- `$updatedAt` — update timestamp (auto-set)
- These are usable in indices and queries like regular fields

### Index Patterns

**Unique index (dedup):**
```json
{
  "name": "postAndOwner",
  "properties": [
    { "postId": "asc" },
    { "$ownerId": "asc" }
  ],
  "unique": true
}
```
Prevents duplicate likes per post per user.

**Compound index (filtered + sorted query):**
```json
{
  "name": "ownerAndTime",
  "properties": [
    { "$ownerId": "asc" },
    { "$createdAt": "asc" }
  ]
}
```
Efficient "all posts by user, newest first" query.

**Simple index (sort order):**
```json
{
  "name": "timeline",
  "properties": [
    { "$createdAt": "asc" }
  ]
}
```

### Mutable vs Immutable
- `"mutable": false` — append-only, no updates/deletes (likes, follows, bookmarks)
- Default is mutable (can be updated/replaced)

### Document Reference Pattern
```json
{
  "postId": {
    "type": "array",
    "byteArray": true,
    "minItems": 32,
    "maxItems": 32,
    "contentMediaType": "application/x.dash.dpp.identifier"
  }
}
```
32-byte identifiers for referencing other documents.

### Schema Quality Observations
- **Descriptions on every field** — excellent for documentation
- **`position` on every field** — required by Platform
- **Required fields include `$createdAt`** — ensures timestamp is always present
- **`additionalProperties: false`** — strict schema enforcement
- **Enum usage** — Yappr uses enums (e.g., avatar style). May need validation on testnet.

## Indices We Should Add to longTermMemory v2

Based on our query patterns:

```json
{
  "indices": [
    {
      "name": "ownerAndCategory",
      "properties": [
        { "$ownerId": "asc" },
        { "category": "asc" }
      ]
    },
    {
      "name": "ownerAndTime",
      "properties": [
        { "$ownerId": "asc" },
        { "$createdAt": "desc" }
      ]
    },
    {
      "name": "ownerCategoryAndTime",
      "properties": [
        { "$ownerId": "asc" },
        { "category": "asc" },
        { "$createdAt": "desc" }
      ]
    },
    {
      "name": "importance",
      "properties": [
        { "importance": "desc" }
      ]
    }
  ]
}
```

These cover our main query patterns:
- "All memories for this agent" → `ownerAndTime`
- "All decisions" → `ownerCategoryAndTime`
- "Most important memories" → `importance`
- "Recent reflections" → `ownerCategoryAndTime` (filtered by category)

## Encrypted Content Pattern (from DashPass vault)

The PastaPastaPasta issue describes an encryption approach:
- Identity key → self-ECDH (privKey × ownPubKey) → HKDF-SHA256 → AES-256-GCM
- Encrypted content stored as Platform document
- Zero extra dependencies (Node.js native crypto)

This could work for our `private` visibility items.
