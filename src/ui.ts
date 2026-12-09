/**
 * DOM HUD, side panel, shop, completion and rewarded-ad surfaces.
 * Pure view code: it renders state and forwards intents through UIActions.
 */

import {
  CORES,
  PLANETS,
  PLANET_BY_ID,
  UPGRADES,
  tileCountForRadius,
  type CoreId,
  type PlanetId,
  type UpgradeId,
} from "./data";
import { hardnessFor, type ProgressSnapshot } from "./planet";
import {
  isBoosted,
  msUntilNextEnergy,
  playerStats,
  type GameState,
} from "./state";

export interface UIActions {
  buyUpgrade(id: UpgradeId): void;
  buyPlanet(id: PlanetId): void;
  travelToPlanet(id: PlanetId): void;
  buyCore(id: CoreId): void;
  claimAd(): void;
  resetSave(): void;
  toggleSound(): void;
  nextExpedition(): void;
}

export interface CompleteInfo {
  planetName: string;
  reward: number;
  firstClear: boolean;
  expedition: number;
  tiles: number;
  total: number;
  nextHardnessPct: number;
}

type ShopTab = "planets" | "cores";
type ToastKind = "good" | "gold" | "bad" | "";

const fmt = (value: number): string => {
  const n = Math.max(0, Math.floor(value));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return n.toLocaleString("en-US");
};

const mmss = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

const byId = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
};

const STAR_SPOTS: ReadonlyArray<readonly [number, number, number]> = [
  [18, 26, 1.4],
  [72, 18, 1],
  [84, 62, 1.6],
  [30, 74, 1.1],
  [52, 42, 0.9],
];

export class GameUI {
  private readonly dustValue = byId("dust-value");
  private readonly coinValue = byId("coin-value");
  private readonly shopBtn = byId<HTMLButtonElement>("shop-btn");
  private readonly soundBtn = byId<HTMLButtonElement>("sound-btn");
  private readonly soundIcon = byId("sound-icon");
  private readonly subtitle = byId("planet-subtitle");
  private readonly progressFill = byId("progress-fill");
  private readonly progressLabel = byId("progress-label");
  private readonly boostLabel = byId("boost-label");
  private readonly depthLabel = byId("depth-label");
  private readonly energyValue = byId("energy-value");
  private readonly energyFill = byId("energy-fill");
  private readonly energyRegen = byId("energy-regen");
  private readonly boostTime = byId("boost-time");
  private readonly upgradeList = byId("upgrade-list");
  private readonly upgradeCount = byId("upgrade-count");
  private readonly coreStrip = byId("core-strip");
  private readonly coreCount = byId("core-count");
  private readonly digHint = byId("dig-hint");
  private readonly toastLayer = byId("toast-layer");

