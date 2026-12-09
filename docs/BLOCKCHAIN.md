# Blockchain Strategy

You asked for a **very secure coin/blockchain you fully control**. This document
recommends the safest, most standard path and explains the trade-offs — including
why building a *custom L1* is usually the wrong choice for a game.

> Short version: **launch on Base (Ethereum L2)** with audited
> OpenZeppelin ERC-20 + ERC-721 contracts, **embedded (custodial) wallets** for
> players, and **multisig + timelock** control. Keep gameplay coins off-chain
> until a player chooses to own an asset on-chain. This gives you full control of
> *your* contracts and treasury without the enormous cost and risk of running a
> new chain.

---

## 1. Options compared

| Option | Security | Cost | Control | Time to ship | Verdict |
| ------ | -------- | ---- | ------- | ------------ | ------- |
| **Base L2 (Ethereum)** | Very high (inherits Ethereum security, battle-tested EVM) | Very low gas | Full control of your contracts/treasury; network is shared | Weeks | ✅ **Recommended** |
| Other L2 (Arbitrum, Optimism) | Very high | Very low | Same as Base | Weeks | ✅ Fine; pick one |
| Sidechain (Polygon PoS) | High | Low | Same | Weeks | ⚠️ Acceptable; slightly different trust model |
| **Custom L1 (Cosmos/Substrate/EVM L1)** | Depends entirely on *your* validator set — usually worse | Very high (validators, infra, monitoring, security) | Total | Months–years | ❌ Not for a game |
| Appchain (Rollup-as-a-service) | High if you use a reputable RaaS | Medium–high | High | Months | ⚠️ Only if you truly need a dedicated chain |

### Why not a custom L1?

- You become responsible for **validator security, consensus bugs, chain halts,
  bridge security, and 24/7 ops**. One compromise can mint or drain everything.
- Liquidity and wallet/tooling support are far worse than on Ethereum L2s.
- "Fully control" a chain usually means "fully liable for a chain." For a game,
  that's a huge risk with little benefit.
- A dedicated **appchain** only makes sense at large scale with a real need
  (custom gas economics, high throughput, sovereign governance) — and even then,
  use a reputable rollup provider, not a hand-built L1.

### Why Base

- **Ethereum security** via optimistic rollup; EVM-equivalent (standard tooling).
- **Cheap gas** → viable to mint cosmetic NFTs and batch rewards.
- **Mainstream wallet + on-ramp support** (Coinbase ecosystem, Privy, Alchemy,
  WalletConnect).
- **Mature infra**: RPC providers, indexers, block explorers, faucets, testnets.
- You still **fully control your contracts, treasury, and upgrade keys.**

## 2. What lives on-chain vs off-chain

| Data | Where | Why |
| ---- | ----- | --- |
| Gameplay balances (dust, coins) | **Off-chain** ledger | Fast, free, private, no wallet needed |
| Gameplay state (tiles, expeditions) | **Off-chain** | High-frequency, not an asset |
| Cosmetic/collectible NFTs | **On-chain** ERC-721 (Base) | Real ownership, tradable |
| Optional wrapped coin (ERC-20) | **On-chain** (Base) | Ownership/ecosystem, capped supply |
| Purchases / receipts | Off-chain + on-chain asset mint | Verify then mint |
| Royalties | On-chain (ERC-2981) | Secondary-sale payouts |

Principle: **chain is a settlement layer for ownership, not the game database.**
Making every tile a transaction would be slow, expensive, and impossible to
balance.

## 3. Contracts (Base)

Use **OpenZeppelin** audited bases. Do not hand-roll crypto.

### 3.1 `PlanetCoin` (ERC-20, optional)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

contract PlanetCoin is ERC20, ERC20Burnable, ERC20Permit, AccessControl, Pausable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    uint256 public immutable cap;

    constructor(uint256 cap_) ERC20("Planet Coin", "PLNT") ERC20Permit("Planet Coin") {
        cap = cap_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(MINTER_ROLE, msg.sender);
        _grantRole(PAUSER_ROLE, msg.sender);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) whenNotPaused {
        require(totalSupply() + amount <= cap, "cap");
        _mint(to, amount);
    }

    function pause() external onlyRole(PAUSER_ROLE) { _pause(); }
    function unpause() external onlyRole(PAUSER_ROLE) { _unpause(); }

    function _update(address from, address to, uint256 value)
        internal override whenNotPaused
    {
        super._update(from, to, value);
    }
}
```

Notes:
- **Hard cap** + role-gated mint + pausable. Treasury/mint role is a multisig.
- Transfers pause in emergencies; admin is a **Safe multisig behind a timelock**.
- Do **not** add transfer taxes, rebasing, or custom math — they hurt security and
  composability.

### 3.2 `PlanetCollectible` (ERC-721)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

contract PlanetCollectible is ERC721, ERC721URIStorage, ERC2981, AccessControl, Pausable {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    uint256 private _next;

    constructor(address royaltyReceiver, uint96 feeBps)
        ERC721("Dig the Planet Collectible", "DTPC")
    {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(MINTER_ROLE, msg.sender);
        _setDefaultRoyalty(royaltyReceiver, feeBps); // e.g. 500 = 5%
    }

    function mint(address to, string calldata uri) external onlyRole(MINTER_ROLE) whenNotPaused {
        uint256 id = ++_next;
        _safeMint(to, id);
        _setTokenURI(id, uri);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }

    function _update(address to, uint256 tokenId, address auth)
        internal override whenNotPaused returns (address)
    {
        return super._update(to, tokenId, auth);
    }

    function tokenURI(uint256 tokenId)
        public view override(ERC721, ERC721URIStorage) returns (string memory)
    {
        return super.tokenURI(tokenId);
    }

    function supportsInterface(bytes4 id)
        public view override(ERC721, ERC721URIStorage, ERC2981, AccessControl) returns (bool)
    {
        return super.supportsInterface(id);
    }
}
```

