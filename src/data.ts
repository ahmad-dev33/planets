/**
 * Static game data. All game balance lives here so it can be tuned (or later
 * replaced by server-issued, signed config) without touching the engine.
 */

export type PlanetId = "verdant" | "crimson" | "crystal";
export type UpgradeId = "pickaxe" | "drill" | "battery";
export type CoreId = "iron" | "magma" | "void";

export interface PlanetColors {
  atmosphere: string;
  rim: string;
  layers: readonly [string, string, string, string];
  ore: string;
  spark: readonly [string, string, string];
}

export interface PlanetDef {
  id: PlanetId;
  name: string;
  tagline: string;
  description: string;
  /** Planet radius in grid cells. */
  radius: number;
  baseHp: number;
  hpPerRing: number;
  ringCap: number;
  oreChance: number;
  dustMin: number;
  dustMax: number;
  oreDust: number;
  cost: number;
  firstBonus: number;
  orb: readonly [string, string, string];
  colors: PlanetColors;
}

export const PLANETS: readonly PlanetDef[] = [
  {
    id: "verdant",
    name: "Verdant",
    tagline: "Gentle crust · starter world",
    description: "Moss, copper, and a warm core. The safest place to learn what a pickaxe feels like.",
    radius: 5.3,
    baseHp: 1,
    hpPerRing: 1,
    ringCap: 2,
    oreChance: 0.12,
    dustMin: 1,
    dustMax: 3,
    oreDust: 9,
    cost: 0,
    firstBonus: 0,
    orb: ["#d3fff2", "#58f5c0", "#0b5a4c"],
    colors: {
      atmosphere: "rgba(88, 245, 192, 0.22)",
      rim: "#9bffe4",
      layers: ["#6c7f48", "#7d6338", "#a85430", "#ffcf5c"],
      ore: "#8ff8ff",
      spark: ["#8ff8ff", "#d7fff8", "#ffcf5c"],
    },
  },
  {
    id: "crimson",
    name: "Crimson",
    tagline: "Heavy mantle · +2 first-clear coins",
    description: "Iron-heavy rock and a mantle that fights back. Your drill earns its keep here.",
    radius: 5.6,
    baseHp: 2,
    hpPerRing: 1,
    ringCap: 3,
    oreChance: 0.15,
    dustMin: 2,
    dustMax: 4,
    oreDust: 14,
    cost: 2,
    firstBonus: 2,
    orb: ["#ffd8c9", "#ff7a4d", "#60130c"],
    colors: {
      atmosphere: "rgba(255, 122, 77, 0.2)",
      rim: "#ffb493",
      layers: ["#6e3030", "#8f382b", "#ce5c2b", "#ffc558"],
      ore: "#ffd18a",
      spark: ["#ffd18a", "#ff8e5c", "#ffe7b0"],
    },
  },
  {
    id: "crystal",
    name: "Crystal",
    tagline: "Frozen core · +4 first-clear coins",
    description: "A shattered ice world with a core worth crossing the dark for. Bring a better rig.",
    radius: 5.9,
    baseHp: 3,
    hpPerRing: 1,
    ringCap: 3,
    oreChance: 0.18,
    dustMin: 3,
    dustMax: 5,
    oreDust: 22,
    cost: 6,
    firstBonus: 4,
    orb: ["#ecfbff", "#7ee7ff", "#16446c"],
    colors: {
      atmosphere: "rgba(126, 231, 255, 0.2)",
      rim: "#c4f6ff",
      layers: ["#36557f", "#477aae", "#5cc3e0", "#d8f7ff"],
      ore: "#e8fdff",
      spark: ["#e8fdff", "#7ee7ff", "#b8a6ff"],
    },
  },
];

export const PLANET_BY_ID: Record<PlanetId, PlanetDef> = {
  verdant: PLANETS[0]!,
  crimson: PLANETS[1]!,
  crystal: PLANETS[2]!,
};

export const DEFAULT_PLANET_ID: PlanetId = "verdant";

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  tint: string;
  tintBg: string;
  tintLine: string;
  max: number;
  /** Cost to move from `level` to `level + 1`. */
  cost: (level: number) => number;
}

