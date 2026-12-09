# Economy & Tokenomics

How Dig the Planet creates, spends, and backs its currencies — and how ad revenue
funds the Planet Coin reward pool without promising investment returns.

> **Not investment advice, not a security.** Planet Coins in this design are a
> *game reward*, not an investment. No cash-out, no yield, no profit-sharing. See
> [`LEGAL-RISKS.md`](./LEGAL-RISKS.md). Nothing here guarantees value.

---

## 1. Two currencies (keep it simple)

The prototype already separates them and production should keep the split:

| Currency | Prototype name | Type | Source | Spend on | Tradable |
| -------- | -------------- | ---- | ------ | -------- | -------- |
| Soft | **Stardust** (✦) | off-chain, non-monetary | digging tiles | rig upgrades | no |
| Hard | **Planet Coins** (◉) | off-chain reward, optionally on-chain ERC-20 for advanced assets | clearing planets, ads-funded pool | planets, cores, cosmetics, NFT mints | not by default |

Why not make everything a token? Because **soft currency keeps the game fun**
(cheap, inflatable, no legal weight) and **hard currency stays scarce and
auditable**. A single token for everything creates sell pressure on the core loop.

### Stardust (soft)

- **Faucet**: every cleared tile (ore tiles pay more), scaled by ore multiplier.
- **Sink**: rig upgrades (Pickaxe, Auto-drill, Battery).
- **Design**: inflationary by intent; it accelerates play but is never sold.
- **Anti-abuse**: server-issued per tile; rate-limited by energy.

### Planet Coins (hard)

- **Faucet**: clearing a planet (1 base + first-clear bonus per planet).
- **Sink**: unlocking planets, buying permanent cores, cosmetics, NFT mints.
- **Backing**: a share of net ad revenue funds the reward pool (see §4). Coins
  are a *claim on in-game content*, not on company revenue.
- **Scarcity**: emission is bounded by play time (energy) and by the ad budget.
- **Optional on-chain**: a "wrapped" ERC-20 for out-of-game ownership can exist,
  but gameplay coins stay off-chain by default (cheaper, faster, no wallet needed
  to play).

## 2. Faucets and sinks (the loop)

```
        ┌──────────── dig tiles ────────────┐
        │                                    ▼
   ┌────┴─────┐   spend    ┌───────────┐   clear planet   ┌──────────────┐
   │ Stardust │ ─────────▶ │  Upgrades │                  │ Planet Coins │
   └────▲─────┘            └─────┬─────┘                  └──────┬───────┘
        │                        │ faster/stronger               │
        │                        ▼                               ▼
        │                 clear planets faster          planets, cores, NFTs
        │                        │                               │
        └──────── more tiles ◀───┘                               │
                                                                 ▼
                                                        content, cosmetics
```

- Upgrades increase **clear speed** → more coins/hour → more content. A healthy
  positive loop, deliberately paced by energy (the throttle).
- Coins have **finite useful sinks**; add new planets/cores/cosmetics over time
  to keep the sink alive.
- Energy is the real rate-limiter, so the fastest way to earn is *not* botting
  thousands of taps — it's watching ads (which the ad pool funds) and upgrading.

## 3. Energy as the master throttle

- Every dig costs energy; energy regenerates over time (server time).
- Rewarded ad refills energy + grants a timed 2× dig boost.
- This does three jobs: caps faucet output, creates an ad surface, and makes the
  boost feel valuable without selling power directly.

### Boost stacking

- Boosts stack up to a cap (prototype: 5 min). Server-clamped.
- Never sell a permanent multiplier that trivializes the loop.

## 4. Funding the reward pool (ads → coins)

The user's model: **in-game ads fund the coins players earn.** Make that explicit
and solvent.

```
Gross ad revenue
   ├─ platform/store cut
   ├─ ad-network fees
   ├─ game operating costs (servers, support, audits)
   └─ net ad revenue
        ├─ reward pool (backs Planet Coin faucet + ad grants)
        └─ margin / re-investment
```

Rules that keep it honest and solvent:

1. **Budgeted emission.** Each day compute a max coin emission from the ad budget
   (`daily_coin_budget = net_ad_revenue_share / coin_cost_basis`). The server
   refuses clear-rewards beyond the budget (queues them or lowers bonus), starting
   the next period.
2. **Coins are not redeemable for cash.** They buy in-game content. This keeps the
   economy a *closed loop* and avoids securities/cash-out obligations.
3. **Ads pay for the faucet, not the other way around.** Players don't need to
   watch ads to earn base coins; ads accelerate (energy) and help fund the pool.
4. **Transparency panel.** Show players a clear "reward pool ≈ X coins/day, funded
   by ads" so the model is legible, not extractive.
5. **No debt.** Never promise a fixed coin-per-ad rate that revenue can't cover;
   grants are capped and dynamic.

> If you ever let players **buy** coins with money and **cash out**, you cross
> into money-transmission / securities / gambling territory. Keep coins
> non-redeemable unless you get explicit legal clearance (see `LEGAL-RISKS.md`).

