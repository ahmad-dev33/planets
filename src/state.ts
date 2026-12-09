/**
 * Game state: creation, persistence and every economy mutation.
 *
 * SECURITY NOTE: this prototype persists to localStorage, which the player can
 * edit. That is fine for a demo, but the production design (see docs/) moves all
 * of these mutations behind an authoritative API with signed, idempotent
 * commands. Never treat local numbers as value-bearing.
 */

import {
  AD_BOOST_MAX_MS,
  AD_BOOST_MS,
  BASE_ENERGY,
  CORE_BY_ID,
  ENERGY_PER_BATTERY,
  ENERGY_REGEN_MS,
  PLANET_BY_ID,
  PLANETS,
  UPGRADE_BY_ID,
  UPGRADES,
  isCoreId,
  isPlanetId,
  isUpgradeId,
  type CoreId,
  type PlanetId,
  type UpgradeId,
} from "./data";

export const SAVE_KEY = "dig-the-planet.save.v1";
export const SAVE_VERSION = 1;
export const MAX_CORES = 3;

export interface PlanetProgress {
  unlocked: boolean;
  /** Keys of tiles already excavated in the current expedition. */
  dug: string[];
  /** Current expedition number (1-based). Increments after every clear. */
  expedition: number;
  clears: number;
  firstClearDone: boolean;
}

export interface GameState {
  version: number;
  createdAt: number;
  updatedAt: number;
  dust: number;
  coins: number;
  upgrades: Record<UpgradeId, number>;
  cores: CoreId[];
  planets: Record<PlanetId, PlanetProgress>;
  currentPlanet: PlanetId;
  energy: number;
  energyUpdatedAt: number;
  boostUntil: number;
  sound: boolean;
  digs: number;
}

export interface PlayerStats {
  maxEnergy: number;
  clickDamage: number;
  autoDamage: number;
  autoIntervalMs: number;
  oreMultiplier: number;
  totalLevels: number;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface ClearResult {
  planetId: PlanetId;
  reward: number;
  firstClear: boolean;
  clearedExpedition: number;
  nextExpedition: number;
}

/* ------------------------------------------------------------------ helpers */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finite = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const intIn = (value: unknown, fallback: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.floor(finite(value, fallback))));

const DAY_MS = 86_400_000;

/* ------------------------------------------------------------ derived stats */

interface CoreTotals {
  tapDamage: number;
  autoSpeed: number;
  oreDust: number;
  allDamage: number;
}

const coreTotals = (cores: readonly CoreId[]): CoreTotals => {
  const totals: CoreTotals = { tapDamage: 0, autoSpeed: 0, oreDust: 0, allDamage: 0 };
  for (const id of cores) {
    const effects = CORE_BY_ID[id].effects;
    totals.tapDamage += effects.tapDamage ?? 0;
    totals.autoSpeed += effects.autoSpeed ?? 0;
    totals.oreDust += effects.oreDust ?? 0;
    totals.allDamage += effects.allDamage ?? 0;
  }
  return totals;
};

export const maxEnergyFor = (upgrades: Record<UpgradeId, number>): number =>
  BASE_ENERGY + (upgrades.battery - 1) * ENERGY_PER_BATTERY;

export const playerStats = (state: GameState): PlayerStats => {
  const cores = coreTotals(state.cores);
  const pickaxe = state.upgrades.pickaxe;
  const drill = state.upgrades.drill;
  const clickDamage = (1 + (pickaxe - 1) * 1.4) * (1 + cores.tapDamage) * (1 + cores.allDamage);
  const autoIntervalMs = Math.max(
    380,
    2_400 / (1 + (drill - 1) * 0.25 + cores.autoSpeed),
  );
  return {
    maxEnergy: maxEnergyFor(state.upgrades),
    clickDamage,
    autoDamage: clickDamage * 0.55,
    autoIntervalMs,
    oreMultiplier: 1 + cores.oreDust,
    totalLevels: state.upgrades.pickaxe + state.upgrades.drill + state.upgrades.battery,
  };
};

export const isBoosted = (state: GameState, now = Date.now()): boolean =>
  state.boostUntil > now;

export const damageFor = (state: GameState, now = Date.now()): number => {
  const stats = playerStats(state);
  return stats.clickDamage * (isBoosted(state, now) ? 2 : 1);
};

/* ------------------------------------------------------------------- energy */

