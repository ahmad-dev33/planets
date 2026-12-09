# API Contract

A REST + JSON API for the production game. The client is a thin, optimistic view;
the server is authoritative. Every mutating call is authenticated, validated and
idempotent.

- **Base URL**: `https://api.digtheplanet.example/v1`
- **Auth**: `Authorization: Bearer <access-token>` (short-lived JWT) + refresh
  cookie/flow.
- **Mutations**: require `Idempotency-Key: <uuid-v4>`.
- **Content type**: `application/json; charset=utf-8`.
- **Versioning**: path-based (`/v1`). Breaking changes → `/v2`.
- **Machine spec**: [`openapi.yaml`](./openapi.yaml) (OpenAPI 3.1).

## Conventions

### Idempotency

- Client generates one UUID per logical action and reuses it on retries.
- Server stores `(key → response)` for ≥24h. Duplicate key → identical response,
  no double effect.
- A key reused with a *different* body → `409 idempotency_conflict`.

### Error envelope

```json
{
  "error": {
    "code": "insufficient_energy",
    "message": "Not enough energy for that swing.",
    "retryable": false,
    "details": { "required": 3, "available": 1 }
  }
}
```

| HTTP | `code` (examples) | Meaning |
| ---- | ----------------- | ------- |
| 400 | `invalid_request` | Schema/validation failure |
| 401 | `unauthenticated` | Missing/expired token |
| 403 | `forbidden` | Not your resource / banned |
| 404 | `not_found` | Unknown planet/expedition |
| 409 | `conflict`, `idempotency_conflict`, `already_claimed` | State conflict |
| 422 | `not_frontier`, `tile_already_dug`, `insufficient_energy` | Business rule |
| 429 | `rate_limited` | Slow down (`Retry-After`) |
| 500 | `internal_error` | Server bug (safe to retry with same key) |

### Time & numbers

- All balances are **integer** base units (no floats).
- Timestamps are **ISO-8601 UTC**; server time is authoritative.
- Pagination: `?cursor=...&limit=...` with a `nextCursor` in responses.

## Endpoints

### `POST /auth/device`

Create or resume a device account. No credentials required.

**Request**
```json
{ "deviceId": "uuid", "appVersion": "1.4.0", "platform": "ios" }
```
**Response `200`**
```json
{
  "accountId": "acc_01H...",
  "accessToken": "eyJ...",
  "expiresIn": 900,
  "refreshToken": "rt_01H...",
  "isNew": true
}
```
Rate-limited per IP/device. Never returns PII for existing accounts without
proof.

---

### `GET /me`

Current balances, upgrades, cores, planet progress, energy, boost.

**Response `200`**
```json
{
  "accountId": "acc_01H...",
  "balances": { "dust": 1014, "coins": 1 },
  "energy": { "current": 141, "max": 150, "regenAt": "2026-12-09T12:00:03Z" },
  "boostUntil": null,
  "upgrades": { "pickaxe": 2, "drill": 1, "battery": 1 },
  "cores": ["iron"],
  "currentPlanet": "verdant",
  "planets": {
    "verdant": { "unlocked": true, "expedition": 3, "clears": 2, "firstClear": true },
    "crimson": { "unlocked": true, "expedition": 2, "clears": 1, "firstClear": true },
    "crystal": { "unlocked": false, "expedition": 1, "clears": 0, "firstClear": false }
  },
  "serverTime": "2026-12-09T12:00:01Z"
}
```

---

### `GET /planets/{planetId}/expedition`

Server-generated field for the current expedition (seed + config version). The
client renders from this; the server keeps the canonical dug set.

**Response `200`**
```json
{
  "planetId": "verdant",
  "expedition": 3,
  "seed": "verdant:3:v1",
  "radius": 5.3,
  "hardness": 1.36,
  "total": 89,
  "dug": ["5,1", "5,0"],
  "configVersion": 7
}
```

---

### `POST /planets/{planetId}/expedition/dig`

One swing. Idempotent.

**Headers**: `Idempotency-Key: <uuid>`

**Request**
```json
{ "expedition": 3, "x": 4, "y": 1, "auto": false }
```
`auto: true` marks an idle auto-drill swing. Both paths cost the same energy;
manual swings use the player's boosted click damage, while auto-drill stays
unboosted at 55% of click damage. The client and server compute this
identically, so the optimistically rendered field matches the authoritative one.
**Response `200`**
```json
{
  "ok": true,
  "result": {
    "tile": { "x": 4, "y": 1, "dug": true },
    "energy": 138,
    "dustDelta": 4,
    "balance": { "dust": 1018, "coins": 1 },
    "progress": { "dug": 9, "total": 89, "complete": false },
    "eventId": "evt_01H..."
  }
}
```
**Errors**: `not_frontier`, `tile_already_dug`, `insufficient_energy`,
`expedition_mismatch`, `rate_limited`.

> The server recomputes frontier validity and completion from its own dug set.
> `complete: true` here is a *hint*; the reward is issued by `/claims` below.

---

### `POST /planets/{planetId}/expedition/claim`

Claim the clear reward. Server verifies completion; one claim per expedition.

**Headers**: `Idempotency-Key: <uuid>`

