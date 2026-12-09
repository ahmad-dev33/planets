# Dig the Planet

A playable browser prototype of an idle mining game with two currencies, planet
unlocks, permanent upgrades, in-app rewarded ads, and a documented path to a
secure, server-authoritative economy with real crypto rails.

> **Status:** prototype. Everything below the "Prototype" heading runs entirely
> on the client and saves to `localStorage`. It is intentionally *not* secure and
> holds **no real money, no real ads, and no real crypto**. The production design
> that fixes this lives in [`docs/`](./docs/).

---

## Play it

```bash
npm install
npm run dev      # http://localhost:5173
```

Other scripts:

| Script            | What it does                                   |
| ----------------- | ---------------------------------------------- |
| `npm run dev`     | Vite dev server with HMR                       |
| `npm run build`   | Type-check (`tsc --noEmit`) + production build |
| `npm run preview` | Serve the built `dist/` locally                |
| `npm run typecheck` | Type-check only                              |

Requirements: Node 20+ (tested on Node 26), npm 10+.

## How to play

- **Dig** the glowing *frontier* tiles by clicking/tapping them. You can only dig
  tiles that touch the surface or an already-excavated tile.
- **Clear every tile** of a planet to finish the expedition and earn **Planet
  Coins**.
- Spend **Stardust** (soft currency) on rig upgrades: Pickaxe (tap damage),
  Auto-drill (idle speed), Battery (max energy).
- Spend **Planet Coins** in the **Shop** to unlock new planets and buy permanent
  **Cores** — one-time boosts that apply to every expedition.
- The **Auto-drill** excavates for you while you idle.
- The **rewarded ad** button refills energy and grants a 2× dig boost (a demo
  countdown stands in for a real ad).

Three planets ship in the prototype:

| Planet  | Unlock cost | First-clear reward | Notes                         |
| ------- | ----------- | ------------------ | ----------------------------- |
| Verdant | free        | 1 coin             | Starter world, 89 tiles       |
| Crimson | 2 coins     | +2 bonus (3 total) | Harder rock, 97 tiles         |
| Crystal | 6 coins     | +4 bonus (5 total) | Hardest, 105 tiles            |

Each planet keeps its own expedition count and dug-tile progress. Clearing a
planet starts the next expedition at **+18% hardness**.

## Features in this prototype

- Circular, per-tile planet field rendered on Canvas 2D with layered strata,
  atmosphere, ore crystals, cracks, particles, floating reward text and
  screen shake.
- Deterministic field generation from a seed (`planet:expedition`) so a reload
  rebuilds the same planet without storing every tile.
- Click + idle auto-drill, per-tile HP, energy costs and passive energy regen.
- Persistent save (sanitized on load), per-planet progress, upgrades, cores.
- Rewarded-ad demo flow with countdown, energy refill and a stacking dig boost.
- Shop with Planets and Cores tabs, affordability gating, live re-render.
- Procedural WebAudio SFX (no audio assets, starts on first gesture).
- Strict TypeScript (`strict` + `noUncheckedIndexedAccess`), zero runtime
  dependencies. Vite is the only build dependency.

## Project structure

```
.
├── index.html            # App shell, HUD, modals
├── src/
│   ├── main.ts           # Boot, orchestration, the server seams
│   ├── state.ts          # Save schema, sanitize, economy mutations
│   ├── planet.ts         # Tile generation, frontier rules, progress
│   ├── scene.ts          # Canvas renderer + input
│   ├── ui.ts             # DOM HUD, shop, modals, toasts
│   ├── data.ts           # All balance + static definitions
│   ├── sfx.ts            # WebAudio synth
│   └── style.css         # Dark sci-fi UI
└── docs/                 # Production design (read these next)
```

All game balance is in `src/data.ts`. The client never hardcodes rewards in the
render layer; rewards and persistence flow through `state.ts`, which is the exact
surface a server replaces.

## Prototype limitations (by design)

- Save data lives in `localStorage` and is fully editable by the player.
- Rewards, ad grants and planet clears are computed on the client.
- No accounts, no server, no anti-cheat, no rate limiting.
- The "ad" is a five-second local countdown, not a real served ad.
- "Planet Coins" are numbers in a save file, not tokens.

Every one of these is addressed in the production documents below.

## Documentation

| Doc | Contents |
| --- | -------- |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Client/server split, authoritative game loop, data model, stack, scaling |
| [`docs/SECURITY.md`](./docs/SECURITY.md) | Threat model, command validation, idempotency, ad SSV, key management, audit plan |
| [`docs/ECONOMY.md`](./docs/ECONOMY.md) | Currencies, faucets/sinks, ad-funded reward pool, NFT design, fair-play rules |
| [`docs/BLOCKCHAIN.md`](./docs/BLOCKCHAIN.md) | Why Base L2 (not a custom L1), token/NFT contracts, wallets, upgrades, ops |
| [`docs/API.md`](./docs/API.md) | REST contract, auth, idempotency, errors, example flows |
| [`docs/openapi.yaml`](./docs/openapi.yaml) | Machine-readable OpenAPI 3.1 spec |
| [`docs/ROADMAP.md`](./docs/ROADMAP.md) | Phased delivery plan from prototype to launch |
| [`docs/LEGAL-RISKS.md`](./docs/LEGAL-RISKS.md) | App-store, securities, gambling, ads, privacy and NFT compliance notes |

## Security posture (summary)

The prototype is honest about what it is: a *demo*. The production target is:

1. **Server-authoritative** — the client sends intents, the server validates and
   owns all balances, rewards and completion.
2. **Idempotent commands** — every mutation carries a client nonce; retries are
   safe and replay is rejected.
3. **Verified ads** — rewarded grants require a server-verified SSV callback.
4. **Custodial-by-default wallets** — embedded wallets with KMS-held keys; no
   seed phrase for mainstream players.
5. **Audited contracts** — OpenZeppelin-based ERC-20/ERC-721, multisig + timelock
   admin, external audit before mainnet.
6. **Compliance first** — age gating, no investment promises, store-policy
   review, jurisdictional legal review.

See [`docs/SECURITY.md`](./docs/SECURITY.md) for the full model.

## License

Proprietary prototype. Add a license before distributing.
