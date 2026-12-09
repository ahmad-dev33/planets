# Legal, Compliance & App-Store Risks

> This is an engineering-oriented summary, **not legal advice**. Engage a lawyer
> in each target jurisdiction before monetizing, selling tokens, or launching
> NFTs. Rules below reflect the general state of things and can change.

The goal is to ship a game that is **fun, fair, and boring from a regulator's
point of view**: no investment promises, no gambling, no custodial money
transmission unless explicitly licensed.

---

## 1. The three dangerous lines

| Line | What triggers it | How to stay safe |
| ---- | ---------------- | ---------------- |
| **Securities** | Selling a token with an expectation of profit from others' efforts | No token sale; no yield/profit promises; coins buy in-game content only |
| **Gambling** | Paying real money for a chance at valuable prizes | No paid loot boxes with real-value outcomes; transparent, deterministic purchases |
| **Money transmission** | Accepting money and letting users cash out to others | Coins non-redeemable; no P2P cash-out; if cash-out exists, get licenses/KYC |

Keeping **Planet Coins non-redeemable** for cash and **not selling them as an
investment** avoids all three. The moment you add cash-out or a public sale, the
whole analysis changes.

## 2. App-store policies

### Apple App Store

- **NFTs**: allowed for **ownership/collectibles**, but:
  - NFTs may **not** unlock features or functionality within the app (no
    pay-to-win via NFT).
  - You may **not** include buttons/links that steer users to external purchase
    mechanisms for digital content (anti-steering), with narrow exceptions
    (e.g., certain regions/reader apps).
  - Selling NFTs that grant in-app content must use **In-App Purchase**.
- **IAP**: digital goods consumed in-app must use Apple IAP (30%/15% cut,
  small-business program). No external payment links for digital goods.
- **Loot boxes**: must disclose odds; paid random items are restricted.
- **Ads**: follow ATT (App Tracking Transparency) for tracking; kids' apps have
  stricter ad rules.
- **Crypto**: apps may not mine on-device; wallet/exchange apps have extra rules;
  tokenized assets need clear disclosure.

### Google Play

- **Tokenized assets**: must **declare** in the Play Console that the app uses
  blockchain/tokenized assets. Misdeclaration can get the app removed.
- **NFTs**: allowed for ownership; **must not** be used to unlock in-app
  functionality that would otherwise be IAP (similar to Apple).
- **Payments**: digital goods use Google Play Billing (with regional exceptions).
- **Real-money gambling**: heavily restricted; simulated gambling must be clearly
  labeled and not targeted at minors.
- **Ads**: adhere to Families policy; no deceptive ads.
- **Crypto**: no on-device mining; exchanges/wallets have separate requirements.

### Practical checklist before submission

- [ ] Declare tokenized assets (Google) / NFT usage (Apple).
- [ ] Use store IAP/Billing for all digital purchases in the app.
- [ ] No external purchase links for digital content (region-aware).
- [ ] Disclose odds for any randomized paid item.
- [ ] Age gate; configure ad content ratings.
- [ ] Privacy policy + data safety form accurate.
- [ ] NFT terms: clarify ownership is of the token, license to art is limited.
- [ ] No financial/return claims anywhere in store listing or UI.

## 3. Securities & token launch

- **Default stance: no public token sale.** A reward currency used to buy
  in-game content is not a security; a sold token marketed with upside is.
- If you launch a tradable ERC-20:
  - Obtain a **legal opinion** per jurisdiction (US Howey test, EU MiCA, UK FCA,
    etc.).
  - **No** statements implying profit, yield, price appreciation, or buybacks
    from revenue.
  - Publish a clear **token utility** description (access/ownership), not an
    investment thesis.
  - Comply with **MiCA** (EU) if offering to EU users; **VASP** registration may
    apply to exchanges/custody.
  - Tax: token receipts/sales may be taxable events; consult an accountant.
- Prefer **soulbound/cosmetic NFTs** and **non-redeemable coins** to stay clear
  of securities and gambling.

## 4. Gambling & loot boxes

- Avoid **paid randomized rewards with real-world value**. If you have cosmetic
  loot boxes paid with real money:
  - Disclose **odds**.
  - Consider **pity/guarantee** mechanics.
  - Age-gate and exclude minors where required (Belgium/Netherlands are strict).