/** Accrues passive energy. Mutates state; call before reading energy. */
export const settleEnergy = (state: GameState, now = Date.now()): void => {
  const max = maxEnergyFor(state.upgrades);
  if (state.energy >= max) {
    state.energy = max;
    state.energyUpdatedAt = now;
    return;
  }
  const elapsed = Math.max(0, now - state.energyUpdatedAt);
  const gained = Math.floor(elapsed / ENERGY_REGEN_MS);
  if (gained <= 0) return;
  state.energy = Math.min(max, state.energy + gained);
  if (state.energy >= max) {
    state.energyUpdatedAt = now;
  } else {
    state.energyUpdatedAt += gained * ENERGY_REGEN_MS;
  }
};

export const spendEnergy = (state: GameState, amount: number, now = Date.now()): boolean => {
  settleEnergy(state, now);
  if (state.energy < amount) return false;
  state.energy -= amount;
  return true;
};

export const msUntilNextEnergy = (state: GameState, now = Date.now()): number => {
  const max = maxEnergyFor(state.upgrades);
  if (state.energy >= max) return 0;
  const elapsed = Math.max(0, now - state.energyUpdatedAt);
  return Math.max(0, ENERGY_REGEN_MS - (elapsed % ENERGY_REGEN_MS));
};

/* -------------------------------------------------------------- persistence */

const sanitizeCores = (raw: unknown): CoreId[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<CoreId>();
  for (const value of raw) {
    if (isCoreId(value) && !seen.has(value)) seen.add(value);
    if (seen.size >= MAX_CORES) break;
  }
  return [...seen];
};

const sanitizeDug = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== "string" || value.length > 12) continue;
    if (!/^-?\d{1,2},-?\d{1,2}$/.test(value)) continue;
    const [xs, ys] = value.split(",");
    const x = Number(xs);
    const y = Number(ys);
    if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
    if (Math.abs(x) > 32 || Math.abs(y) > 32) continue;
    seen.add(`${x},${y}`);
    if (seen.size >= 600) break;
  }
  return [...seen];
};

const sanitizePlanets = (raw: unknown): Record<PlanetId, PlanetProgress> => {
  const source = isRecord(raw) ? raw : {};
  const result = {} as Record<PlanetId, PlanetProgress>;
  for (const def of PLANETS) {
    const rawEntry = source[def.id];
    const entry = isRecord(rawEntry) ? rawEntry : {};
    const unlocked = def.id === "verdant" ? true : entry.unlocked === true;
    result[def.id] = {
      unlocked,
      dug: unlocked ? sanitizeDug(entry.dug) : [],
      expedition: intIn(entry.expedition, 1, 1, 10_000),
      clears: intIn(entry.clears, 0, 0, 1_000_000),
      firstClearDone: entry.firstClearDone === true,
    };
  }
  return result;
};

const sanitizeState = (raw: unknown, now: number): GameState => {
  const base = createDefaultState(now);
  if (!isRecord(raw)) return base;

  const rawUpgrades = isRecord(raw.upgrades) ? raw.upgrades : {};
  const upgrades = {} as Record<UpgradeId, number>;
  for (const def of UPGRADES) {
    const fallback = base.upgrades[def.id];
    upgrades[def.id] = intIn(rawUpgrades[def.id], fallback, 1, def.max);
  }

  const planets = sanitizePlanets(raw.planets);
  const requestedPlanet = isPlanetId(raw.currentPlanet) ? raw.currentPlanet : "verdant";
  const currentPlanet = planets[requestedPlanet].unlocked ? requestedPlanet : "verdant";

  const boostUntil = Math.min(
    now + AD_BOOST_MAX_MS,
    Math.max(0, finite(raw.boostUntil, 0)),
  );

  const maxEnergy = maxEnergyFor(upgrades);
  const createdAt = Math.min(now, Math.max(0, finite(raw.createdAt, now)));
  const energyUpdatedAt = Math.min(
    now,
    Math.max(now - 7 * DAY_MS, finite(raw.energyUpdatedAt, now)),
  );

  return {
    version: SAVE_VERSION,
    createdAt,
    updatedAt: now,
    dust: intIn(raw.dust, 0, 0, 1_000_000_000_000),
    coins: intIn(raw.coins, 0, 0, 1_000_000_000),
    upgrades,
    cores: sanitizeCores(raw.cores),
    planets,
    currentPlanet,
    energy: intIn(raw.energy, maxEnergy, 0, maxEnergy),
    energyUpdatedAt,
    boostUntil,
    sound: raw.sound !== false,
    digs: intIn(raw.digs, 0, 0, 1_000_000_000),
  };
};

