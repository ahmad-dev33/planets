# Authoritative Server

A dependency-free Node server that owns the game economy. The client is a thin,
optimistic view; this server validates every command and is the only source of
truth for balances, rewards, completion, and ad grants.

It **reuses the same pure modules as the client** (`src/data.ts`,
`src/planet.ts`, and the economy functions in `src/state.ts`), so balance can
never drift between client and server — but only the server result is trusted.

---

## Run it

```bash
npm install                 # once
npm run server:build        # bundle to server/dist/server.mjs (esbuild)
npm run server:start        # http://127.0.0.1:8787
```

Environment variables:

| Variable      | Default                     | Purpose                          |
| ------------- | --------------------------- | -------------------------------- |
| `PORT`        | `8787`                      | Listen port                      |
| `HOST`        | `127.0.0.1`                 | Bind address                     |
| `CORS_ORIGIN` | `*`                         | Allowed web origin (set in prod) |
| `DTP_DB`      | `server/.data/db.json`      | JSON store path (dev only)       |

Then, in another shell:

```bash
npm run server:smoke        # end-to-end assertions against the running server
```

The smoke test creates a device account, digs authoritatively, checks idempotent
replays and conflicts, tests ad SSV replay protection, **clears all 89 Verdant
tiles through the API**, claims the coin, and buys an upgrade.

## Why a JSON store?

Local development has no Postgres. `server/store.ts` implements the persistence
interface against a single JSON document with **atomic writes** (temp file +
rename, serialized). Production swaps this one module for Postgres using
[`schema.sql`](./schema.sql); nothing else changes.

## Endpoints

All commands require `Authorization: Bearer <token>` and an
`Idempotency-Key: <uuid>` header.

| Method | Path | Purpose |
| ------ | ---- | ------- |
| `POST` | `/v1/auth/device` | Create/resume a device account, issue a token |
| `GET`  | `/v1/me` | Balances, energy, upgrades, cores, planet progress |
| `GET`  | `/v1/config` | Versioned game config |
| `GET`  | `/v1/planets/:id/expedition` | Server-generated field (seed, dug set, damage) |
| `POST` | `/v1/planets/:id/expedition/dig` | One validated swing |
| `POST` | `/v1/planets/:id/expedition/claim` | Claim clear reward (server verifies completion) |
| `POST` | `/v1/planets/:id/unlock` | Buy a planet with coins |
| `POST` | `/v1/planets/:id/travel` | Set current planet |
| `POST` | `/v1/upgrades/:id/buy` | Buy an upgrade (guards stale levels) |
| `POST` | `/v1/cores/:id/buy` | Buy a permanent core |
| `POST` | `/v1/ads/reward/claim` | Redeem a verified ad view |
| `POST` | `/v1/webhooks/ad-ssv` | Ad-network SSV callback (dev stub) |
| `GET`  | `/v1/health` | Liveness |

Full request/response shapes are in [`../docs/API.md`](../docs/API.md) and
[`../docs/openapi.yaml`](../docs/openapi.yaml).

## What makes it authoritative

- **Server recomputes everything.** Frontier validity, tile HP, energy, dust,
  completion and rewards are derived from the account's own persisted state and
  the deterministic seed. The client cannot assert a result.
- **Per-tile damage is persisted** (`AccountRecord.damage`), so HP survives
  requests instead of resetting — otherwise a tile could never break.
- **Idempotency** stores `(key → response, body hash)`. Replays return the same
  body; reusing a key with a different body is a `409`.
- **Ledger**: every dust/coin change appends a row with a reason and ref.
- **Ads**: a verified `ssvId` is single-use and capped per day. (Production links
  this to the ad network's signed callback — see `docs/SECURITY.md` §4.)
- **Rate limits** per account and per IP.

## Security notes / gaps before production

This is a **developer-facing** server, not the final deployment:

- Tokens are HMAC-signed with a generated secret; use short-lived access tokens +
  refresh rotation and a secret from a secret manager.
- The SSV webhook is a stub — **verify ECDSA signatures** and timestamps.
- No HTTPS/TLS termination here; put it behind a proxy/load balancer.
- JSON persistence is single-process only; move to Postgres + Redis.
- Add structured logging, OpenTelemetry traces, and economy dashboards.
- Add per-endpoint quotas, abuse detection, and account status enforcement.

See [`../docs/SECURITY.md`](../docs/SECURITY.md) for the full model.

## Wiring the web client

The client is currently local-first (the prototype). To run it against this
server, call the endpoints above from an API layer and treat successful
responses as authoritative; keep the existing optimistic rendering for feel.
The exact seams are in `src/main.ts` (`requestDig`, `onTileCleared`, `claimAd`)
and `src/state.ts`. A follow-up step is to add `src/api.ts` + a
`VITE_API_URL` toggle and route the actions through it.