  private readonly shopModal = byId("shop-modal");
  private readonly shopCoin = byId("shop-coin-value");
  private readonly shopBody = byId("shop-body");
  private readonly resetBtn = byId<HTMLButtonElement>("reset-btn");
  private readonly tabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".tabs .tab"),
  );

  private readonly completeModal = byId("complete-modal");
  private readonly completeCopy = byId("complete-copy");
  private readonly completeReward = byId("complete-reward");
  private readonly completeRewardLabel = byId("complete-reward-label");
  private readonly completeExpedition = byId("complete-expedition");
  private readonly completeTiles = byId("complete-tiles");
  private readonly completeHardness = byId("complete-hardness");
  private readonly nextBtn = byId<HTMLButtonElement>("next-expedition");

  private readonly adBtn = byId<HTMLButtonElement>("ad-btn");
  private readonly adModal = byId("ad-modal");
  private readonly adTimer = byId("ad-timer");
  private readonly adProgress = byId("ad-progress-fill");
  private readonly adClaim = byId<HTMLButtonElement>("ad-claim");

  private activeTab: ShopTab = "planets";
  private upgradeSig = "";
  private coresSig = "";
  private shopSig = "";
  private hintDismissed = false;
  private adOpen = false;
  private adReady = false;
  private adTick = 0;
  private adTimerId = 0;
  private returnToComplete = false;

  constructor(private readonly actions: UIActions) {
    this.shopBtn.addEventListener("click", () => this.openShop("planets"));
    this.adBtn.addEventListener("click", () => this.openAd());
    this.soundBtn.addEventListener("click", () => this.actions.toggleSound());
    this.resetBtn.addEventListener("click", () => {
      const confirmed = window.confirm(
        "Reset the prototype save? All Stardust, Planet Coins, upgrades and planets are lost.",
      );
      if (confirmed) this.actions.resetSave();
    });
    this.nextBtn.addEventListener("click", () => {
      this.hideComplete();
      this.actions.nextExpedition();
    });

    for (const tab of this.tabs) {
      tab.addEventListener("click", () => {
        const value = tab.dataset.tab;
        if (value !== "planets" && value !== "cores") return;
        this.setTab(value);
      });
    }

    this.upgradeList.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>("[data-upgrade]");
      const id = target?.dataset.upgrade;
      if (id === "pickaxe" || id === "drill" || id === "battery") {
        this.actions.buyUpgrade(id);
      }
    });

    this.shopBody.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>(
        "[data-planet-buy], [data-planet-travel], [data-core-buy]",
      );
      if (!target) return;
      if (target.dataset.planetBuy) this.actions.buyPlanet(target.dataset.planetBuy as PlanetId);
      else if (target.dataset.planetTravel) this.actions.travelToPlanet(target.dataset.planetTravel as PlanetId);
      else if (target.dataset.coreBuy) this.actions.buyCore(target.dataset.coreBuy as CoreId);
    });

    const completeShop = this.completeModal.querySelector<HTMLElement>("[data-open-shop]");
    completeShop?.addEventListener("click", () => {
      this.hideComplete();
      this.openShop("planets", true);
    });

    this.adClaim.addEventListener("click", () => {
      if (!this.adReady) return;
      this.actions.claimAd();
      this.closeAd();
    });

    document
      .querySelectorAll<HTMLElement>("[data-close]")
      .forEach((button) => {
        button.addEventListener("click", () => this.closeShop());
      });

    byId("ad-close").addEventListener("click", () => this.closeAd());

    for (const overlay of [this.shopModal, this.adModal]) {
      overlay.addEventListener("pointerdown", (event) => {
        if (event.target !== overlay) return;
        if (overlay === this.shopModal) this.closeShop();
        else this.closeAd();
      });
    }

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (!this.adModal.classList.contains("hidden")) {
        this.closeAd();
      } else if (!this.shopModal.classList.contains("hidden")) {
        this.closeShop();
      }
    });
  }

  /* --------------------------------------------------------------- render */

  render(state: GameState, progress: ProgressSnapshot, now: number): void {
    const def = PLANET_BY_ID[state.currentPlanet];
    const planetProgress = state.planets[state.currentPlanet];
    const boostMs = Math.max(0, state.boostUntil - now);
    const boosted = isBoosted(state, now);
    const stats = playerStats(state);

    this.dustValue.textContent = fmt(state.dust);
    this.coinValue.textContent = fmt(state.coins);
    this.subtitle.textContent = `${def.name} · Expedition ${planetProgress.expedition}`;

    this.progressFill.style.width = `${progress.pct}%`;
    this.progressLabel.textContent = progress.complete
      ? "PLANET CLEARED · 100%"
      : `${progress.pct}% excavated`;
    this.boostLabel.classList.toggle("hidden", !boosted);
    if (boosted) this.boostLabel.textContent = `⚡ 2× DIG · ${mmss(boostMs)}`;
    this.depthLabel.textContent = progress.label;

    this.energyValue.textContent = `${Math.floor(state.energy)} / ${stats.maxEnergy}`;
    this.energyFill.style.width = `${Math.min(100, (state.energy / stats.maxEnergy) * 100)}%`;
    if (state.energy >= stats.maxEnergy) {
      this.energyRegen.textContent = "Full";
    } else {
      const wait = Math.ceil(msUntilNextEnergy(state, now) / 1000);
      this.energyRegen.textContent = `+1 in ${wait}s`;
    }
    this.boostTime.classList.toggle("hidden", !boosted);
    if (boosted) this.boostTime.textContent = `2× dig · ${mmss(boostMs)}`;

    this.soundIcon.textContent = state.sound ? "🔊" : "🔇";
    this.soundBtn.setAttribute("aria-label", state.sound ? "Mute sound" : "Enable sound");

    this.renderUpgrades(state);
    this.renderCores(state);
    this.renderShop(state);
  }

  private renderUpgrades(state: GameState): void {
    const stats = playerStats(state);
    const sig = [
      state.upgrades.pickaxe,
      state.upgrades.drill,
      state.upgrades.battery,
      state.cores.join(","),
      UPGRADES.map((def) => {
        const level = state.upgrades[def.id];
        return level < def.max && state.dust >= def.cost(level) ? 1 : 0;
      }).join(""),
    ].join("|");
    this.upgradeCount.textContent = `Rig Lv ${stats.totalLevels}`;
    if (sig === this.upgradeSig) return;
    this.upgradeSig = sig;

    this.upgradeList.innerHTML = UPGRADES.map((def) => {
      const level = state.upgrades[def.id];
      const maxed = level >= def.max;
      const cost = def.cost(level);
      const affordable = state.dust >= cost;
      const description =
        def.id === "pickaxe"
          ? `Swing damage ${Math.round(stats.clickDamage * 10) / 10}`
          : def.id === "drill"
            ? `Auto-dig every ${(stats.autoIntervalMs / 1000).toFixed(1)}s`
            : `Max energy ${stats.maxEnergy}`;
      const button = maxed
        ? `<button class="upgrade-btn is-max" type="button" disabled>MAX</button>`
        : `<button class="upgrade-btn" type="button" data-upgrade="${def.id}" ${
            affordable ? "" : "disabled"
          }>✦ ${fmt(cost)}</button>`;
      return `
        <div class="upgrade-row">
          <span class="upgrade-icon" style="--tint:${def.tint};--tint-bg:${def.tintBg};--tint-line:${def.tintLine}" aria-hidden="true">${def.icon}</span>
          <div class="upgrade-copy">
            <div class="upgrade-name">${def.name} <span class="upgrade-level">Lv ${level}</span></div>
            <div class="upgrade-desc">${description}</div>
          </div>
          ${button}
        </div>`;
    }).join("");
  }

  private renderCores(state: GameState): void {
    this.coreCount.textContent = `${state.cores.length} / 3`;
    const sig = state.cores.join(",");
    if (sig === this.coresSig) return;
    this.coresSig = sig;
    if (state.cores.length === 0) {
      this.coreStrip.innerHTML =
        '<p class="empty-state">Buy cores in the shop to boost every expedition.</p>';
      return;
    }
    this.coreStrip.innerHTML = state.cores
      .map((id) => {
        const def = CORES.find((core) => core.id === id);
        if (!def) return "";
        return `<span class="core-chip"><span class="core-chip-icon" aria-hidden="true">${def.icon}</span>${def.name}</span>`;
      })
      .join("");
  }

  private renderShop(state: GameState): void {
    if (this.shopModal.classList.contains("hidden")) return;
    this.shopCoin.textContent = fmt(state.coins);
    const sig = [
      this.activeTab,
      state.coins,
      state.currentPlanet,
      state.cores.join(","),
      PLANETS.map((def) => {
        const p = state.planets[def.id];
        return `${p.unlocked ? 1 : 0}${p.clears}${p.firstClearDone ? 1 : 0}${p.expedition}`;
      }).join(","),
    ].join("|");
    if (sig === this.shopSig) return;
    this.shopSig = sig;

    this.shopBody.innerHTML =
      this.activeTab === "planets" ? this.planetCards(state) : this.coreCards(state);
  }

  private planetCards(state: GameState): string {
    return `<div class="shop-grid">${PLANETS.map((def) => {
      const progress = state.planets[def.id];
      const current = state.currentPlanet === def.id;
      const hardness = Math.round((hardnessFor(progress.expedition) - 1) * 100);
      const reward = 1 + (progress.firstClearDone ? 0 : def.firstBonus);
      const badge = current
        ? '<span class="badge current">Digging</span>'
        : progress.unlocked
          ? '<span class="badge owned">Charted</span>'
          : '<span class="badge">Locked</span>';
      const stars = STAR_SPOTS.map(
        ([left, top, size]) =>
          `<span class="star" style="left:${left}%;top:${top}%;width:${size}px;height:${size}px"></span>`,
      ).join("");
      const action = current
        ? '<button class="card-btn" type="button" disabled>Now digging</button>'
        : progress.unlocked
          ? `<button class="card-btn primary" type="button" data-planet-travel="${def.id}">Set course</button>`
          : `<button class="card-btn primary" type="button" data-planet-buy="${def.id}" ${
              state.coins < def.cost ? "disabled" : ""
            }>Buy · ${def.cost} ◉</button>`;
      return `
        <article class="planet-card ${current ? "is-current" : ""}">
          <div class="planet-preview" aria-hidden="true">
            ${stars}
            <div class="planet-orb" style="--orb-a:${def.orb[0]};--orb-b:${def.orb[1]};--orb-c:${def.orb[2]};--orb-glow:${def.colors.atmosphere};--orb-rim:${def.colors.rim}"></div>
          </div>
          <div class="planet-card-head">
            <div>
              <h3>${def.name}</h3>
              <p class="planet-tagline">${def.tagline}</p>
            </div>
            ${badge}
          </div>
          <div class="planet-stats">
            <div><span>Hardness</span><strong>+${hardness}%</strong></div>
            <div><span>Tiles</span><strong>${tileCountForRadius(def.radius)}</strong></div>
            <div><span>Clears</span><strong>${progress.clears}</strong></div>
            <div><span>Next reward</span><strong>${reward} ◉</strong></div>
          </div>
          ${action}
        </article>`;
    }).join("")}</div>`;
  }

  private coreCards(state: GameState): string {
    return `<div class="shop-grid">${CORES.map((def) => {
      const owned = state.cores.includes(def.id);
      const action = owned
        ? '<button class="card-btn" type="button" disabled>Equipped</button>'
        : `<button class="card-btn primary" type="button" data-core-buy="${def.id}" ${
            state.coins < def.cost ? "disabled" : ""
          }>Buy</button>`;
      return `
        <article class="core-card">
          <div class="core-orb" style="--core-a:${def.orb[0]};--core-b:${def.orb[1]};--core-glow:${def.glow}" aria-hidden="true">${def.icon}</div>
          <div class="core-body">
            <h3>${def.name}</h3>
            <p class="core-desc">${def.description}</p>
            <div class="core-footer">
              <span class="core-price">${owned ? "Permanent" : `${def.cost} ◉`}</span>
              ${action}
            </div>
          </div>
        </article>`;
    }).join("")}</div>`;
  }

  /* -------------------------------------------------------------- overlays */

  setTab(tab: ShopTab): void {
    this.activeTab = tab;
    for (const button of this.tabs) {
      const active = button.dataset.tab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    }
    this.shopSig = "";
  }

  openShop(tab: ShopTab = "planets", returnToComplete = false): void {
    this.returnToComplete = returnToComplete;
    this.setTab(tab);
    this.shopModal.classList.remove("hidden");
    this.shopSig = "";
  }

  closeShop(): void {
    if (this.shopModal.classList.contains("hidden")) return;
    this.shopModal.classList.add("hidden");
    if (this.returnToComplete) {
      this.returnToComplete = false;
      this.completeModal.classList.remove("hidden");
    }
  }

  showComplete(info: CompleteInfo): void {
    this.completeCopy.textContent = `Every tile of ${info.planetName} is excavated — its core is yours.${
      info.firstClear && info.reward > 1 ? " First-clear bonus applied." : ""
    }`;
    this.completeReward.textContent = String(info.reward);
    this.completeRewardLabel.textContent =
      info.reward === 1 ? "Planet Coin" : "Planet Coins";
    this.completeExpedition.textContent = `#${info.expedition}`;
    this.completeTiles.textContent = `${info.tiles} / ${info.total}`;
    this.completeHardness.textContent = `+${info.nextHardnessPct}%`;
    this.completeModal.classList.remove("hidden");
    this.returnToComplete = false;
  }

  hideComplete(): void {
    this.completeModal.classList.add("hidden");
  }

  openAd(): void {
    if (this.adOpen) return;
    this.adOpen = true;
    this.adReady = false;
    this.adTick = 0;
    this.adTimer.textContent = "5s";
    this.adProgress.style.width = "0%";
    this.adClaim.disabled = true;
    this.adClaim.textContent = "Reward unlocks in 5s";
    this.adModal.classList.remove("hidden");
    window.clearInterval(this.adTimerId);
    this.adTimerId = window.setInterval(() => {
      this.adTick = Math.min(5, this.adTick + 0.1);
      const left = Math.max(0, 5 - this.adTick);
      this.adTimer.textContent = `${Math.ceil(left)}s`;
      this.adProgress.style.width = `${(this.adTick / 5) * 100}%`;
      if (this.adTick >= 5) {
        window.clearInterval(this.adTimerId);
        this.adTimerId = 0;
        this.adReady = true;
        this.adClaim.disabled = false;
        this.adClaim.textContent = "Claim reward";
      }
    }, 100);
  }

  closeAd(): void {
    if (!this.adOpen) return;
    this.adOpen = false;
    this.adReady = false;
    window.clearInterval(this.adTimerId);
    this.adTimerId = 0;
    this.adModal.classList.add("hidden");
  }

  toast(text: string, kind: ToastKind = ""): void {
    const node = document.createElement("div");
    node.className = `toast ${kind}`.trim();
    node.textContent = text;
    this.toastLayer.append(node);
    window.setTimeout(() => {
      node.classList.add("is-leaving");
      window.setTimeout(() => node.remove(), 240);
    }, 2_500);
  }

  dismissHint(): void {
    if (this.hintDismissed) return;
    this.hintDismissed = true;
    this.digHint.classList.add("is-gone");
  }
}
