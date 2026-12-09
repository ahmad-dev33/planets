/**
 * Planet geometry + tile generation. Pure and deterministic: the same planet,
 * expedition and radius always produce the same field, so a reload (or, later, a
 * server) can rebuild it from a seed without storing every tile.
 */

import { tileKey, type PlanetDef } from "./data";

export interface PlanetTile {
  x: number;
  y: number;
  key: string;
  /** Distance from the planet centre in cells (0 = core). */
  dist: number;
  /** 0 at the surface, 1 at the core. */
  depth: number;
  hp: number;
  maxHp: number;
  ore: boolean;
  dust: number;
  shade: number;
  dug: boolean;
}

export interface PlanetField {
  def: PlanetDef;
  expedition: number;
  hardness: number;
  tiles: PlanetTile[];
  byKey: Map<string, PlanetTile>;
  total: number;
}

export interface ProgressSnapshot {
  pct: number;
  dug: number;
  total: number;
  /** True when the centre tile itself has been excavated. */
  core: boolean;
  /** True when every tile has been excavated. */
  complete: boolean;
  label: string;
}

export const hardnessFor = (expedition: number): number =>
  1 + Math.max(0, expedition - 1) * 0.18;

/** Small deterministic PRNG (mulberry32). */
const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const hashSeed = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export const createPlanetField = (def: PlanetDef, expedition: number): PlanetField => {
  const hardness = hardnessFor(expedition);
  const rng = mulberry32(hashSeed(`${def.id}:${expedition}:v1`));
  const cap = Math.ceil(def.radius);
  const tiles: PlanetTile[] = [];

  for (let y = -cap; y <= cap; y += 1) {
    for (let x = -cap; x <= cap; x += 1) {
      const dist = Math.hypot(x, y);
      if (dist > def.radius + 1e-9) continue;

      const depth = Math.min(1, Math.max(0, (def.radius - dist) / def.radius));
      const hp = Math.max(
        1,
        Math.round((def.baseHp + depth * def.hpPerRing * 3) * hardness),
      );
      const ore = rng() < def.oreChance;
      const dust = ore
        ? def.oreDust
        : def.dustMin + Math.floor(rng() * (def.dustMax - def.dustMin + 1));

      tiles.push({
        x,
        y,
        key: tileKey(x, y),
        dist,
        depth,
        hp,
        maxHp: hp,
        ore,
        dust,
        shade: rng(),
        dug: false,
      });
    }
  }

  // Outer tiles first so the core is painted last (and reads as "deepest").
  tiles.sort((a, b) => b.dist - a.dist || a.x - b.x || a.y - b.y);

  return {
    def,
    expedition,
    hardness,
    tiles,
    byKey: new Map(tiles.map((tile) => [tile.key, tile])),
    total: tiles.length,
  };
};

export const applyDugKeys = (field: PlanetField, keys: Iterable<string>): void => {
  for (const key of keys) {
    const tile = field.byKey.get(key);
    if (tile) tile.dug = true;
  }
};

/** Outer crust tiles can always be entered; everything else needs a dug neighbour. */
export const isSurfaceTile = (field: PlanetField, tile: PlanetTile): boolean =>
  tile.dist >= field.def.radius - 1.15;

export const isFrontier = (field: PlanetField, tile: PlanetTile): boolean => {
  if (tile.dug) return false;
  if (isSurfaceTile(field, tile)) return true;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const neighbour = field.byKey.get(tileKey(tile.x + dx, tile.y + dy));
      if (neighbour?.dug) return true;
    }
  }
  return false;
};

export const depthLabel = (pct: number): string => {
  if (pct >= 100) return "Core";
  if (pct >= 82) return "Outer core";
  if (pct >= 58) return "Mantle";
  if (pct >= 30) return "Crust";
  return "Surface";
};

export const progressOf = (field: PlanetField): ProgressSnapshot => {
  let dug = 0;
  let deepest = 0;
  let core = false;
  for (const tile of field.tiles) {
    if (!tile.dug) continue;
    dug += 1;
    if (tile.key === "0,0") core = true;
    const depth = field.def.radius - tile.dist;
    if (depth > deepest) deepest = depth;
  }
  const complete = dug >= field.total;
  const pct = complete ? 100 : Math.min(99, Math.floor((dug / field.total) * 100));
  const depthPct = complete
    ? 100
    : Math.round((deepest / field.def.radius) * 100);
  return {
    pct,
    dug,
    total: field.total,
    core,
    complete,
    label: depthLabel(depthPct),
  };
};

/**
 * Auto-drill tidies the excavation: it prefers frontier tiles with the most dug
 * neighbours (a smooth, satisfying edge) and breaks ties toward the surface.
 */
export const pickAutoTarget = (field: PlanetField): PlanetTile | null => {
  let best: PlanetTile | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const tile of field.tiles) {
    if (!isFrontier(field, tile)) continue;
    let neighbours = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        if (field.byKey.get(`${tile.x + dx},${tile.y + dy}`)?.dug) neighbours += 1;
      }
    }
    const score = neighbours * 10 + tile.dist + tile.shade * 0.1;
    if (score > bestScore || (score === bestScore && best !== null && tile.key < best.key)) {
      best = tile;
      bestScore = score;
    }
  }
  return best;
};
