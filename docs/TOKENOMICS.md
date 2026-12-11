# Tokenomics — Scarcity, Spenders, Earners, P2P, Cash-Out

Status: **design proposal**. Supersedes the currency notes in `ECONOMY.md` where they
conflict. This version reflects the "latest" direction: earners can earn, players can send
value to each other, and cash-out is possible **through compliant rails** (not a promise of
profit, and not unlicensed money transmission).

## 0. The honest constraints

1. **No promised price / no guaranteed returns.** Marketing or mechanics that imply
   investment returns create securities/consumer-protection risk. The game must be sold as
   entertainment with optional earnings, not an investment.
2. **Cash-out and P2P transfers are regulated.** Sending value between users and converting
   it out touches money-transmission / payments / AML / KYC / tax rules that vary by
   country. This is buildable, but only behind compliant rails.
3. **Scarcity must be real.** If coins are printed faster than they are sunk/burned, the
   coin dies. The design below caps faucets and makes sinks grow with activity.

The goal: a fun game where spenders pay for enjoyment/status, earners can earn real value
for skill and time, and the system stays solvent and legal.

## 1. Three-layer economy

| Layer | Symbol | Source | Use | Transfer/cash-out |
| --- | --- | --- | --- | --- |
| **Stardust** | ✦ | Digging (energy-bounded) | Upgrades, fuel, repairs, crafting | No |
| **Planet Coins** | PC | Skill/time play, capped | Planets, cores, contest entry, fees, P2P tips, marketplace | Internal P2P yes (gated); cash-out yes (gated) |
| **Cosmic Gems** | ◆ | IAP (real money) / rewards | Cosmetics, battle pass, gifts, convenience | No cash-out; giftable only as cosmetics/items |

- **Stardust** is the soft fun loop. Everyone gets it.
- **PC** is the scarce earnable currency. It is the "play to earn" unit.
- **Gems** are the spender currency. Non-redeemable. Spenders fund the prize/sink pool.

## 2. Scarcity model (anti-liquidation)

- **Hard emission caps**: per-account daily PC cap, per-season cap, diminishing per-expedition
  yield. New planets/events give one-time bonuses, not infinite farms.
- **Skill-weighted earn**: PC comes from clears, contested wins, crew contribution, and
  seasonal objectives — not from idle presence.
- **Sinks that scale with supply**:
  - planet unlocks and travel fuel (PC/Stardust mix)
  - core crafting / rerolls
  - contested-node entry fees (partially burned)
  - marketplace fee (burn + treasury)
  - repair/insurance on unstable planets
  - seasonal prestige sinks
- **Burns**: a fixed % of PC spent on fees/crafting is destroyed (removed from circulating
  supply), not recycled. Burn rate is published.
- **Treasury**: a visible treasury receives the non-burn fee share; used for tournaments,
  liquidity, and ops. No hidden minting.
- **Invariant to monitor**: `net_emission = faucets - sinks - burns`. Target net_emission <= 0
  over a season for mature economies; early seasons may be slightly positive but capped.

## 3. P2P transfers ("send to each other")

Players can transfer PC/gifts to each other, but only as **platform-mediated ledger
transfers** (never raw wallet-to-wallet inside the app until compliance allows).

Rules:
- both accounts verified (tiered KYC), of-age, in eligible regions;
- transfer limits (per tx / daily / monthly), velocity checks, fraud scoring;
- cooldown for new accounts/devices;
- memo/purpose optional; no anonymous escrow for off-platform deals;
- reversible only by support under fraud policy (logged, auditable);
- fees: small transfer fee, partly burned (sink) partly ops.

Gifting cosmetics/items is lower risk than sending PC and can be enabled earlier.

## 4. Cash-out ("pay the other play to earn")

Cash-out is a **withdrawal request** against the player's available PC balance, not a market
promise.

