# Dig the Planet: Galaxy — 3D Social Mining

Status: **design proposal** (Phase 2). The current build is the 2D prototype + authoritative
server described in `ARCHITECTURE.md`. This document defines where we go next.

## 1. One-line pitch

Crack open fully 3D worlds with friends, travel a living galaxy, and race rivals to
claim its rarest cores — play free, look incredible, and earn things that actually
mean something.

## 2. Design pillars

1. **Worlds you can break.** A planet is a real 3D sphere of destructible tiles, not a
   flat grid. Digging should feel physical: cracks, shards, a glowing core.
2. **A galaxy worth crossing.** Planets are destinations with personality, danger, and
   loot. Travel is a visible, satisfying transition, not a menu.
3. **Solo, crew, or contested.** One player can clear a small world; big worlds need a
   crew; the juiciest cores are contested and opt-in.
4. **Surprise is a mechanic.** Rogue planets, wormholes, vaults, meteor events, and hidden
   lore keep the loop from becoming a spreadsheet.
5. **Scarcity is sacred.** The economy is designed so coins are not printed into oblivion.
   Scarcity is what makes earning feel good and spending feel worth it.

## 3. The 3D planet

### Rendering
- **Three.js** (WebGL2) as the renderer, added as the one runtime dependency.
  - Rationale: fastest path to a good-looking, mobile-friendly 3D result; mature
    raycasting, instancing, and post-processing.
  - Alternative considered: raw WebGL (more control, far more work), Babylon.js (heavier).
- **Cube-sphere geometry**: six subdivided faces projected onto a sphere. Each tile is a
  quad/hex cell with a stable key, so the existing deterministic field and server dug-set
  map cleanly onto 3D.
- **InstancedMesh** for tiles: one draw call per planet, per-instance color/scale/emissive.
  Target ≤ 3,000 visible tiles, 60 fps on a mid mobile device.
- **Layers per tile**: rock skin, ore veins (emissive), depth tint. Atmosphere via a
  fresnel shell shader; the core is a separate emissive sphere revealed as tiles fall away.

### Digging feel
- Raycast pointer → tile. Server validates frontier and energy, returns the hit and the
  resulting tile state; the client plays the animation optimistically.
- On hit: crack decal + dust burst + screen shake. On break: tile instance scales to zero,
  shards fly along the surface normal, ore pops as a collectible that flies to the HUD.
- Charged / crew combos: synchronized hits trigger a "super-drill" shockwave that damages a
  ring of tiles. This is the co-op dopamine moment.

### Camera
- Orbit + pinch zoom while landed. "Dive" transition from orbit to surface. Completing a
  planet pulls the camera out to a cracked, glowing shell before the reward screen.

## 4. The galaxy

- A **procedural node graph** of star systems; each planet is a node with biome, hardness,
  risk, and reward.
- **Galaxy map**: instanced starfield, orbit lines, planet badges (locked / charted /
  contested). Click a planet to inspect, then travel.
- **Travel**: a warp animation along a curved arc with a fuel cost. Wormholes skip distance
  at a risk; some appear only during events.
- **Living state**: planets can be "rich" (double ore window), "unstable" (harder, better
  loot), or "contested" (PvP enabled). The map changes every season so it never goes stale.

## 5. Online play

Two social modes, both server-authoritative.

### 5.1 Co-op expedition (help each other and split)
- A **shared planet**: the server owns one tile map and one HP pool per room.
- Up to N players join a crew room. Everyone's damage counts toward a **contribution
  ledger**.
- On clear, loot is split as: **base share for everyone** + **proportional share by
  contribution** + **crew completion bonus**. A floor guarantees a casual helper still
  earns something, so helping is never wasted.
- Crew combos: hits within a short window stack a shared charge; releasing it fires a
  super-drill. Encourages coordination, not just raw power.
- Anti-leech: contribution is measured by server-validated damage and energy spent, not by
  presence.

### 5.2 Contested core (fight alone for a point)
- Certain cores are **opt-in contested nodes** with a capture meter.
- Players or crews race to fill the meter. You can **steal** progress from a rival at a
  capped rate, so a fight is possible but not a grief-fest.
- Winner takes the node reward and a seasonal ranking point; everyone else keeps a partial
  payout. Opt-in only, with matchmaking by power band.
- Anti-grief: diminishing steals, respawn shields, and a "no repeated target" rule.

### 5.3 Social layer
- **Crews (guilds)**: shared chat, crew hall, cosmetic banner, weekly crew goals.
- **Pings & emotes** on the planet surface; spectate a friend's expedition.
- **Help actions**: send a small energy gift on a cooldown. Cheap generosity, big retention.

## 6. Fun and surprises

- **Anomalies**: rogue planets that appear for 24h, treasure vaults hidden under specific
  tiles, ancient cores with lore fragments.
- **Events**: meteor showers (temporary ore), gold rushes (short double-loot windows),
  boss worlds that require a crew.
- **Secrets**: a small chance any tile hides a relic, a shortcut wormhole, or a cosmetic
  blueprint. Enough rarity to make "one more tile" tempting, never required.
- **Seasonal galaxy**: the map reshuffles each season; cosmetics and account progression
  persist, so a reset feels like a fresh expedition, not a wipe.

## 7. Technical architecture (evolution of today's server)

- **Keep the HTTP economy API** (`/v1/*`, idempotent commands, server-computed damage) as
  the source of truth for all value changes.
- **Add a WebSocket gateway** for real-time:
  - presence, room join/leave, chat, pings;
  - tile-hit broadcasts and shared-planet tick (10–20 Hz, event-based);
  - client prediction + server reconciliation, same pattern already used for digs.
- **Rooms / interest management** per planet instance; shard a hot planet across workers.
- **Persistence**: PostgreSQL (schema already drafted in `server/schema.sql`) + Redis for
  presence, room state, and pub/sub between workers.
- **Anti-cheat**: server recomputes damage, energy, frontier, and contribution. Clients only
  send intents. Rate limits and idempotency keys stay.
- **Scaling path**: one box → managed WS + Redis → regional shards.

## 8. Phased build plan

| Phase | Deliverable | Exit criteria |
| --- | --- | --- |
| A | 3D single-planet slice (Three.js) | Orbit, dig a tile, break it, HUD parity, 60 fps, server mode works |
| B | Galaxy map + travel + multiple 3D planets | Persisted travel, fuel cost, reload hydration |
| C | Co-op rooms + contribution split | Two clients clear one shared planet, both paid correctly |
| D | Contested core + matchmaking | Opt-in PvP point with fair payouts |
| E | Economy hardening + cosmetics + battle pass | Sinks beat faucets; premium currency non-redeemable |
| F | On-chain cosmetics (optional) + compliance | Base L2 NFTs, burns, legal review signed off |

Phase A is the next concrete build and reuses the existing deterministic field + server,
so the economy and anti-cheat work carries over unchanged.
