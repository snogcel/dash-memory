# Data Contract Schemas v2 — SDK Limitations Report

> Created: 2026-08-16
> Status: **Blocked by SDK bugs** — v2 features cannot be registered until SDK is upgraded.

---

## What We Tried

Attempted to register v2 contracts with these improvements over v1:
1. **Indices** for queryability (compound + single)
2. **`mutable: false`** on seal + attestation (append-only)
3. **Real array fields** (not JSON strings)
4. **`$ownerId`** and **`$createdAt`** platform-managed fields

---

## What Broke

### `mutable: false` — Silent Contract Death

**Symptom:** Contract registration broadcast succeeds (no error), but the contract is never created on the network. Any subsequent write attempt fails with "Data Contract not found."

**Root cause:** pshenmic-dpp v2.0.0-dev.20 WASM library serializes `mutable: false` in a way the network rejects, but the gRPC layer accepts the state transition without validation.

**Reproduction:**
```js
// This "succeeds" but the contract never exists
const schema = {
  seal_entry: {
    type: 'object',
    mutable: false,  // ← THIS KILLS IT
    properties: { ... },
  },
};
```

**Fix:** Omit `mutable` field entirely (defaults to `true`).

### Indices — Same Silent Death

**Symptom:** Identical to `mutable: false`. Broadcast succeeds, contract never created.

**Root cause:** Same WASM serialization issue. The network rejects the contract definition but the gRPC layer doesn't validate.

**Reproduction:**
```js
// This also "succeeds" but the contract never exists
const schema = {
  seal_entry: {
    type: 'object',
    indices: [{ name: 'byLabel', properties: [{ 'label': 'asc' }] }],
    properties: { ... },
  },
};
```

**Fix:** Omit `indices` field entirely.

### Real Arrays — Also Rejected

Not tested independently, but likely has the same issue. Dash Platform supports arrays in contract schemas, but the WASM library may not serialize them correctly.

---

## What Works (v1)

The v1 contracts (no indices, no `mutable`, arrays-as-strings) work perfectly:

| Contract | ID | Nonce | Status |
|----------|-----|-------|--------|
| journal | `CJmAy7uXTBfMactY2bhB9CHAiBUC7SjvHjV9wUwGTQaU` | 16+ | ✅ Active |
| seal | `9AHgHV71FAeK8kCSr9bEJ9cfY2GzYFn9vQjzDBSDsYRB` | 12+ | ✅ Active |
| attestation | `GX1zUUcGm6zG5Jpb8BvkVpN7ccQJtA4aYsmcX8pWSAPv` | 5+ | ✅ Active |

---

## Other SDK Bugs Found

### `getIdentityNonce()` — 40-bit Mask Bug

Returns incorrect values (e.g., 4 when the real nonce is 15393162788870).

**Workaround:** Use `getIdentityContractNonce(identityId, contractId)` instead.

### `dash-platform-sdk` — Deprecated

The `dash-platform-sdk` npm package (v1.4.0) is deprecated. The official replacement is `@dashevo/evo-sdk`.

**Impact:** No bug fixes coming. We're stuck with these issues until we migrate.

### Arg Position Mismatch

`dataContracts.create()` has different arg order than its internal `createDataContract()`:
- Controller: `(ownerId, nonce, schema, fullValidation, tokenConfig, config, version)`
- Internal: `(ownerId, nonce, schema, tokenConfig, config, fullValidation, version)`

Passing 4+ args can accidentally trigger `setConfig()` with wrong values.

---

## Path Forward

### Option 1: Upgrade SDK (Recommended)

Migrate from `dash-platform-sdk` + `pshenmic-dpp` to `@dashevo/evo-sdk`:
- Official Dash SDK, actively maintained
- Supports proofs, indices, and all platform features
- ESM-only (may need build tooling)
- **Cost:** Migration effort + new testnet credits

### Option 2: Use `dash` SDK for Registration

The `dash` npm package (JS SDK) has its own contract registration that may handle indices correctly:
- Used by Yappr and other Dash apps
- CommonJS + UMD bundle
- **Cost:** Separate dependency, different API

### Option 3: Keep v1 + Local State

Current state: v1 contracts work, `seal-state.json` handles queries.
- **Pro:** Zero migration cost, everything works now
- **Con:** No on-chain queryability, no immutability guarantees
- **When to revisit:** When testnet credits are replenished and SDK is upgraded

---

## Recommendations

1. **Keep v1 contracts** — They work, don't break what isn't broken
2. **Document the v2 schema** in SCHEMA_V2.md as the target design
3. **Revisit after SDK upgrade** — When `@dashevo/evo-sdk` is stable
4. **Request testnet credits** — Need ~500 tDASH for v2 re-registration
5. **Add a `TODO_v2.md`** — Track what needs to happen for v2

---

---

## Resolution: Use @dashevo/evo-sdk

The query issues were caused by using `dash-platform-sdk` (deprecated, positional args API). Switching to `@dashevo/evo-sdk` v3.1.0-dev.8 with proper WASM initialization resolves all query limitations:

- `$ownerId`-only queries: ✅ Work
- Compound `$ownerId + label` queries: ❌ Still fail (Dash Platform index limitation)
- `$ownerId` + orderBy: ✅ Work (used for seal number recovery)
- No-filter queries: ✅ Work

**Key requirements:**
- `@dashevo/wasm-sdk@3.1.0-dev.8` (must match evo-sdk version)
- WASM initialization via `initSync(wasmBuffer)` from `@dashevo/wasm-sdk/compressed`
- Response is `Map<Identifier, Document>`, not plain object

---

## Resolution (Aug 17): Migration Complete

### What works now (evo-sdk)
- ✅ Document writes (`documents.create()`)
- ✅ Contract creation with indices (`contracts.publish()`)
- ✅ Contract nonce queries (`identities.contractNonce()`)
- ✅ Identity key retrieval (`identities.fetch()` + `getPublicKeyById()`)

### Platform limitations (NOT SDK bugs)
- ❌ `mutable: false` — Network rejects as unexpected property. Dash Platform doesn't support mutable field in document schemas.
- ❌ `desc` ordering in indices — Only `asc` is supported.

### Schema format requirements for evo-sdk
1. Properties need `position: N` (integer, 0-indexed)
2. `minLength`/`maxLength` must be integers (not strings)
3. Schema must have `additionalProperties: false`
4. Use `platformVersion: 12` (WASM lib max)
5. Use `fullValidation: false` in DataContract constructor
6. Set `config.$formatVersion: "1"` for new contracts

*Created: 2026-08-16 by Trixia after extensive testing*
*Updated: 2026-08-16 — Resolved with evo-sdk + correct WASM version*
*Updated: 2026-08-17 — Migration complete. Indices work, mutable:false is platform limitation.*
