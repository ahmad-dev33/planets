/**
 * Boot + orchestration.
 *
 * Two modes, selected at build/run time:
 *
 *  - **local** (default): the original client-only prototype. Everything lives
 *    in `localStorage` and is intentionally insecure.
 *  - **server** (`VITE_API_URL` or `?api=…`): the client hydrates from the
 *    authoritative API, then sends every mutation as a validated, idempotent
 *    command. The local state is an optimistic prediction that the server can
 *    correct or reject.
 *
 * The seams are the same in both modes: `requestDig` / `requestAutoDig` gate a
 * swing, `onTileCleared` reports excavation, and `onPlanetCleared` starts the
 * clear/claim flow.
 */

import "./style.css";
import { ApiClient, ApiError, forgetDevice, serverMode } from "./api";
import {
  CORE_BY_ID,
  ENERGY_PER_DIG,
  PLANET_BY_ID,
  UPGRADE_BY_ID,
  type CoreId,
  type PlanetId,
  type UpgradeId,
} from "./data";
import {
  applyDugKeys,
  createPlanetField,
  hardnessFor,
  type PlanetTile,
} from "./planet";
import { PlanetScene } from "./scene";
import {
  buyCore,
  buyUpgrade,
  completePlanet,
  damageFor,
  grantAdReward,
  isBoosted,
  loadState,
  playerStats,
  resetSave as wipeSave,
  saveState,
  settleEnergy,
  spendEnergy,
  travelTo,
  unlockPlanet,
  type GameState,
} from "./state";
import { applyField, applyMe, hydrate, type DamageMap } from "./sync";
import { GameUI, type UIActions } from "./ui";
import { sfx } from "./sfx";

const state: GameState = loadState();
settleEnergy(state);
sfx.enabled = state.sound;

const api = serverMode ? new ApiClient() : null;
let serverReady = false;
let serverDamage: DamageMap = {};

const canvas = document.getElementById("game-canvas");
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error("Game canvas missing");
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, ms));

const messageOf = (error: unknown): string =>
  error instanceof ApiError
    ? error.message
    : error instanceof Error
      ? error.message
      : "Something went wrong.";

const mmss = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

let saveTimer = 0;
let resetting = false;

const persistNow = (): void => {
  if (resetting) return;
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = 0;
  }
  settleEnergy(state);
  saveState(state);
};

const persistSoon = (): void => {
  if (resetting) return;
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = 0;
    if (resetting) return;
    settleEnergy(state);
    saveState(state);
  }, 400);
};

let ui: GameUI;

const render = (): void => {
  settleEnergy(state);
  ui.render(state, scene.progress(), Date.now());
};

const applyBalance = (balance: { dust: number; coins: number }): void => {
  state.dust = balance.dust;
  state.coins = balance.coins;
};

/* ------------------------------------------------------- authoritative sync */

interface DigJob {
  planetId: PlanetId;
  expedition: number;
  x: number;
  y: number;
  /** True for idle auto-drill (unboosted damage) vs a manual swing. */
  auto: boolean;
}

const digQueue: DigJob[] = [];
let digRunning = false;
let syncing = false;
let claiming = false;

/**
 * Queue a validated dig. Swings are serialized so the server sees exactly the
 * same order the local field rendered. Success reconciles balances; a rejection
 * triggers a full resync rather than letting the two views drift.
 */
const enqueueDig = (tile: PlanetTile, auto: boolean): void => {
  if (!api || !serverReady) return;
  if (digQueue.length > 80) {
    void resync("too many pending digs");
    return;
  }
  const planetId = state.currentPlanet;
  digQueue.push({
    planetId,
    expedition: state.planets[planetId].expedition,
    x: tile.x,
    y: tile.y,
    auto,
  });
  void drainDigs();
};

const drainDigs = async (): Promise<void> => {
  if (!api || !serverReady || digRunning) return;
  digRunning = true;
  try {
    while (digQueue.length > 0) {
      const job = digQueue.shift();
      if (!job) break;
      const res = await api.dig(job.planetId, job.expedition, job.x, job.y, job.auto);
      applyBalance(res.result.balance);
      state.energy = res.result.energy;
      state.energyUpdatedAt = Date.now();

      const key = `${job.x},${job.y}`;
      const progress = state.planets[job.planetId];
      if (res.result.tile.dug && !progress.dug.includes(key)) progress.dug.push(key);
      persistSoon();
      render();
    }
  } catch (error) {
    if (import.meta.env.DEV) console.warn("[server] dig rejected", error);
    const code = error instanceof ApiError ? error.code : "network_error";
    void resync(
      code === "network_error" ? "connection lost" : `server said ${code}`,
    );
  } finally {
    digRunning = false;
  }
};