Flow:
1. Player earns PC in-game (server-authoritative ledger).
2. Player completes KYC/age/region checks (tiered: small limits = light KYC, larger = full).
3. Player requests withdrawal. Server locks the PC amount (no double spend).
4. Compliance checks run (AML/fraud/sanctions/velocity/source-of-funds rules as required).
5. A licensed payout provider sends funds (local fiat rail / approved payout partner; where
   legal, stablecoin). The locked PC is burned/settled on confirmation.
6. Receipt + tax documents as required by jurisdiction.

Guardrails:
- minimum withdrawal, max per day/month, cooling-off period;
- withdrawal fee (sink) disclosed up front;
- chargeback/fraud reserve for fiat-funded balances;
- no cash-out from promotional/bonus funds until play-through conditions met;
- region blocklist/allowlist; feature flag per country;
- full audit trail (the ledger already built is the base).

**Important:** app-store builds may need to disable direct cash-out / on-chain transfer and
use web/region-specific distribution where store rules require. The same account/ledger
backs all clients.

## 5. How spenders and earners both stay engaged

**Spenders enjoy and pay:**
- buy Gems for cosmetics, trails, planet skins, emotes, crew banners;
- buy battle pass / season pass;
- gift items to friends (social status);
- optional convenience (loadout slots, cosmetics) — never power that breaks fairness.

**Earners play to earn:**
- earn PC from skillful clears, crew bosses, contests, seasonal ladders;
- sell rare cosmetic drops/blueprints on the marketplace for PC;
- receive P2P tips/gifts;
- withdraw PC through compliant rails (where eligible).

**Why this doesn't collapse:**
- spenders' Gem purchases fund the treasury/tournament pool and buy non-power goods;
- earners' PC supply is capped and sinks/burns remove it;
- cash-out is limited by real revenue/treasury policy and compliance, not by printing.

## 6. Marketplace

- Player-to-player marketplace for cosmetics/blueprints/limited items.
- Priced in PC (and optionally Gems for non-cashoutable items).
- Settlement: atomic server-side trade; fee charged; fee split = burn + treasury.
- No off-platform black-market escrow inside the app; report/sanction abusive accounts.

## 7. On-chain layer (optional, staged)

When/where legal and store policy allows:
- PC ledger mirrored/settled on a low-fee L2 (Base) as a utility token with hard cap.
- Cosmetic items as NFTs (mint/burn on craft/trade).
- P2P transfers as on-chain transfers for KYC'd users in eligible regions.
- Cash-out as stablecoin/fiat off-ramp via licensed partner.

But the **authoritative source of value is the server ledger** until on-chain settlement
happens; on-chain is a settlement/ownership layer, not the game loop.

## 8. Compliance checklist (must ship with cash-out/P2P)

- [ ] Legal opinion per launch region (money transmission / VASP / e-money / gambling).
- [ ] KYC/AML provider integration; sanctions/PEP screening.
- [ ] Terms of service, withdrawal policy, fee disclosure, risk disclosure.
- [ ] Age gating (18+ for cash-out; younger allowed only non-cashout modes where permitted).
- [ ] Tax reporting/export (jurisdiction-specific).
- [ ] Fraud/chargeback controls and reserves.
- [ ] Responsible-spending limits and self-exclusion.
- [ ] App-store compliance review (Apple/Google tokenized digital asset rules).
- [ ] No "guaranteed earnings" / no ROI language in UI or marketing.
- [ ] Publish emission/burn/treasury stats.

## 9. What we can build now (safe path)

1. Server-authoritative PC ledger (already started) + caps + sinks + burns.
2. Cosmetics/Gems IAP plumbing (non-redeemable).
3. P2P gift of cosmetics (low risk).
4. Marketplace skeleton with burn fees.
5. KYC/withdrawal **interfaces** behind feature flags, disabled until legal + provider ready.
6. Region/age gating and audit logs.

This delivers the fun + "earn" feel immediately, and makes cash-out a controlled switch, not
a rewrite.
