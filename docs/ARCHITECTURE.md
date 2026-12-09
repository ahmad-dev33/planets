# Architecture

This document describes the **production** architecture that the prototype is
designed to grow into. The prototype itself is a single client bundle; the
sections below mark clearly what exists today versus what must be built.

---

## 1. Goals

- **Never trust the client** with anything that can become value (coins, NFTs,
  ad grants, purchases).
- Keep the game **playable offline-ish and snappy** (optimistic UI, local
  rendering) while a server remains the source of truth.
- Make the economy **auditable** — every coin and token has a ledger entry.
- Ship on **mobile stores and web** from one codebase.
- Keep the crypto layer **boring and standard** (Base L2 + ERC-20/ERC-721).

## 2. Today vs. target

| Concern              | Prototype (now)                  | Production (target)                              |
| -------------------- | -------------------------------- | ------------------------------------------------ |
| State authority      | Browser (`localStorage`)         | Server (PostgreSQL), client is a thin view       |
| Balances             | Numbers in a save file           | Ledger tables + on-chain token for real assets   |
| Rewards              | Computed client-side             | Server-issued, signed, idempotent                |
| Ads                  | 5s local countdown               | AdMob/AppLovin rewarded + server-side verification (SSV) |
| Planets / cores      | Static config                    | Server config (versioned, signed)                |
| Auth                 | none                             | Device account → optional social/email + wallet  |
| Anti-cheat           | none                             | Server validation, rate limits, anomaly detection |
| Crypto               | none                             | Base L2 tokens/NFTs via embedded wallets         |

## 3. High-level topology

```
┌──────────────────────────────┐        HTTPS / WSS         ┌───────────────────────────────────┐
│  Client (web / PWA / mobile) │  ───────────────────────▶  │  Edge / API Gateway (CDN + WAF)    │
│                              │                            └───────────────┬───────────────────┘
│  • Canvas 2D renderer        │                                            │
│  • Optimistic UI             │                              ┌─────────────▼─────────────┐
│  • Local prediction only     │                              │  Game API (stateless)      │
│  • Never authoritative       │                              │  • Auth / sessions         │
└──────────────────────────────┘                              │  • Command validation      │
                                                              │  • Reward issuance         │
                                                              │  • Rate limiting           │
                                                              └───┬───────────┬───────────┬┘
                                                                  │           │           │
                                              ┌───────────────────▼──┐  ┌─────▼─────┐  ┌──▼───────────────┐
                                              │ PostgreSQL (primary) │  │  Redis    │  │  Job queue        │
                                              │ • accounts, ledgers  │  │ • cache   │  │  (BullMQ/SQS)     │
                                              │ • expeditions, NFTs  │  │ • locks   │  │  • ad SSV         │
                                              │ • audit log          │  │ • rate    │  │  • chain writes   │
                                              └──────────────────────┘  └───────────┘  │  • webhooks       │
                                                                                         └──┬───────────┬───┘
                                                                                            │           │
                                                                              ┌─────────────▼──┐   ┌────▼─────────────┐
                                                                              │ Ad network SSV │   │ Chain (Base L2)  │
                                                                              │ (signed callbacks)│ │ ERC-20 / ERC-721 │
                                                                              └────────────────┘   └──────────────────┘
```

The client can *predict* (show a tile breaking, tick energy down) but the server
decides. If the two disagree, the server wins and the client reconciles.

## 4. The authoritative game loop

Every player action is a **command** sent to the server. The server:

1. **Authenticates** the session (signed cookie / short-lived JWT).
2. **Loads** the relevant aggregate (account, planet progress, expedition).
3. **Validates** the command against rules (frontier adjacency, energy cost,
   cooldowns, ad-grant eligibility).
4. **Applies** it inside a DB transaction with a **row lock** and an
   **idempotency key**.
5. **Writes** a ledger entry for any balance change and an audit record.
6. **Returns** the canonical result (new balances, tile state delta, event id).

```
POST /v1/commands/dig
Idempotency-Key: <uuid-v4>
{ "planetId": "crimson", "expedition": 2, "x": 3, "y": -1, "nonce": 41 }

200 {
  "ok": true,
  "result": {
    "tile": { "x": 3, "y": -1, "dug": true },
    "energy": 141,
    "dustDelta": 6,
    "progress": { "dug": 12, "total": 97, "complete": false },
    "eventId": "evt_01H..."
  }
}
```

Why commands and not REST-y resource edits? Because the game is fundamentally a
stream of validated state transitions, and command + idempotency gives exact
retry semantics over flaky mobile networks.

### Determinism

Planet fields are generated from a seed (`planetId:expedition`). The server owns
the seed and the generation algorithm version. The client can render locally from
the same seed, but **completion is only ever confirmed server-side** by comparing
the sent tile set against the server's own frontier-valid expansion. A tampered
client cannot assert "planet complete".

### Energy & time

Energy regen and boosts are functions of **server time**, stored as
`energyUpdatedAt` + `boostUntil` epochs. The client's clock is never trusted;
the server recomputes regen on every read/write.

## 5. Data model (PostgreSQL)