const flushDigs = async (timeoutMs = 8_000): Promise<boolean> => {
  const start = Date.now();
  while ((digQueue.length > 0 || digRunning) && Date.now() - start < timeoutMs) {
    await sleep(30);
  }
  return digQueue.length === 0 && !digRunning;
};

const resync = async (reason: string): Promise<void> => {
  if (!api || syncing) return;
  syncing = true;
  digQueue.length = 0;
  try {
    const me = await api.me();
    applyMe(state, me);
    const field = await api.field(state.currentPlanet);
    applyField(state, serverDamage, field);
    enterPlanet(state.currentPlanet);
    render();
    ui.toast(`Resynced with server — ${reason}`, "bad");
  } catch (error) {
    ui.toast(`Cannot reach the game server. ${messageOf(error)}`, "bad");
  } finally {
    syncing = false;
  }
};

const refreshPlanet = async (planetId: PlanetId): Promise<void> => {
  if (!api || !serverReady) return;
  const field = await api.field(planetId);
  applyField(state, serverDamage, field);
};

const claimServerClear = async (): Promise<void> => {
  if (!api || !serverReady || syncing || claiming) return;
  claiming = true;
  const planetId = state.currentPlanet;
  const def = PLANET_BY_ID[planetId];
  const snapshot = scene.progress();
  const clearedExpedition = state.planets[planetId].expedition;

  try {
    if (!(await flushDigs())) {
      await resync("dig queue did not settle");
      return;
    }
    const res = await api.claim(planetId);
    applyBalance(res.balance);
    const progress = state.planets[planetId];
    progress.clears += 1;
    progress.firstClearDone = true;
    progress.expedition = res.expedition.next;
    progress.dug = [];
    serverDamage[planetId] = {};
    persistNow();

    sfx.complete();
    ui.showComplete({
      planetName: def.name,
      reward: res.reward.coins,
      firstClear: res.reward.firstClear,
      expedition: clearedExpedition,
      tiles: snapshot.dug,
      total: snapshot.total,
      nextHardnessPct: Math.round((hardnessFor(res.expedition.next) - 1) * 100),
    });
    render();
  } catch (error) {
    if (import.meta.env.DEV) console.warn("[server] claim failed", error);
    await resync(
      error instanceof ApiError ? `claim ${error.code}` : "claim failed",
    );
  } finally {
    claiming = false;
  }
};

const buyUpgradeServer = async (id: UpgradeId): Promise<void> => {
  if (!api || !serverReady) return;
  try {
    const res = await api.upgrade(id, state.upgrades[id]);
    state.upgrades[id] = res.upgrade.level;
    applyBalance(res.balance);
    sfx.upgrade();
    ui.toast(`${UPGRADE_BY_ID[id].name} upgraded to Lv ${res.upgrade.level}.`, "good");
  } catch (error) {
    sfx.error();
    ui.toast(messageOf(error), "bad");
    if (error instanceof ApiError && error.code === "level_changed") {
      await resync("upgrade out of date");
    }
  } finally {
    persistSoon();
    render();
  }
};

const buyPlanetServer = async (id: PlanetId): Promise<void> => {
  if (!api || !serverReady) return;
  try {
    const res = await api.unlockPlanet(id);
    applyBalance(res.balance);
    state.planets[id].unlocked = true;
    state.currentPlanet = res.planet.id;
    await refreshPlanet(id);
    enterPlanet(id);
    sfx.upgrade();
    ui.toast(`${PLANET_BY_ID[id].name} unlocked — course set.`, "good");
  } catch (error) {
    sfx.error();
    ui.toast(messageOf(error), "bad");
  } finally {
    persistNow();
    render();
  }
};

const travelServer = async (id: PlanetId): Promise<void> => {
  if (!api || !serverReady) return;
  try {
    const res = await api.travel(id);
    state.currentPlanet = res.currentPlanet;
    await refreshPlanet(id);
    enterPlanet(id);
    sfx.click();
    ui.toast(`Course set to ${PLANET_BY_ID[id].name}.`, "good");
  } catch (error) {
    sfx.error();
    ui.toast(messageOf(error), "bad");
  } finally {
    persistNow();
    render();
  }
};

const buyCoreServer = async (id: CoreId): Promise<void> => {
  if (!api || !serverReady) return;
  try {
    const res = await api.buyCore(id);
    state.cores = [...res.cores];
    applyBalance(res.balance);
    sfx.upgrade();
    ui.toast(`${CORE_BY_ID[id].name} equipped.`, "good");
  } catch (error) {
    sfx.error();
    ui.toast(messageOf(error), "bad");
  } finally {
    persistSoon();
    render();
  }
};

