/**
 * Authoritative economy. The server reuses the exact same pure modules as the
 * client (data, planet generation, state mutations), so balance never drifts —
 * but only the server result is trusted.
 */

import {
  CORE_BY_ID,
  ENERGY_PER_DIG,
  ENERGY_REGEN_MS,
  PLANET_BY_ID,
  PLANETS,
  UPGRADE_BY_ID,
  isCoreId,
  isPlanetId,
  isUpgradeId,
  type CoreId,
  type PlanetId,
  type UpgradeId,
} from "../src/data";
import {
  applyDugKeys,
  createPlanetField,
  hardnessFor,
  isFrontier,
  progressOf,
  type PlanetField,
} from "../src/planet";
import {
  buyCore,
  buyUpgrade,
  completePlanet,
  damageFor,
  grantAdReward,
  maxEnergyFor,
  playerStats,
  settleEnergy,
  spendEnergy,
  travelTo,
  unlockPlanet,
  type GameState,
} from "../src/state";
import { ApiError } from "./http";
import type { AccountRecord } from "./store";

export const MAX_CORES = 3;
export const AD_DAILY_CAP = 20;

const int = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) ? value : null;

export const buildField = (account: AccountRecord, planetId: PlanetId): PlanetField => {
  const progress = account.state.planets[planetId];
  const field = createPlanetField(PLANET_BY_ID[planetId], progress.expedition);
  applyDugKeys(field, progress.dug);
  const damage = account.damage[planetId];
  for (const [key, amount] of Object.entries(damage)) {
    const tile = field.byKey.get(key);
    if (tile && !tile.dug) tile.hp = Math.max(0, tile.hp - amount);
  }
  return field;
};

export const requirePlanet = (value: unknown): PlanetId => {
  if (!isPlanetId(value)) throw new ApiError(404, "not_found", "Unknown planet.");
  return value;
};

export const requireUnlocked = (state: GameState, planetId: PlanetId): void => {
  if (!state.planets[planetId].unlocked) {
    throw new ApiError(422, "planet_locked", "That planet is not charted yet.");
  }
};

/* ------------------------------------------------------------------ views */

export const viewState = (account: AccountRecord, now: number) => {
  const state = account.state;
  settleEnergy(state, now);
  const stats = playerStats(state);
  return {
    accountId: account.id,
    balances: { dust: state.dust, coins: state.coins },
    energy: {
      current: Math.floor(state.energy),
      max: stats.maxEnergy,
      regenAt:
        state.energy >= stats.maxEnergy
          ? null
          : new Date(now + ENERGY_REGEN_MS).toISOString(),
    },
    boostUntil: state.boostUntil > now ? new Date(state.boostUntil).toISOString() : null,
    upgrades: { ...state.upgrades },
    cores: [...state.cores],
    currentPlanet: state.currentPlanet,
    planets: Object.fromEntries(
      PLANETS.map((def) => {
        const p = state.planets[def.id];
        return [
          def.id,
          { unlocked: p.unlocked, expedition: p.expedition, clears: p.clears, firstClear: p.firstClearDone },
        ];
      }),
    ),
    serverTime: new Date(now).toISOString(),
  };
};

export const viewField = (account: AccountRecord, planetId: PlanetId, now: number) => {
  requireUnlocked(account.state, planetId);
  const field = buildField(account, planetId);
  return {
    planetId,
    expedition: field.expedition,
    seed: `${planetId}:${field.expedition}:v1`,
    radius: field.def.radius,
    hardness: field.hardness,
    total: field.total,
    dug: [...account.state.planets[planetId].dug],
    damage: account.damage[planetId],
    configVersion: 1,
    serverTime: new Date(now).toISOString(),
  };
};

/* ------------------------------------------------------------------- dig */

interface DigBody {
  x: number;
  y: number;
  expedition: number;
  /** True for idle auto-drill swings (unboosted damage, no manual bonus). */
  auto: boolean;
}

const parseCoords = (body: unknown): DigBody => {
  if (typeof body !== "object" || body === null) {
    throw new ApiError(400, "invalid_request", "Body is required.");
  }
  const record = body as Record<string, unknown>;
  const x = int(record.x);
  const y = int(record.y);
  const expedition = int(record.expedition);
  if (x === null || y === null || expedition === null || expedition < 1) {
    throw new ApiError(400, "invalid_request", "x, y, and expedition must be integers.");
  }
  return { x, y, expedition, auto: record.auto === true };
};

