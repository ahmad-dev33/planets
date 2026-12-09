# Security

The user's core requirement is a **very secure system**. This document is the
security model for the production build. It is deliberately concrete: threats,
controls, and the audit plan.

> The prototype is **not** a security boundary. It stores editable numbers in
> `localStorage` and trusts the client. That is acceptable only because no real
> value exists yet. Everything that could become money moves server-side.

---

## 1. Threat model

| # | Threat | Impact | Primary control |
| - | ------ | ------ | --------------- |
| T1 | Client edits save / balances | Free coins, NFTs | Server authority; client numbers ignored |
| T2 | Replayed or duplicated requests | Double rewards | Idempotency keys + unique constraints |
| T3 | Forged ad completion | Free energy/boost, ad-pool drain | Ad-network SSV (signed server callback) |
| T4 | Scripted/bot digging | Economy inflation, leaderboard abuse | Rate limits, anomaly detection, proof-of-work-ish pacing |
| T5 | Duplicate claim of planet clear | Extra coins | Server recomputes completion; clear is one-shot per expedition |
| T6 | Payment fraud / chargeback | IAP loss | Store receipt validation; revoke on refund |
| T7 | Wallet key theft | Token/NFT theft | KMS-backed custodial wallets, no keys on client |
| T8 | Smart-contract bug | Fund loss | OpenZeppelin, tests, audits, caps, pause, timelock |
| T9 | Admin/key compromise | Supply minted arbitrarily | Multisig + timelock, role separation, HSM |
| T10 | Account takeover | Asset theft | Device binding, optional 2FA, session rotation |
| T11 | API abuse / DoS | Outage | WAF, rate limits, quotas, autoscale |
| T12 | Insider economy manipulation | Unfair supply | Ledger audit, 4-eyes config changes, alerts |

## 2. Server-authoritative commands

The single most important control. The client may **predict** but never
**decide**.

Every endpoint that mutates state:

1. Requires an authenticated session.
2. Takes an `Idempotency-Key` header (UUIDv4) **and** a monotonic `nonce`.
3. Runs in a DB transaction with `SELECT ... FOR UPDATE` on the account row.
4. Re-validates the action against server state (not client claims).
5. Records a ledger entry and an audit row.
6. Stores the response under the idempotency key; retries return the same body.

### Validation checklist per command

**dig**
- Expedition belongs to the caller and is `active`.
- `(x,y)` is inside the planet radius for the server's seed.
- Tile is not already dug.
- Tile is a valid frontier tile **according to the server's dug set**.
- Account has ≥ `ENERGY_PER_DIG` energy (server-computed regen).
- Rate: at most N digs/second sustained (see §7).

**clear / claim**
- Server recomputes completion from its own dug set — never trusts the client.
- Expedition status transitions `active → cleared` exactly once.
- Reward amount is read from server config, not the request.
- Ledger row `reason='clear'`, `ref=expeditionId` is unique.

**ad claim**
- A verified SSV record exists for this account/ad-unit and is unused.
- Ad network signature verified (see §4).
- Grant applied once; replay rejected by `ssvId` unique constraint.

**purchase (IAP / token / NFT)**
- Store receipt verified with Apple/Google or chain tx confirmed.
- Idempotent on receipt id / tx hash.
- Grant written to ledger; asset row created; refund path exists.

## 3. Authentication & sessions

- **Device-first accounts**: on first launch the server mints an account id and a
  device-bound refresh token. No email required to play.
- Optional upgrade to email/social/OAuth; existing progress is migrated, not
  duplicated.
- **Session tokens**: short-lived (≤15 min) signed JWT for API calls, rotated via
  refresh token. Refresh tokens are rotated on use and revocable.
- **Cookies** (web): `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` prefix.
- **CSRF**: double-submit token on cookie-auth mutations.
- **2FA** available before wallet withdrawals or high-value trades.
- **Account recovery** without enabling takeover: recovery codes + device history
  + support review for anomalous cases.

## 4. Rewarded ads — server-side verification (SSV)

Rewarded ads are an **economy faucet**, so they must be verified, not trusted.

- Use the ad network's **SSV callback** (e.g., AdMob SSV, AppLovin, Unity Ads).
  The network calls *our* server when a reward is earned.
- Verify the callback:
  - Fetch the network's **public keys** and refresh them on rotation.
  - Verify the **ECDSA signature** over the callback query string.
  - Check **timestamp freshness** (reject stale/replayed).
  - Check **transaction id uniqueness** (persist it; reject duplicates).
  - Match the **user id / custom data** to our account.
- Only then enqueue a reward grant job (idempotent on SSV transaction id).
- **Rate-limit** grants per account/day and cap total daily ad rewards.
- **Never** grant on the client's word ("I finished the ad").
- For web, use the network's webhook/SSV equivalent; a client-side ad SDK callback
  is not proof.

```
Ad network ──signed GET──▶ /v1/webhooks/ad-ssv
                             │ verify sig + freshness + unique txid
                             ▼
                        grant_energy_and_boost (idempotent)
```

Fallback: if you cannot get SSV (some web networks), grant only **non-tradable
soft currency / temporary boosts**, never tokens, and cap hard.

## 5. Keys, wallets, and crypto custody

- **Embedded wallets by default** (Privy / Alchemy / similar): players get a
  wallet without a seed phrase; keys are split/managed with the provider and
  **KMS/HSM** on our side. This is the mainstream, low-friction option.