Notes:
- **Server-side minting** only (MINTER_ROLE held by a KMS signer / backend). The
  client never mints.
- Metadata pinned to IPFS/Arweave.
- Lazy mint on claim to reduce gas if you expect many unminted cosmetics.
- Royalties via ERC-2981 fund the reward pool.

### 3.3 Optional: soulbound achievement badges

Use a non-transferable ERC-721 (override `_update` to forbid transfers except
mint/burn) for "cleared Crystal" style badges. Non-transferable avoids the
"income asset" optics.

## 4. Wallets

| Approach | Friction | Security | Use |
| -------- | -------- | -------- | --- |
| **Embedded wallet** (Privy / Alchemy / Dynamic) | Very low — no seed phrase, social/email login | Provider + KMS | ✅ Default for all players |
| WalletConnect to external wallet | Medium | User-managed | Power users / traders |
| Raw private key in browser | — | **Unacceptable** | Never |

- **Custodial-by-default**: the player plays immediately; a wallet exists behind
  the scenes. They can export/connect later.
- **Keys** held with the provider and/or KMS/HSM; never in the client.
- **Optional self-custody**: let advanced users export to their own wallet.

## 5. Control, upgrades, and governance

- **Treasury**: a **Safe multisig** (e.g., 3-of-5) on Base.
- **Contract admin**: multisig → **TimelockController** (≥48h) → contracts. No EOA
  controls the contracts.
- **Roles** separated: `DEFAULT_ADMIN`, `MINTER`, `PAUSER`, `TREASURY`.
- **Upgradeability**: prefer **immutable contracts** for tokens (simplest, safest).
  If you must upgrade, use a UUPS proxy behind the timelock and audit the upgrade
  path.
- **Emergency pause** tested and documented; pausing does not seize funds.
- **Renouncement**: never renounce admin while mint/treasury roles still need
  management; instead lock admin behind multisig + timelock.

## 6. Deployment & operations

1. **Testnet first**: Base Sepolia. Full end-to-end (mint NFT on purchase, claim
   coin, verify explorer).
2. **Contract verification** on BaseScan; publish source.
3. **Address book** in server config, per environment.
4. **Indexer** (e.g., a hosted subgraph or Alchemy/QuickNode webhooks) to mirror
   chain events into `assets` table.
5. **Confirmation policy**: treat a mint as final after N confirmations; show
   "pending" until then.
6. **Gas strategy**: lazy mint, batching, and (if volumes justify) an ERC-4337
   paymaster so players don't need ETH for gas.
7. **Key custody**: KMS/HSM signer for the hot minting wallet, with low balance and
   daily caps; treasury in multisig.
8. **Monitoring**: alert on mint rate, failed txs, unusual transfers, admin
   actions.

## 7. Bridging & liquidity (only if a tradable token exists)

- Use **canonical bridges** (Base's official bridge / native L2 bridge). Avoid
  unknown bridges.
- Deep liquidity is a **business decision with legal consequences**; do not
  promise listings.
- Never market price, yield, or returns. (See `LEGAL-RISKS.md`.)

## 8. Cost sketch (order of magnitude)

- Deploying ERC-20 + ERC-721 on Base: **a few dollars** in gas.
- Minting an NFT: **cents** (vs. dollars–hundreds on L1).
- Running a custom L1: **validators + infra + audits + 24/7 ops** — orders of
  magnitude more, plus existential security risk.

## 9. Threat model specific to chain

| Threat | Control |
| ------ | ------- |
| Mint key compromise | KMS/HSM, low-balance hot wallet, daily caps, multisig mint role, pause |
| Malicious upgrade | Timelock + multisig + audit of upgrade |
| Fake collections | Verified contract address in client config + BaseScan verification |
| Bridge exploit | Canonical bridge only; user education; no forced bridging |
| Phishing wallet drain | Embedded wallet (no seed), transaction simulation, allow-lists |
| Metadata loss | Pin to IPFS + Arweave; content hashes |
| Rug-pull optics | Renounce or timelock admin publicly; publish audit |

## 10. Recommended decision

**Adopt Base L2 + ERC-20 (optional, capped) + ERC-721 (cosmetics) + embedded
wallets + multisig/timelock + audits.** This satisfies "very secure" and "fully
control your coin" without the liability of a custom chain.

If you later outgrow it, migrate to a dedicated **rollup** via a reputable
provider — not a hand-built L1.

See [`SECURITY.md`](./SECURITY.md) §5–§6 for key management, and
[`LEGAL-RISKS.md`](./LEGAL-RISKS.md) before any token sale.