export const dig = (account: AccountRecord, planetId: PlanetId, body: unknown, now: number) => {
  const { x, y, expedition, auto } = parseCoords(body);
  const state = account.state;
  requireUnlocked(state, planetId);
  const progress = state.planets[planetId];
  if (expedition !== progress.expedition) {
    throw new ApiError(409, "expedition_mismatch", "That expedition has ended.", false, {
      expected: progress.expedition,
    });
  }

  const field = buildField(account, planetId);
  const tile = field.byKey.get(`${x},${y}`);
  if (!tile) throw new ApiError(422, "invalid_tile", "No tile there.");
  if (tile.dug) throw new ApiError(422, "tile_already_dug", "That tile is already excavated.");
  if (!isFrontier(field, tile)) {
    throw new ApiError(422, "not_frontier", "Dig inward from a frontier tile.");
  }
  if (!spendEnergy(state, ENERGY_PER_DIG, now)) {
    settleEnergy(state, now);
    throw new ApiError(422, "insufficient_energy", "Not enough energy for that swing.", false, {
      required: ENERGY_PER_DIG,
      available: Math.floor(state.energy),
    });
  }

  const stats = playerStats(state);
  // Manual swings use the boosted click damage; idle auto-drill stays unboosted
  // at 55% of click damage, matching the client scene exactly.
  const damage = auto
    ? Math.max(1, stats.clickDamage * 0.55)
    : Math.max(1, damageFor(state, now));
  tile.hp -= damage;

  let dustDelta = 0;
  let complete = false;

  if (tile.hp <= 0) {
    tile.dug = true;
    delete account.damage[planetId][tile.key];
    if (!progress.dug.includes(tile.key)) progress.dug.push(tile.key);
    dustDelta = Math.max(1, Math.round(tile.dust * stats.oreMultiplier));
    state.dust += dustDelta;
    state.digs += 1;
    complete = progressOf(field).complete;
  } else {
    account.damage[planetId][tile.key] =
      (account.damage[planetId][tile.key] ?? 0) + damage;
  }

  const snapshot = progressOf(field);
  return {
    body: {
      ok: true,
      result: {
        tile: { x, y, dug: tile.dug },
        tileHp: Math.max(0, tile.hp),
        energy: Math.floor(state.energy),
        dustDelta,
        balance: { dust: state.dust, coins: state.coins },
        progress: { dug: snapshot.dug, total: snapshot.total, complete },
        eventId: `evt_${now.toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
      },
    },
    ledgerDust: dustDelta,
  };
};

/* ----------------------------------------------------------------- claim */

export const claim = (account: AccountRecord, planetId: PlanetId, now: number) => {
  const state = account.state;
  requireUnlocked(state, planetId);
  const progress = state.planets[planetId];
  const field = buildField(account, planetId);
  if (!progressOf(field).complete) {
    throw new ApiError(422, "not_complete", "Every tile must be excavated before claiming.");
  }

  const cleared = progress.expedition;
  const result = completePlanet(state, planetId);
  account.damage[planetId] = {};

  return {
    body: {
      ok: true,
      reward: { coins: result.reward, firstClear: result.firstClear },
      expedition: { cleared, next: result.nextExpedition },
      balance: { dust: state.dust, coins: state.coins },
      nextHardness: hardnessFor(result.nextExpedition),
    },
    ledgerCoins: result.reward,
    ref: `claim:${planetId}:${cleared}`,
  };
};

/* -------------------------------------------------------------- purchases */

export const upgrade = (
  account: AccountRecord,
  upgradeId: UpgradeId,
  body: unknown,
  now: number,
) => {
  if (!isUpgradeId(upgradeId)) throw new ApiError(404, "not_found", "Unknown upgrade.");
  const def = UPGRADE_BY_ID[upgradeId];
  const state = account.state;
  settleEnergy(state, now);
  const level = state.upgrades[upgradeId];
  if (level >= def.max) throw new ApiError(422, "max_level", `${def.name} is fully upgraded.`);
  const expected = typeof body === "object" && body !== null
    ? int((body as Record<string, unknown>).expectedLevel)
    : null;
  if (expected !== null && expected !== level) {
    throw new ApiError(409, "level_changed", "That upgrade changed; refresh and retry.", false, {
      level,
    });
  }
  const cost = def.cost(level);
  if (state.dust < cost) {
    throw new ApiError(422, "insufficient_dust", "Not enough Stardust.", false, {
      required: cost,
      available: state.dust,
    });
  }
  const before = state.dust;
  const result = buyUpgrade(state, upgradeId);
  if (!result.ok) throw new ApiError(422, "upgrade_failed", result.message);
  return {
    body: {
      ok: true,
      upgrade: { id: upgradeId, level: state.upgrades[upgradeId] },
      balance: { dust: state.dust, coins: state.coins },
    },
    ledgerDust: state.dust - before,
  };
};

export const unlock = (account: AccountRecord, planetId: PlanetId, now: number) => {
  const def = PLANET_BY_ID[planetId];
  const state = account.state;
  settleEnergy(state, now);
  const progress = state.planets[planetId];
  if (progress.unlocked) throw new ApiError(409, "already_unlocked", "Planet already charted.");
  if (state.coins < def.cost) {
    throw new ApiError(422, "insufficient_coins", "Not enough Planet Coins.", false, {
      required: def.cost,
      available: state.coins,
    });
  }
  const before = state.coins;
  const result = unlockPlanet(state, planetId);
  if (!result.ok) throw new ApiError(422, "unlock_failed", result.message);
  return {
    body: {
      ok: true,
      planet: { id: planetId, unlocked: true },
      balance: { dust: state.dust, coins: state.coins },
    },
    ledgerCoins: state.coins - before,
  };
};

export const travel = (account: AccountRecord, planetId: PlanetId, now: number) => {
  const state = account.state;
  settleEnergy(state, now);
  requireUnlocked(state, planetId);
  if (state.currentPlanet === planetId) {
    throw new ApiError(409, "already_there", "Already digging that planet.");
  }
  const result = travelTo(state, planetId);
  if (!result.ok) throw new ApiError(409, "travel_failed", result.message);
  return { body: { ok: true, currentPlanet: planetId } };
};

export const core = (account: AccountRecord, coreId: CoreId, now: number) => {
  if (!isCoreId(coreId)) throw new ApiError(404, "not_found", "Unknown core.");
  const def = CORE_BY_ID[coreId];
  const state = account.state;
  settleEnergy(state, now);
  if (state.cores.includes(coreId)) throw new ApiError(409, "already_owned", "Core already equipped.");
  if (state.cores.length >= MAX_CORES) throw new ApiError(422, "slots_full", "All core slots are full.");
  if (state.coins < def.cost) {
    throw new ApiError(422, "insufficient_coins", "Not enough Planet Coins.", false, {
      required: def.cost,
      available: state.coins,
    });
  }
  const before = state.coins;
  const result = buyCore(state, coreId);
  if (!result.ok) throw new ApiError(422, "core_failed", result.message);
  return {
    body: {
      ok: true,
      cores: [...state.cores],
      balance: { dust: state.dust, coins: state.coins },
    },
    ledgerCoins: state.coins - before,
  };
};

/* ------------------------------------------------------------------- ads */

export const claimAd = (account: AccountRecord, body: unknown, now: number, day: string) => {
  const ssvId =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).ssvId
      : undefined;
  if (typeof ssvId !== "string" || ssvId.length < 4 || ssvId.length > 128) {
    throw new ApiError(400, "invalid_request", "A verified ssvId is required.");
  }
  if (account.adDay !== day) {
    account.adDay = day;
    account.adCount = 0;
    account.adSsv = [];
  }
  if (account.adSsv.includes(ssvId)) {
    throw new ApiError(409, "ad_already_used", "That ad reward was already claimed.");
  }
  if (account.adCount >= AD_DAILY_CAP) {
    throw new ApiError(429, "daily_cap_reached", "Daily ad reward cap reached.");
  }
  account.adSsv.push(ssvId);
  account.adCount += 1;
  const reward = grantAdReward(account.state, now);
  const stats = playerStats(account.state);
  return {
    body: {
      ok: true,
      granted: { energyRefill: true, boostSeconds: reward.boostSeconds },
      energy: { current: Math.floor(account.state.energy), max: stats.maxEnergy },
      boostUntil: new Date(account.state.boostUntil).toISOString(),
    },
  };
};

/* ----------------------------------------------------------------- misc */

export const configView = () => ({
  version: 1,
  config: {
    planets: PLANETS.map((p) => ({
      id: p.id,
      radius: p.radius,
      cost: p.cost,
      firstBonus: p.firstBonus,
      baseHp: p.baseHp,
    })),
    upgrades: [UPGRADE_BY_ID.pickaxe, UPGRADE_BY_ID.drill, UPGRADE_BY_ID.battery].map((u) => ({
      id: u.id,
      max: u.max,
    })),
    cores: Object.values(CORE_BY_ID).map((c) => ({ id: c.id, cost: c.cost })),
    energy: { perDig: ENERGY_PER_DIG, max: maxEnergyFor({ pickaxe: 1, drill: 1, battery: 1 }) },
  },
});