## 5. Prototype numbers (current)

From `src/data.ts`:

| Thing | Value |
| ----- | ----- |
| Energy | 150 base, +30 per Battery level, regen 1 per 1.8s |
| Dig cost | 3 energy per swing |
| Ad reward | full refill + 2 min 2× boost (stack cap 5 min) |
| Verdant | free, 89 tiles, 12% ore, 1–3 / 9 ore dust |
| Crimson | 2 coins, 97 tiles, 15% ore, 2–4 / 14 ore dust, +2 first-clear |
| Crystal | 6 coins, 105 tiles, 18% ore, 3–5 / 22 ore dust, +4 first-clear |
| Hardness | +18% per expedition |
| Pickaxe | dmg `1 + (lv-1)*1.4`, max 12 |
| Auto-drill | interval `2400 / (1 + (lv-1)*0.25)` ms, min 380, max 10 |
| Battery | +30 max energy/level, max 8 |
| Cores | Iron +35% tap; Magma +60% auto speed; Void +30% dmg & +40% ore dust |

These are **starting points**, not final balance. Tune from one file; in
production they're server config.

### Progression sanity

- First Verdant clear ≈ a few minutes of active play, funded by energy.
- Crimson and Crystal cost coins, so they gate on clearing Verdant a few times.
- Cores are permanent, one-time, and cap at 3 equipped.
- Each planet has its own expedition curve, so players can always return to an
  easier planet to farm.

## 6. In-game NFTs

Two distinct ideas — keep them separate:

### (a) Gameplay NFTs (cosmetic/collectible)

- Skins, planet themes, core variants, badges.
- Buy with coins or IAP; mint on Base L2 (ERC-721) for ownership.
- **No pay-to-win**: cosmetics never change damage/energy.
- Royalties via ERC-2981 (secondary sales) fund the reward pool.

### (b) Functional NFTs (careful)

- If an NFT grants in-game utility (e.g., a "Charter Planet" that yields coins),
  it starts to look like an income asset → securities/gambling risk.
- Keep utility **bounded, non-transferable-value, and non-redeemable**, or get
  legal sign-off first.
- Prefer **soulbound / non-transferable** badges for achievements.

### NFT principles

- **Mint only what's owned** in the server ledger; chain is a mirror.
- **Never** let the client claim an NFT without a server-verified purchase.
- **Metadata** on IPFS/Arweave with a pinned gateway; content-addressed art.
- **Lazy minting** (mint on first transfer/claim) to save gas.
- **Chain = Base L2** (cheap, fast, EVM, mainstream wallet support). Details in
  [`BLOCKCHAIN.md`](./BLOCKCHAIN.md).

## 7. What players can buy (in-app)

| Item | Currency | Notes |
| ---- | -------- | ----- |
| Rig upgrades | Stardust | soft, earned |
| Planets | Planet Coins | hard, earned |
| Cores | Planet Coins | hard, permanent |
| Cosmetics / skins | Planet Coins or IAP | no gameplay effect |
| Collections (NFT) | Planet Coins or IAP | ERC-721 on Base, cosmetic |
| Ad-skip / boost | IAP or ad | convenience only |
| Battle-pass style season | IAP | optional, non-tradable |

Keep IAP and earned currency **clearly separated** so store policy and consumer
law are satisfied (see `LEGAL-RISKS.md`).

## 8. Inflation control

- **Coin faucet** is capped by energy (time) and the ad budget (revenue).
- **Coin sinks** (planets, cores, cosmetics) must grow with the faucet; add
  content on a cadence.
- **Dust** is freely inflationary but has escalating upgrade costs
  (`cost * growth^level`) to absorb it.
- **Monitor** faucet/sink ratio weekly; if coins accumulate with no sinks, add
  cosmetic sinks or reduce first-clear bonuses.
- **No infinite loops**: rewards are per expedition and per unique tile; the
  server enforces one clear per expedition.

## 9. Fairness commitments

- No loot boxes with real-money keys (gambling risk).
- No "pay to win" stat sales; purchases are content/cosmetics/convenience.
- Transparent odds if any randomized cosmetic drops exist.
- Ads are optional; base progression is fully playable without them.
- No dark patterns: clear prices, easy cancel, no forced ads mid-action.

## 10. Token launch stance (read carefully)

- **Default: no public token sale.** Launch an in-game reward + optional ERC-20
  wrapper for ecosystem/ownership, not an ICO.
- If a tradable token is ever launched:
  - Legal opinion on securities/money-transmission in target jurisdictions.
  - No marketing that implies profit, yield, or price appreciation.
  - Liquidity/treasury policy in writing; market-making disclosure.
  - On-chain supply capped; mint role behind multisig + timelock.
  - Independent audit; public token contract; renounced or timelocked admin.
- The safest reading of the user's "very secure coin" goal is: **a secure,
  audited ERC-20 on Base used for in-game ownership, with no promise of financial
  return** — not a speculative custom chain.

Read next: [`BLOCKCHAIN.md`](./BLOCKCHAIN.md) for the chain and contract plan.
