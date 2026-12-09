# Roadmap

A phased delivery plan from the current playable prototype to a secure, launched
game. Each phase ends in a shippable, verifiable state.

---

## Phase 0 — Prototype (done)

**Goal:** prove the loop is fun and the seams are right.

- [x] Canvas planet field, frontier digging, destruction, particles.
- [x] Stardust upgrades, Planet Coins, planet unlocks, permanent cores.
- [x] Rewarded-ad demo (refill + 2× boost).
- [x] Per-planet expeditions, +18% hardness, persistence.
- [x] Strict TypeScript, production build, dev-only QA hook stripped.
- [x] Docs: architecture, security, economy, blockchain, API, legal.

**Exit:** you can play end to end and understand the production plan.

## Phase 1 — Server-authoritative core (foundation)

**Goal:** move truth off the client.

- Accounts (device-first) + sessions.
- PostgreSQL schema (accounts, balances, ledger, planet_progress, expeditions).
- Commands: `dig`, `claim`, `upgrade`, `unlock`, `travel`, `core` — all
  idempotent, all in transactions.
- Server-side energy regen and completion recomputation.
- Client swapped from `state.ts` to an API client with optimistic updates +
  rollback.
- **Ledger** for every balance change; reconciliation job.

**Exit:** editing `localStorage` or the network requests cannot create value.

## Phase 2 — Ads & monetization

**Goal:** real ads, verified rewards, first revenue.

- Integrate AdMob/AppLovin rewarded ads (Capacitor or web SDK).
- **SSV callback** + signature verification + replay protection.
- Daily ad caps, per-account rate limits.
- In-app purchases (cosmetics, planets, coin packs) with store receipt
  validation.
- Economy dashboards (faucet/sink, ad grant rate).

**Exit:** ad revenue funds a bounded reward pool; no client-claimable grants.

## Phase 3 — PWA & mobile shell

**Goal:** installable, store-ready.

- PWA (manifest, service worker, offline shell).
- Capacitor wrapper for iOS/Android; native ad + IAP plugins.
- Age gate, privacy policy, terms, consent (GDPR/CCPA), store assets.
- Performance/polish pass (mobile frame rate, touch, safe areas).

**Exit:** installable on all three platforms; passes store review.

## Phase 4 — Crypto assets (Base L2)

**Goal:** real ownership for cosmetics, optional coin wrapper.

- Deploy audited ERC-721 (cosmetics) + optional capped ERC-20 on Base Sepolia.
- Embedded wallets (Privy/Alchemy); no seed phrase for players.
- Server-side mint on verified purchase; indexer mirrors chain → `assets`.
- Multisig (Safe) + timelock for admin/mint roles.
- Independent audit; publish report; bug bounty.
- **No token sale.** Ownership, not speculation.

**Exit:** players own cosmetics on Base; keys and mint authority are secured.

## Phase 5 — Live operations

**Goal:** sustain and grow.

- Season/battle-pass content, new planets, cores, cosmetics.
- Live config (server-signed) for balance changes without app updates.
- A/B testing (ethical), retention analytics, support tooling.
- Economy tuning from dashboards; sink expansion as faucet grows.
- Content cadence and community.

**Exit:** a live game with a monitored, balanced economy.

## Phase 6 — Scale (only if needed)

- Read replicas, caching, queue scaling.
- If throughput/latency demands: dedicated rollup via a reputable provider.
- **Never** hand-build an L1 for a game (see `BLOCKCHAIN.md`).

---

## Cross-cutting tracks (run every phase)

| Track | Cadence |
| ----- | ------- |
| Security review | Every phase gate + pen test before launch |
| Smart-contract audit | Before any mainnet deploy |
| Legal/compliance | Before ads, IAP, and any token |
| Accessibility | Every UI change (contrast, focus, ARIA) |
| Performance budget | Keep bundle small, 60fps on mid mobile |
| Analytics | Privacy-respecting, opt-in where required |
| Backups/DR | PITR + restore drills |
| Support | Ticketing, account recovery, refunds |

## What to decide now

1. **Platform first:** web/PWA or mobile stores first? (Affects ad + IAP plugin
   choice.)
2. **Chain:** confirm **Base L2** (recommended) vs. another L2.
3. **Token scope:** in-game-only coins, or also an optional on-chain ERC-20?
   (Recommend: off-chain gameplay + optional ERC-20 for ownership; no sale.)
4. **Backend build vs. buy:** custom API vs. a game-backend service (e.g.,
   managed Postgres + auth + queues) to move faster.
5. **Budget for audit:** reserve for one contract audit + one app pen test before
   launch.

## Risk register (top items)

| Risk | Likelihood | Impact | Mitigation |
| ---- | ---------- | ------ | ---------- |
| Ad SSV integration blocked on a network | Medium | High | Choose networks with documented SSV; fallback to soft-only grants |
| Economy inflation | Medium | Medium | Energy throttle + ad budget + sink cadence + dashboards |
| Store rejection (tokens/NFT rules) | Medium | High | Declare tokenized assets; follow Apple/Google NFT rules; legal review |
| Regulatory (securities/gambling) | Low–Medium | Very high | No cash-out, no yield, no loot boxes; legal opinion before token |
| Smart-contract bug | Low | Very high | OpenZeppelin, audits, caps, pause, timelock |
| Key compromise | Low | Very high | KMS/HSM, multisig, low-balance hot wallet, monitoring |
| Scope creep | High | Medium | Phase gates; ship the loop first |

See [`SECURITY.md`](./SECURITY.md), [`ECONOMY.md`](./ECONOMY.md),
[`BLOCKCHAIN.md`](./BLOCKCHAIN.md), and [`LEGAL-RISKS.md`](./LEGAL-RISKS.md).
