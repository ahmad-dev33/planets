/**
 * Bridges the authoritative API views onto the client's `GameState`.
 *
 * The server's `/v1/me` view is intentionally compact (no per-tile data), so
 * hydration fetches the field for every unlocked planet to rebuild the dug set
 * and any accumulated per-tile damage. The client keeps rendering from the same
 * `GameState` shape; this module only maps server truth onto it.
 */

import { PLANETS, type PlanetId } from "./data";
import type { ApiClient, FieldView, MeView } from "./api";
import { createDefaultState, type GameState } from "./state";

export type DamageMap = Partial<Record<PlanetId, Record<string, number>>>;

/** Copy authoritative account/planet values from `/v1/me` onto local state. */
export const applyMe = (state: GameState, me: MeView): void => {
  state.dust = me.balances.dust;
  state.coins = me.balances.coins;
  state.upgrades = { ...me.upgrades };
  state.cores = [...me.cores];
  state.currentPlanet = me.currentPlanet;
  state.energy = me.energy.current;
  state.energyUpdatedAt = Date.now();
  state.boostUntil = me.boostUntil ? Date.parse(me.boostUntil) : 0;

  for (const def of PLANETS) {
    const view = me.planets[def.id];
    if (!view) continue;
    const progress = state.planets[def.id];
    progress.unlocked = view.unlocked;
    progress.expedition = view.expedition;
    progress.clears = view.clears;
    progress.firstClearDone = view.firstClear;
  }
};

/** Copy a field view (dug set + damage) onto local state. */
export const applyField = (
  state: GameState,
  damage: DamageMap,
  field: FieldView,
): void => {
  const progress = state.planets[field.planetId];
  progress.dug = [...field.dug];
  progress.expedition = field.expedition;
  damage[field.planetId] = { ...field.damage };
};

export interface Hydrated {
  state: GameState;
  damage: DamageMap;
}

/** Build a fully-populated `GameState` from the server. */
export const hydrate = async (api: ApiClient): Promise<Hydrated> => {
  const me = await api.me();
  const state = createDefaultState();
  applyMe(state, me);

  const damage: DamageMap = {};
  const unlocked = PLANETS.filter((def) => me.planets[def.id].unlocked);
  const fields = await Promise.all(unlocked.map((def) => api.field(def.id)));
  for (const field of fields) applyField(state, damage, field);

  return { state, damage };
};