- **No private keys in the client.** Ever.
- **Treasury keys** in a KMS/HSM-backed signer with:
  - **Multisig** (e.g., 3-of-5 Safe) for treasury and upgrades.
  - **Timelock** (≥48h) on contract upgrades and parameter changes.
  - **Role separation**: deployer ≠ minter ≠ pauser ≠ treasury.
- **Mint authority** is a contract role, not a raw key; minting is recorded and
  capped by policy.
- **Withdrawal limits** and velocity checks; large withdrawals require manual
  review.
- **Address allow-listing** for treasury outflows.

## 6. Smart contracts

- Use **OpenZeppelin** audited bases:
  - `ERC20` (with `ERC20Burnable`, `ERC20Permit` if needed) + `AccessControl`.
  - `ERC721` (with `ERC721URIStorage`, `ERC2981` royalties) + `Pausable`.
- **No custom crypto.** No hand-rolled signatures, no novel token math.
- **Invariants to test**:
  - Total supply ≤ cap.
  - Mint/burn only by authorized roles.
  - Pausable halts transfers and mints.
  - Upgrades (if any) go through a `UUPS`/`Transparent` proxy with timelock.
- **Test coverage**: unit + fuzz (Foundry/Hardhat) + fork tests on Base.
- **External audit** before mainnet; publish the report. Re-audit on material
  changes.
- **Bug bounty** at launch.

## 7. Anti-abuse & economy integrity

- **Rate limits** per account and per IP (token bucket in Redis):
  - digs: sustained cap tied to energy regen (you can't dig faster than energy
    allows anyway).
  - ad grants: daily cap.
  - purchases: velocity checks.
- **Anomaly detection**:
  - Impossibly fast clears vs. tile count × minimum actions.
  - Many accounts from one device/IP farming ads.
  - Dust/coin faucet vs. sink drift alerts.
- **Proof-of-pacing**: server enforces a minimum wall-clock per tile based on
  energy, so "instant clear" is structurally impossible.
- **Device fingerprinting** (privacy-respecting) to limit multi-account ad abuse.
- **Shadow limits** for suspected bots (silent caps) rather than immediate bans.
- **Ledger reconciliation** nightly; page on drift.
- **Economy dashboards**: faucet/sink per hour, ad grant rate, coin issuance vs.
  burn, NFT mints.

## 8. Application security

- **Input validation** at the edge (schema validation, e.g. Zod/Pydantic) and
  again in handlers. Reject unknown fields.
- **SQL**: parameterized queries / ORM only; no string-built SQL.
- **Output encoding** in any web surface; CSP with `script-src 'self'` (no
  inline), `frame-ancestors 'none'`, HSTS.
- **Secrets** in a managed store; rotate; never in client bundle or repo.
- **Dependencies**: lockfiles, automated audits (`npm audit`, Dependabot/Snyk),
  pinned versions, minimal dependency count.
- **Webhooks**: verify signatures, replay protection, timeout + retry with
  idempotency.
- **Admin surfaces**: separate host, SSO + 2FA, IP allow-list, full audit log.
- **Backups & DR**: PITR, restore drills, documented RTO/RPO.
- **Incident response**: runbook, on-call, ability to **pause contracts** and
  **freeze accounts** instantly.

## 9. Privacy & data protection

- Minimize PII: device id + optional email. No KYC for play-only.
- If tokens become tradable / cash-out exists, **KYC/AML** applies at the
  cash-out boundary (see `LEGAL-RISKS.md`).
- GDPR/CCPA: data export & deletion; lawful basis; retention limits; DPA with ad
  and wallet providers.
- **Children**: age gate; if under the store's minimum, disable ads/trading and
  restrict data (COPPA/GDPR-K).
- Encrypt PII at rest and in transit.

## 10. Audit & assurance plan

1. **Threat model review** (this doc) signed off before build.
2. **Static analysis**: ESLint security rules, CodeQL/SAST in CI.
3. **Dependency scanning**: every PR.
4. **Contract tests + fuzzing** in CI; coverage gate.
5. **Penetration test** on staging (API + client) before launch.
6. **Smart-contract audit** by an independent firm; remediate findings.
7. **Red-team the economy** (simulate farming, replay, SSV forgery).
8. **Launch checklist**: keys in HSM, multisig live, timelock live, pause tested,
   monitoring/alerting live, backups verified, IR runbook rehearsed.

## 11. Security invariants (never break these)

- The client is never trusted for balances, completion, ad grants, or ownership.
- Every balance change has a ledger row.
- Every reward is idempotent on a business id.
- No private key is ever in the client or the repo.
- Contracts can be paused; mints are role-gated and capped.
- Admin actions are audited and economy changes need two people.
- A exploited or buggy reward path can be **turned off** without an app update.

## 12. Prototype → production hardening checklist

| Prototype shortcut | Replace with |
| ------------------ | ------------ |
| `localStorage` save | Server account + PostgreSQL |
| Client reward math | Server command + ledger |
| Local ad countdown | Ad-network SSV |
| Static planet config | Signed, versioned server config |
| No auth | Device accounts + session tokens |
| No rate limit | Redis token buckets |
| "Planet Coins" number | Ledger entry (off-chain) → optional ERC-20 claim |
| No contracts | Audited OpenZeppelin ERC-20/ERC-721 on Base |
| No monitoring | Logs, traces, economy dashboards, alerts |

Read next: [`ECONOMY.md`](./ECONOMY.md) for how rewards are funded, and
[`BLOCKCHAIN.md`](./BLOCKCHAIN.md) for the chain/contract design.
