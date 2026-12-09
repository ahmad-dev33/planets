# Tokenomics — Scarcity, Spenders, and Earners

Status: **design proposal**. Supersedes the currency notes in `ECONOMY.md` where they
conflict; `ECONOMY.md` still describes the current prototype numbers.

## 0. The honest constraint

You asked for a coin with a "good price" that does not get liquidated or over-issued.
Two things are true:

1. **No design can promise a market price.** Any token that promises returns is a
   securities/consumer-protection problem and a legal liability. Price is set by markets.
2. **We *can* engineer scarcity and recurring demand** so the supply does not hyperinflate
   and the coin does not become worthless through printing. That is the achievable goal,
   and it is the one this document designs.

So the strategy is: **controlled faucets, strong sinks, and a clear separation between
"money buys status/expression" and "playing earns scarce value."** That keeps both the
spender and the earner engaged without turning the game into a pump.

## 1. Three currencies, three jobs

| Currency | Symbol | How you get it | What it does | Real money? |
| --- | --- | --- | --- | --- |
| **Stardust** | ✦ | Digging | Soft progression: upgrades, repairs, fuel | No (never sellable) |
| **Planet Coins** | PC | Skilled/sustained play | Scarce unlocks: planets, cores, contest entry, minting fees | **Not purchasable** |
| **Solar Crystals** | ◆ | Real-money IAP | Cosmetics, battle pass, convenience, gifting | Yes (non-redeemable) |

Why this split matters:

- **Spenders buy expression and convenience, never raw power or the scarce coin.** So they
  never "pay to win" the thing earners are proud of.
- **Earners earn the scarce coin through play.** Because PC cannot be bought directly, its
  supply is bounded by skill and time, which is what gives it meaning.
- **Neither group gets bored**: spenders get status, cosmetics, and social tools; earners get
  progression, prestige, and a real stake.

## 2. Stardust — the soft loop

- **Faucet**: every dug tile. Bounded by energy (which regenerates slowly) and by session
  time, not by money.
- **Sinks**: exponential upgrade costs, travel fuel, repairs after unstable planets,
  crafting. Sinks scale faster than faucets, so a maxed player still has reasons to dig.
- **Diminishing returns**: ore value per tile decreases slightly as a single expedition
  drags on, discouraging infinite farming of one easy planet.
- **Role**: keeps the moment-to-moment loop rewarding and keeps free players competitive.

## 3. Planet Coins (PC) — the scarce, earned coin

This is the coin that must never be over-issued. Rules:

- **Earn sources** (all capped):
  - 1 PC per planet clear, with a **daily cap** (e.g. 10) and a **seasonal cap**.
  - First-clear bonuses on new/unstable planets (one-time).
  - Co-op boss contribution rewards (proportional, with a floor).
  - Contest placement rewards (skill-based).
- **Hard rule: PC is not sold for money and is not directly tradeable for cash.** This is
  what keeps it scarce and keeps app stores + regulators calm.
- **Sinks** (demand that grows with the player base):
  - Unlocking higher-tier planets.
  - Crafting / upgrading cores and cosmetic NFTs.
  - Entry fees for contested nodes and high-stakes expeditions.
  - Marketplace fees, which are **burned** (see §6).
  - Season "prestige" items that only PC can buy.
- **Emission schedule**: PC earn caps step down over a season, so early players do not
  permanently out-print late joiners. A season is a fresh emission curve.
- **Anti-inflation invariant**: designed faucet < designed sink across a season. If players
  collectively earn 100 PC/day, the content must consume ≥100 PC/day for engaged players.

## 4. Solar Crystals (◆) — the real-money loop

- Bought via IAP. **Non-redeemable** (cannot be converted back to money or to PC).
- Spent on: cosmetic skins, drill trails, planet skins, nameplates, emotes, battle pass,
  extra loadout slots, gifting to friends.
- **Never sells power.** No stat boosts, no PC, no loot-box-only power. This protects the
  earner's stake and avoids pay-to-win churn.
- **Battle pass**: free track (keeps everyone progressing) + premium track (cosmetics +
  convenience). The free track must feel worth playing or the earner leaves.
- **Gifting** converts spenders into social glue: a whale can gift a friend a skin, which
  improves retention for both.

## 5. Keeping both audiences hooked

**Spender hook (why put money in):**
- Status and self-expression: rare skins, animated trails, crew banners.
- Social capital: gifting, crew passes, nameplates that show off.
- Convenience that respects fairness: loadout slots, cosmetic storage, no cooldown on
  *cosmetic* previews.
- Seasonal battle pass with visible prestige.

**Earner hook (why grind):**
- Scarce PC that money cannot buy.
- Skill ladders, contest points, seasonal titles.
- Earned cosmetic blueprints (own it because you did the thing, not because you paid).
- Co-op boss loot and crew reputation.
- **Transparent tournament prizes** (see §7) funded by a published share of revenue, with
  legal review — never a promise of profit from holding a coin.

## 6. If we add an on-chain token (optional, later)

Only after legal review. Recommended shape:

- **Utility token on Base L2**, not a fundraising vehicle. No public sale promises, no
  marketing of returns.
- **Hard supply cap** and **burns** on marketplace fees, crafting, and planet minting. Burns
  tie token demand to actual game activity.
- **Locked treasury** with vesting and public on-chain reporting.
- **Cosmetics as NFTs** (ERC-721) with creator royalties; the marketplace fee is partly
  burned, partly to the treasury.
- **No cash-out for players** by default. Real-money value transfer triggers money
  transmission, KYC/AML, securities, and gambling rules that vary by country.
- **App-store reality**: Google Play and Apple both require declaring tokenized assets and
  restrict NFT/crypto features and external payment links. Plan for a crypto-free store
  build with the same content.

If legal says "no token," the game still works: PC and cosmetics stay off-chain, and the
economy rules above still deliver scarcity and both audience hooks.

## 7. Prize pools (the ethical "earn" path)

- Fund a seasonal prize pool from a **published percentage of premium revenue**, not from
  selling a coin.
- Prizes are **skill/tournament based**, with clear rules, age gating, and regional
  eligibility.
- If prizes are cash or cash-equivalent, get legal + tax + KYC/AML review before launch.
- Otherwise pay prizes in PC, cosmetics, or store credit — still exciting, far safer.

## 8. Guardrails (non-negotiable)

- No marketing that implies investment returns or guaranteed value.
- Loot boxes: disclose odds; avoid pay-to-win; respect regional rules and age ratings.
- Age gating and parental controls for purchases.
- Server-authoritative economy; the client never mints value.
- Idempotent commands, rate limits, ledger for every currency movement (already built).
- Publish emission caps and sink rules so players trust the scarcity.
- Independent economy monitoring: track faucet/sink ratio per season and tune before it
  drifts.

## 9. TL;DR

- **Spenders** buy cosmetics, status, and convenience with a non-redeemable premium
  currency.
- **Earners** earn a scarce coin that money cannot buy, through skill and time.
- **Scarcity** comes from capped emission, real sinks, and burns — not from hype.
- **No promised price, no cash-out without legal clearance.** That is what keeps the game
  alive, listable on app stores, and out of court.