- **Simulated gambling** (e.g., a casino minigame) must be labeled and not
  targeted at children.
- The current design has **no randomized paid rewards** — keep it that way, or get
  legal review.

## 5. Consumer protection

- Clear pricing, currency shown before purchase, no dark patterns.
- **Refunds** per store rules and local law.
- **Virtual currency**: disclose that coins have no monetary value and are
  non-refundable except where required by law.
- **Minors**: parental consent where required; spending limits; no manipulative
  ads.
- **Accessibility**: consider WCAG-aligned contrast/focus (also helps reviews).

## 6. Advertising compliance

- **Rewarded ads are opt-in**; never force an ad mid-action.
- Disclose that ads fund rewards; don't imply an ad is required to play.
- **COPPA/GDPR-K**: if the app may be used by children, disable personalized ads
  and tracking, and follow Families policies.
- **ATT (iOS)**: request tracking permission before IDFA-based tracking; provide a
  non-tracked experience.
- Ad content ratings must match the app's age rating.
- Don't incentivize clicks on non-rewarded ads (click fraud).

## 7. Privacy & data

- **GDPR/CCPA**: lawful basis, data export, deletion, retention limits, DPA with
  vendors (ads, wallets, analytics).
- Minimize PII (device id + optional email). No KYC for play-only.
- **KYC/AML** applies at the **cash-out / exchange** boundary if you ever allow
  it — not for in-game play.
- **Children's data**: age gate; restrict collection and ads for minors.
- Encrypt PII; document data flows in the privacy policy and store data-safety
  forms.

## 8. NFTs: ownership & IP

- Clearly state **what the buyer owns** (the token) vs. **what they license** (the
  art, limited, non-commercial unless stated).
- **Royalties**: disclose ERC-2981 rates; honor them where marketplaces support
  them (not guaranteed).
- **Metadata permanence**: pin to IPFS/Arweave; don't rely on mutable servers.
- **Secondary markets**: you generally cannot control them; disclaim.
- **Sanctions/geoblocking**: block sanctioned jurisdictions for token features if
  required.
- **Consumer expectations**: an NFT that grants in-game utility can look like an
  investment; keep utility bounded and non-redeemable.

## 9. Tax

- Selling NFTs/tokens, receiving crypto, and paying rewards can be taxable.
- Keep **ledger-grade records** (you already have a ledger in the design).
- Consult a tax advisor before launch; rules vary widely.

## 10. Jurisdiction quick notes (non-exhaustive)

| Region | Watch-outs |
| ------ | ---------- |
| US | Howey test (securities), state money-transmission, FinCEN if cash-out, FTC ad rules, COPPA |
| EU | MiCA (crypto), GDPR, consumer rights, DSA, national gambling laws |
| UK | FCA promotions rules, gambling commission, ASA ad rules |
| Belgium/NL | Strict loot-box/gambling stance |
| Australia | Consumer law, gambling classification |
| Japan | Payment Services Act, crypto exchange licensing if cash-out |
| MENA | Varies widely; some ban crypto — geofence if needed |

## 11. Recommended compliance posture

1. **Off-chain gameplay, non-redeemable coins.** No cash-out.
2. **No paid loot boxes**, or disclose odds + age-gate.
3. **Store IAP** for digital goods; **no external purchase steering**.
4. **Cosmetic NFTs only**, clearly optional, with ownership/license terms.
5. **No token sale / no yield / no profit language.**
6. **Age gate + privacy policy + data-safety forms** before launch.
7. **Legal review** in target markets before monetization and before any token.
8. **Declare tokenized assets** to Google Play; follow Apple NFT rules.

## 12. Pre-launch legal checklist

- [ ] Terms of Service and Privacy Policy published.
- [ ] Store listings accurate (no financial claims).
- [ ] IAP/Billing only for digital goods.
- [ ] Tokenized-asset declaration (Google) / NFT disclosure (Apple).
- [ ] Age gate + ad content rating + ATT/consent.
- [ ] Loot-box odds disclosed (if any) or removed.
- [ ] NFT ownership/license terms.
- [ ] Geo/sanctions screening for token features.
- [ ] Refund/cancellation policy.
- [ ] Tax/accounting treatment reviewed.
- [ ] External legal opinion if any token is sold.

This document is a starting point; have counsel confirm before you ship.