const claimAdServer = async (): Promise<void> => {
  if (!api || !serverReady) return;
  // Dev stand-in for the ad network's server-side verification payload.
  // Production: the reward is granted by the SSV callback, not this id.
  const ssvId = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    const res = await api.claimAd(ssvId);
    state.energy = res.energy.current;
    state.energyUpdatedAt = Date.now();
    state.boostUntil = Date.parse(res.boostUntil);
    boostTracked = true;
    persistNow();
    sfx.coin();
    ui.toast(
      `Energy refilled · 2× dig for ${mmss(res.granted.boostSeconds * 1000)}`,
      "gold",
    );
    render();
  } catch (error) {
    sfx.error();
    ui.toast(messageOf(error), "bad");
  }
};

const bootServer = async (client: ApiClient): Promise<void> => {
  try {
    await client.connect();
    const hydrated = await hydrate(client);
    const sound = state.sound;
    Object.assign(state, hydrated.state);
    state.sound = sound;
    serverDamage = hydrated.damage;
    serverReady = true;
    enterPlanet(state.currentPlanet);
    render();
    ui.toast(`Connected to game server · ${client.id}`, "good");
  } catch (error) {
    serverReady = false;
    ui.toast(`Server unreachable — using local save. ${messageOf(error)}`, "bad");
  }
};

const pollMe = async (): Promise<void> => {
  if (!api || !serverReady || syncing || digRunning || claiming) return;
  if (digQueue.length > 0) return;
  try {
    const me = await api.me();
    applyMe(state, me);
    render();
  } catch {
    /* transient network errors are fine; the next poll retries */
  }
};

/* ------------------------------------------------------------ game actions */

const handleTileCleared = (tile: PlanetTile): number => {
  const progress = state.planets[state.currentPlanet];
  if (!progress.dug.includes(tile.key)) progress.dug.push(tile.key);

  const gain = Math.max(1, Math.round(tile.dust * playerStats(state).oreMultiplier));
  if (!(api && serverReady)) {
    state.dust += gain;
  }
  state.digs += 1;

  ui.dismissHint();
  persistSoon();
  render();
  return gain;
};

const handleComplete = (): void => {
  if (api && serverReady) {
    void claimServerClear();
    return;
  }

  const planetId = state.currentPlanet;
  const def = PLANET_BY_ID[planetId];
  const snapshot = scene.progress();
  const clearedExpedition = state.planets[planetId].expedition;

  const result = completePlanet(state, planetId);
  persistNow();
  sfx.complete();
  ui.showComplete({
    planetName: def.name,
    reward: result.reward,
    firstClear: result.firstClear,
    expedition: clearedExpedition,
    tiles: snapshot.dug,
    total: snapshot.total,
    nextHardnessPct: Math.round((hardnessFor(result.nextExpedition) - 1) * 100),
  });
  render();
};

const scene = new PlanetScene(canvas, {
  getDamage: () => damageFor(state),
  requestDig: (tile) => {
    const paid = spendEnergy(state, ENERGY_PER_DIG);
    if (!paid) return false;
    if (api && serverReady) enqueueDig(tile, false);
    persistSoon();
    return true;
  },
  requestAutoDig: (tile) => {
    // Local prototype: idle auto-drill is free. Server mode: every swing costs
    // energy because the server validates each dig.
    if (!(api && serverReady)) return true;
    if (!spendEnergy(state, ENERGY_PER_DIG)) return false;
    enqueueDig(tile, true);
    return true;
  },
  onEnergyEmpty: () => {
    sfx.error();
    ui.toast(`Out of energy — watch an ad to refill.`, "bad");
  },
  onBlocked: () => {
    ui.toast("Dig inward from a glowing frontier tile.", "bad");
  },
  onTileCleared: handleTileCleared,
  onPlanetCleared: handleComplete,
  playHit: (ore) => sfx.hit(ore),
  playBreak: (ore) => sfx.break(ore),
  isBoosted: () => isBoosted(state),
});

let boostTracked = isBoosted(state);

const enterPlanet = (id: PlanetId): void => {
  const progress = state.planets[id];
  const field = createPlanetField(PLANET_BY_ID[id], progress.expedition);
  applyDugKeys(field, progress.dug);

  const damage = serverDamage[id];
  if (damage) {
    for (const [key, amount] of Object.entries(damage)) {
      const tile = field.byKey.get(key);
      if (tile && !tile.dug) tile.hp = Math.max(0, tile.hp - amount);
    }
  }

  scene.setField(field, progress.dug);
};