```sql
-- Accounts are device-first, upgradeable to email/social.
accounts (
  id            uuid primary key,
  created_at    timestamptz not null default now(),
  status        text not null default 'active',   -- active|banned|frozen
  country       text,                              -- for compliance/age gating
  birth_year    int,                               -- age gating
  flags         jsonb not null default '{}'
);

-- Soft/hard currency balances, mirrored to ledger.
balances (
  account_id    uuid primary key references accounts(id),
  dust          bigint not null default 0,
  coins         bigint not null default 0,         -- "Planet Coins" (off-chain first)
  version       bigint not null default 0          -- optimistic concurrency
);

-- Append-only. Every balance change is a row. The sum must equal balances.
ledger (
  id            bigserial primary key,
  account_id    uuid not null references accounts(id),
  currency      text not null,                     -- dust|coins|token
  delta         bigint not null,
  reason        text not null,                     -- dig|clear|purchase|ad_ssv|refund|mint
  ref           text,                              -- eventId / orderId / ssvId
  created_at    timestamptz not null default now()
);
create index on ledger (account_id, created_at);

planet_progress (
  account_id    uuid not null references accounts(id),
  planet_id     text not null,
  unlocked      boolean not null default false,
  expedition    int not null default 1,
  clears        int not null default 0,
  first_clear   boolean not null default false,
  hardness      numeric not null default 1,
  primary key (account_id, planet_id)
);

expeditions (
  id            uuid primary key,
  account_id    uuid not null,
  planet_id     text not null,
  expedition    int not null,
  seed          text not null,
  dug           text[] not null default '{}',      -- validated tile keys
  status        text not null default 'active',    -- active|cleared|abandoned
  created_at    timestamptz not null default now(),
  unique (account_id, planet_id, expedition)
);

cores_owned (
  account_id    uuid not null,
  core_id       text not null,
  acquired_at   timestamptz not null default now(),
  primary key (account_id, core_id)
);

-- Idempotency for commands and webhooks.
idempotency (
  key           text primary key,
  account_id    uuid not null,
  endpoint      text not null,
  response      jsonb not null,
  created_at    timestamptz not null default now()
);

-- On-chain mirror, one row per minted asset.
assets (
  id            uuid primary key,
  account_id    uuid not null,
  kind          text not null,                     -- erc20|erc721
  chain         text not null,                     -- base|base-sepolia
  contract      text not null,
  token_id      numeric,                           -- null for ERC-20
  tx_hash       text,
  status        text not null default 'pending',   -- pending|confirmed|failed
  created_at    timestamptz not null default now()
);

audit_log (
  id            bigserial primary key,
  account_id    uuid,
  actor         text not null,                     -- player|admin|system
  action        text not null,
  detail        jsonb not null default '{}',
  ip            inet,
  created_at    timestamptz not null default now()
);
```

**Invariant:** `SUM(ledger.delta) == balances.*` for every account, enforced by
a nightly reconciliation job that alerts on drift.

## 6. Client architecture

The prototype already separates cleanly; production keeps that shape:

- `scene.ts` — pure rendering + input. It calls hooks; it never awards anything.
- `state.ts` — currently mutations + save; production replaces this module with
  an API client + optimistic store.
- `ui.ts` — pure view of state.
- `main.ts` — orchestration and the hook seams (`requestDig`, `onTileCleared`,
  `claimAd`). These are exactly the calls that become API requests.

Target client stack:

- **Vite + TypeScript** (already), **PWA** (installable, offline shell).
- **Capacitor** to wrap the same web build for iOS/Android when store presence is
  needed (one codebase, native ad + IAP plugins).
- State: a small typed store (Zustand or a hand-rolled reducer). No heavy engine
  dependency is required for this tile game; Canvas 2D is enough. (If the visual
  scope grows, PixiJS is the next step — see `docs/ROADMAP.md`.)

### Optimistic UI rules

1. Apply the predicted change immediately (tile breaks, energy drops).
2. Mark the affected entities `pending`.
3. On server ack, replace with canonical values.
4. On rejection, roll back and toast the server's reason.
5. On timeout, retry with the **same** idempotency key.

## 7. Configuration & live balance

Game balance (`src/data.ts`) becomes **server config**:

- Stored in a versioned `game_config` table or a JSON blob in object storage.
- Signed and served with a version; the client caches the latest.
- Changes ship without an app release; the client shows a "balance updated"
  refresh if versions differ mid-session.
- Config changes are admin-audited and require two-person approval for economy
  numbers.

## 8. Scaling & reliability

- **Stateless API** behind a load balancer; sessions in Redis; horizontal scale.
- **PostgreSQL** primary + read replica; per-account row locks keep writes
  correct. Shard by account hash only if the game outgrows a single primary.
- **Redis** for rate limits, cooldowns, leaderboards, and short-lived locks.
- **Queue** (BullMQ on Redis, or SQS) for ad SSV processing, chain writes,
  webhooks, reconciliation.
- **Idempotent workers** — every job keyed by a business id.
- **Observability** — structured logs, OpenTelemetry traces, dashboards on
  economy faucets/sinks, error budgets (see `docs/SECURITY.md`).
- **Backups** — PITR on Postgres, ledger exports to cold storage.
- **Multi-region** read for latency; single-region writes until needed.

## 9. Environments

| Env       | Chain            | Notes                                    |
| --------- | ---------------- | ---------------------------------------- |
| local     | none / anvil     | Prototype save, fake ads                 |
| staging   | Base Sepolia     | Testnet tokens, sandbox ad SSV           |
| prod      | Base mainnet     | Real ads, real (audited) contracts       |

Config is environment-scoped; secrets live in a managed secret store (never in
the repo or client bundle).

## 10. What the prototype proves

- The **game feel** works: digging, frontier gating, completion, upgrades, cores,
  ads, shop, persistence.
- The **seams** are already in the right place (`SceneHooks`, `UIActions`), so the
  swap to a server is a wiring change, not a rewrite.
- The **economy** (dust sinks, coin faucets, ad boost) is tunable from one file.

See [`SECURITY.md`](./SECURITY.md) for how each seam is hardened, and
[`API.md`](./API.md) for the concrete contract.