export const createDefaultState = (now = Date.now()): GameState => {
  const planets = {} as Record<PlanetId, PlanetProgress>;
  for (const def of PLANETS) {
    planets[def.id] = {
      unlocked: def.id === "verdant",
      dug: [],
      expedition: 1,
      clears: 0,
      firstClearDone: false,
    };
  }
  return {
    version: SAVE_VERSION,
    createdAt: now,
    updatedAt: now,
    dust: 0,
    coins: 0,
    upgrades: { pickaxe: 1, drill: 1, battery: 1 },
    cores: [],
    planets,
    currentPlanet: "verdant",
    energy: BASE_ENERGY,
    energyUpdatedAt: now,
    boostUntil: 0,
    sound: true,
    digs: 0,
  };
};

export const loadState = (now = Date.now()): GameState => {
  try {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return createDefaultState(now);
    return sanitizeState(JSON.parse(text) as unknown, now);
  } catch {
    return createDefaultState(now);
  }
};

export const saveState = (state: GameState): void => {
  state.updatedAt = Date.now();
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    /* Storage can be unavailable (private mode / quota). The demo keeps running. */
  }
};

export const resetSave = (): void => {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
};

/* ---------------------------------------------------------------- mutations */

export const buyUpgrade = (state: GameState, id: UpgradeId): ActionResult => {
  const def = UPGRADE_BY_ID[id];
  const level = state.upgrades[id];
  if (level >= def.max) {
    return { ok: false, message: `${def.name} is already fully upgraded.` };
  }
  const cost = def.cost(level);
  if (state.dust < cost) {
    const missing = cost - state.dust;
    return { ok: false, message: `Need ${missing.toLocaleString("en-US")} more Stardust.` };
  }
  state.dust -= cost;
  state.upgrades[id] = level + 1;
  return { ok: true, message: `${def.name} upgraded to Lv ${level + 1}.` };
};

export const unlockPlanet = (state: GameState, id: PlanetId): ActionResult => {
  const def = PLANET_BY_ID[id];
  const progress = state.planets[id];
  if (progress.unlocked) {
    return { ok: false, message: `${def.name} is already charted.` };
  }
  if (state.coins < def.cost) {
    const missing = def.cost - state.coins;
    return {
      ok: false,
      message: `Need ${missing.toLocaleString("en-US")} more Planet Coin${missing === 1 ? "" : "s"}.`,
    };
  }
  state.coins -= def.cost;
  progress.unlocked = true;
  state.currentPlanet = id;
  return { ok: true, message: `${def.name} unlocked — course set.` };
};

export const travelTo = (state: GameState, id: PlanetId): ActionResult => {
  const def = PLANET_BY_ID[id];
  const progress = state.planets[id];
  if (!progress.unlocked) {
    return { ok: false, message: `${def.name} is not charted yet.` };
  }
  if (state.currentPlanet === id) {
    return { ok: false, message: `Already digging ${def.name}.` };
  }
  state.currentPlanet = id;
  return { ok: true, message: `Course set to ${def.name}.` };
};

export const buyCore = (state: GameState, id: CoreId): ActionResult => {
  const def = CORE_BY_ID[id];
  if (state.cores.includes(id)) {
    return { ok: false, message: `${def.name} is already equipped.` };
  }
  if (state.cores.length >= MAX_CORES) {
    return { ok: false, message: "All core slots are full." };
  }
  if (state.coins < def.cost) {
    const missing = def.cost - state.coins;
    return {
      ok: false,
      message: `Need ${missing.toLocaleString("en-US")} more Planet Coin${missing === 1 ? "" : "s"}.`,
    };
  }
  state.coins -= def.cost;
  state.cores.push(id);
  return { ok: true, message: `${def.name} equipped.` };
};

export const completePlanet = (state: GameState, id: PlanetId): ClearResult => {
  const def = PLANET_BY_ID[id];
  const progress = state.planets[id];
  const firstClear = !progress.firstClearDone;
  const reward = 1 + (firstClear ? def.firstBonus : 0);
  const clearedExpedition = progress.expedition;

  state.coins += reward;
  progress.firstClearDone = true;
  progress.clears += 1;
  progress.expedition += 1;
  progress.dug = [];

  return {
    planetId: id,
    reward,
    firstClear,
    clearedExpedition,
    nextExpedition: progress.expedition,
  };
};

export interface AdReward {
  boostSeconds: number;
}

export const grantAdReward = (state: GameState, now = Date.now()): AdReward => {
  settleEnergy(state, now);
  state.energy = maxEnergyFor(state.upgrades);
  state.energyUpdatedAt = now;
  const base = Math.max(now, state.boostUntil);
  state.boostUntil = Math.min(now + AD_BOOST_MAX_MS, base + AD_BOOST_MS);
  return { boostSeconds: Math.max(0, Math.round((state.boostUntil - now) / 1000)) };
};