const actions: UIActions = {
  buyUpgrade: (id) => {
    if (api && serverReady) {
      void buyUpgradeServer(id);
      return;
    }
    const result = buyUpgrade(state, id);
    if (result.ok) sfx.upgrade();
    else sfx.error();
    ui.toast(result.message, result.ok ? "good" : "bad");
    persistSoon();
    render();
  },
  buyPlanet: (id) => {
    if (api && serverReady) {
      void buyPlanetServer(id);
      return;
    }
    const result = unlockPlanet(state, id);
    ui.toast(result.message, result.ok ? "good" : "bad");
    if (result.ok) {
      sfx.upgrade();
      enterPlanet(id);
      persistNow();
    } else {
      sfx.error();
    }
    render();
  },
  travelToPlanet: (id) => {
    if (api && serverReady) {
      void travelServer(id);
      return;
    }
    const result = travelTo(state, id);
    if (result.ok) {
      sfx.click();
      enterPlanet(id);
      persistNow();
      ui.toast(result.message, "good");
    } else {
      sfx.error();
      ui.toast(result.message, "bad");
    }
    render();
  },
  buyCore: (id) => {
    if (api && serverReady) {
      void buyCoreServer(id);
      return;
    }
    const result = buyCore(state, id);
    if (result.ok) sfx.upgrade();
    else sfx.error();
    ui.toast(result.message, result.ok ? "good" : "bad");
    persistSoon();
    render();
  },
  claimAd: () => {
    if (api && serverReady) {
      void claimAdServer();
      return;
    }
    const reward = grantAdReward(state);
    boostTracked = true;
    persistNow();
    sfx.coin();
    ui.toast(`Energy refilled · 2× dig for ${mmss(reward.boostSeconds * 1000)}`, "gold");
    render();
  },
  resetSave: () => {
    resetting = true;
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = 0;
    wipeSave();
    // In server mode a reset starts a fresh device account; the server never
    // lets a client wipe an existing account (that is a support action).
    if (api) forgetDevice();
    window.location.reload();
  },
  toggleSound: () => {
    state.sound = !state.sound;
    sfx.enabled = state.sound;
    if (state.sound) sfx.toggleOn();
    persistSoon();
    render();
  },
  nextExpedition: () => {
    enterPlanet(state.currentPlanet);
    const def = PLANET_BY_ID[state.currentPlanet];
    const expedition = state.planets[state.currentPlanet].expedition;
    const hardness = Math.round((hardnessFor(expedition) - 1) * 100);
    ui.toast(`${def.name} · expedition ${expedition} · hardness +${hardness}%`, "gold");
    sfx.click();
    persistNow();
    render();
  },
};

ui = new GameUI(actions);

enterPlanet(state.currentPlanet);
render();

if (api) {
  ui.toast("Connecting to game server…");
  void bootServer(api);
  window.setInterval(() => {
    void pollMe();
  }, 20_000);
}

let lastTick = Date.now();
let autoAccum = 0;

window.setInterval(() => {
  const now = Date.now();
  const elapsed = Math.min(1_000, Math.max(0, now - lastTick));
  lastTick = now;

  settleEnergy(state, now);

  const boostedNow = isBoosted(state, now);
  if (boostTracked && !boostedNow) {
    ui.toast("Dig boost ended — rig at normal power.");
  }
  boostTracked = boostedNow;

  const stats = playerStats(state);
  autoAccum += elapsed;
  let guard = 0;
  while (autoAccum >= stats.autoIntervalMs && guard < 8) {
    autoAccum -= stats.autoIntervalMs;
    guard += 1;
    scene.autoDig(stats.autoDamage);
  }

  render();
}, 200);

window.addEventListener("beforeunload", () => persistNow());
document.addEventListener("visibilitychange", () => {
  if (document.hidden) persistNow();
  else lastTick = Date.now();
});

if (import.meta.env.DEV) {
  // QA hook for the local prototype only; stripped from production builds.
  (window as unknown as { __dtp: unknown }).__dtp = {
    state,
    scene,
    actions,
    persistNow,
    render,
    enterPlanet,
    api,
    digQueue,
    resync,
    stats: () => playerStats(state),
    autoTick: () => scene.autoDig(playerStats(state).autoDamage),
    manualDig: (x: number, y: number) => scene.digTile(x, y),
    flush: () => flushDigs(),
    get serverReady() {
      return serverReady;
    },
  };
}