export const UPGRADES: readonly UpgradeDef[] = [
  {
    id: "pickaxe",
    name: "Pickaxe",
    icon: "⛏",
    tint: "#58f5c0",
    tintBg: "rgba(88, 245, 192, 0.09)",
    tintLine: "rgba(88, 245, 192, 0.18)",
    max: 12,
    cost: (level) => Math.round(15 * Math.pow(1.58, Math.max(0, level - 1))),
  },
  {
    id: "drill",
    name: "Auto-drill",
    icon: "⚙",
    tint: "#ffcf5c",
    tintBg: "rgba(255, 207, 92, 0.08)",
    tintLine: "rgba(255, 207, 92, 0.18)",
    max: 10,
    cost: (level) => Math.round(40 * Math.pow(1.72, level)),
  },
  {
    id: "battery",
    name: "Battery",
    icon: "⚡",
    tint: "#78c8ff",
    tintBg: "rgba(120, 200, 255, 0.08)",
    tintLine: "rgba(120, 200, 255, 0.18)",
    max: 8,
    cost: (level) => Math.round(35 * Math.pow(1.8, level)),
  },
];

export const UPGRADE_BY_ID: Record<UpgradeId, UpgradeDef> = {
  pickaxe: UPGRADES[0]!,
  drill: UPGRADES[1]!,
  battery: UPGRADES[2]!,
};

export interface CoreEffects {
  tapDamage: number;
  autoSpeed: number;
  oreDust: number;
  allDamage: number;
}

export interface CoreDef {
  id: CoreId;
  name: string;
  icon: string;
  cost: number;
  description: string;
  orb: readonly [string, string];
  glow: string;
  effects: Partial<CoreEffects>;
}

export const CORES: readonly CoreDef[] = [
  {
    id: "iron",
    name: "Iron Core",
    icon: "⚙",
    cost: 2,
    description: "Forged from a dead world. +35% tap damage.",
    orb: ["#f1f6ff", "#7c91ad"],
    glow: "rgba(174, 196, 230, 0.32)",
    effects: { tapDamage: 0.35 },
  },
  {
    id: "magma",
    name: "Magma Core",
    icon: "◉",
    cost: 4,
    description: "A restless heart. +60% auto-drill speed.",
    orb: ["#ffd7a8", "#ff6b3d"],
    glow: "rgba(255, 107, 61, 0.36)",
    effects: { autoSpeed: 0.6 },
  },
  {
    id: "void",
    name: "Void Core",
    icon: "✦",
    cost: 6,
    description: "It hums between stars. +30% damage and +40% ore dust.",
    orb: ["#e6ddff", "#6c4dff"],
    glow: "rgba(140, 112, 255, 0.4)",
    effects: { allDamage: 0.3, oreDust: 0.4 },
  },
];

export const CORE_BY_ID: Record<CoreId, CoreDef> = {
  iron: CORES[0]!,
  magma: CORES[1]!,
  void: CORES[2]!,
};

export const BASE_ENERGY = 150;
export const ENERGY_PER_BATTERY = 30;
export const ENERGY_PER_DIG = 3;
export const ENERGY_REGEN_MS = 1_800;
export const AD_BOOST_MS = 120_000;
export const AD_BOOST_MAX_MS = 300_000;

/** Total tiles in a planet of the given radius (matches the field generator). */
export const tileCountForRadius = (radius: number): number => {
  const cap = Math.ceil(radius);
  let count = 0;
  for (let y = -cap; y <= cap; y += 1) {
    for (let x = -cap; x <= cap; x += 1) {
      if (Math.hypot(x, y) <= radius + 1e-9) count += 1;
    }
  }
  return count;
};

export const isPlanetId = (value: unknown): value is PlanetId =>
  value === "verdant" || value === "crimson" || value === "crystal";

export const isUpgradeId = (value: unknown): value is UpgradeId =>
  value === "pickaxe" || value === "drill" || value === "battery";

export const isCoreId = (value: unknown): value is CoreId =>
  value === "iron" || value === "magma" || value === "void";

export const tileKey = (x: number, y: number): string => `${x},${y}`;

export const parseTileKey = (key: string): { x: number; y: number } | null => {
  const match = /^(-?\d+),(-?\d+)$/.exec(key);
  if (!match) return null;
  const x = Number(match[1]);
  const y = Number(match[2]);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  return { x, y };
};