**Response `200`**
```json
{
  "ok": true,
  "reward": { "coins": 1, "firstClear": false },
  "expedition": { "cleared": 3, "next": 4 },
  "balance": { "dust": 1018, "coins": 2 },
  "nextHardness": 1.54
}
```
**Errors**: `not_complete`, `already_claimed`, `planet_locked`.

---

### `POST /upgrades/{upgradeId}/buy`

**Headers**: `Idempotency-Key: <uuid>`
**Request**
```json
{ "expectedLevel": 2 }
```
`expectedLevel` guards against double-buy races.
**Response `200`**
```json
{
  "ok": true,
  "upgrade": { "id": "pickaxe", "level": 3 },
  "balance": { "dust": 900, "coins": 1 }
}
```
**Errors**: `max_level`, `insufficient_dust`, `level_changed`.

---

### `POST /planets/{planetId}/unlock`

**Headers**: `Idempotency-Key: <uuid>`
**Response `200`**
```json
{ "ok": true, "planet": { "id": "crimson", "unlocked": true }, "balance": { "dust": 900, "coins": 0 } }
```
**Errors**: `already_unlocked`, `insufficient_coins`.

---

### `POST /planets/{planetId}/travel`

**Response `200`**
```json
{ "ok": true, "currentPlanet": "crimson" }
```
**Errors**: `planet_locked`.

---

### `POST /cores/{coreId}/buy`

**Headers**: `Idempotency-Key: <uuid>`
**Response `200`**
```json
{ "ok": true, "cores": ["iron", "magma"], "balance": { "dust": 900, "coins": 3 } }
```
**Errors**: `already_owned`, `slots_full`, `insufficient_coins`.

---

### `POST /ads/reward/claim`

Redeem a **server-verified** ad view. The client cannot claim directly; it must
reference an SSV record created by the ad network's callback.

**Headers**: `Idempotency-Key: <uuid>`
**Request**
```json
{ "ssvId": "ssv_01H..." }
```
**Response `200`**
```json
{
  "ok": true,
  "granted": { "energyRefill": true, "boostSeconds": 120 },
  "energy": { "current": 150, "max": 150 },
  "boostUntil": "2026-12-09T12:02:01Z"
}
```
**Errors**: `ad_not_verified`, `ad_already_used`, `daily_cap_reached`.

---

### `POST /webhooks/ad-ssv` (server-to-server)

Called by the ad network. **Not** for clients.

- Verify ECDSA signature with the network's rotating public keys.
- Reject stale timestamps and replayed transaction ids.
- Persist an `ssv` record; enqueue the grant (idempotent on transaction id).
- Reply `200` quickly; do work in the queue.

See [`SECURITY.md`](./SECURITY.md) §4.

---

### `POST /store/verify` (IAP)

**Headers**: `Idempotency-Key: <uuid>`
**Request**
```json
{ "platform": "apple", "receipt": "base64...", "productId": "cosmetic_aurora" }
```
Server verifies with the store, grants the item, and records an order.
**Errors**: `invalid_receipt`, `already_redeemed`, `product_unknown`.

---

### `POST /assets/claim`

Mint a purchased/earned NFT to the player's wallet (server signs).

**Headers**: `Idempotency-Key: <uuid>`
**Request**
```json
{ "assetId": "asset_01H..." }
```
**Response `202`**
```json
{ "ok": true, "status": "pending", "txHash": null }
```
Poll `GET /assets/{assetId}` until `status: confirmed`.

---

### `GET /assets/{assetId}`

```json
{
  "id": "asset_01H...",
  "kind": "erc721",
  "chain": "base",
  "contract": "0x...",
  "tokenId": "42",
  "status": "confirmed",
  "txHash": "0x..."
}
```

---

### `GET /config`

Signed, versioned client config (balance, planet defs, prices). The client caches
and refreshes when `version` changes.

```json
{ "version": 7, "signature": "…", "config": { "planets": [], "upgrades": [], "limits": {} } }
```

---

### `POST /account/reset` (support/admin only)

Not exposed to clients. Account reset is a support action with audit logging.

## Rate limits (per account unless noted)

| Endpoint | Limit |
| -------- | ----- |
| `POST /auth/device` | 5/min per IP |
| `POST .../dig` | 10/s burst, sustained ≤ energy regen |
| `POST .../claim` | 1 per expedition |
| `POST /ads/reward/claim` | 20/day, 3/min |
| `POST /upgrades/*` | 30/min |
| `POST /store/verify` | 10/min |
| `GET *` | 120/min |

`429` responses include `Retry-After` seconds.

## Auth flow

1. Client → `POST /auth/device` → access + refresh token.
2. Client calls API with `Authorization: Bearer`.
3. On `401`, client refreshes once; refresh rotates.
4. Optional upgrade to email/social keeps the same `accountId` (progress intact).

## Example: a full dig → clear → claim flow

```
POST /auth/device                         → tokens
GET  /me                                  → state
GET  /planets/verdant/expedition          → seed + dug
POST /planets/verdant/expedition/dig      (× N)  → tile deltas
POST /planets/verdant/expedition/claim    → +1 coin, next expedition
POST /upgrades/pickaxe/buy                → spend dust
POST /planets/crimson/unlock              → spend coins
```

Every `POST` carries a unique `Idempotency-Key`; the client retries the same key
on network failure.

The complete schema is in [`openapi.yaml`](./openapi.yaml).
