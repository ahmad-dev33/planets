# Dig Engine — AI-friendly game engine

Status: **Phase A foundation**. This is the in-repo engine for Dig the Planet. It exists
because the project needs something a human or an AI agent can fully understand in one
session.

## Why a custom engine

Searched for an existing "AI-friendly, minimal, one-session-readable" 3D web game engine
(GitHub API queries for AI-friendly/minimal TypeScript WebGL engines; DuckDuckGo web search
was blocked by a bot challenge). There are excellent general engines (Three.js, Babylon.js,
PlayCanvas, LittleJS), but they optimize for features and ecosystem size, not for being
fully legible to an agent in a single context window.

So Dig Engine is deliberately small and boring:

- **No magic.** No decorators, no ECS framework, no hidden globals, no reflection.
- **Plain data.** State is plain objects. You can log it, diff it, serialize it.
- **One file = one job.** Each module does one thing and fits on a screen.
- **Deterministic core.** Simulation is a pure-ish step over state + input; rendering is a
  separate read of that state.
- **Stable names.** Functions say what they do (`stepPlanet`, `raycastTile`, `drawScene`).
- **Zero required runtime deps.** The renderer uses the browser's WebGL2 API directly.
- **Works with the existing server.** The engine renders state; the authoritative server in
  `server/` still owns value-changing commands.

## Layout

```
src/engine/
  math.ts      vec3/mat4/quaternion helpers (small, explicit)
  types.ts     shared engine types (Camera, Mesh, TileInstance, Scene)
  loop.ts      requestAnimationFrame loop with dt cap
  input.ts     pointer/keyboard state, no event spaghetti
  raycast.ts   ray/sphere and ray/triangle picking
  webgl.ts     tiny WebGL2 compile/link/buffer helpers
  renderer.ts  draws the scene (planet tiles + atmosphere + stars)
  index.ts     public exports

src/game/
  planet3d.ts  builds the 3D planet scene from deterministic planet data
  camera.ts    orbit camera controller
```

The game (`src/main.ts`) owns rules and economy. The engine owns frame/update/draw/input.
Neither reaches into the other's internals except through plain function arguments.

## Core concepts

- **Scene**: `{ camera, planet, stars, lights }` — just data.
- **Planet mesh**: a cube-sphere of tile instances. Each tile has `key, x,y,z, normal, hp,
  dug, ore, color`. The key matches the server's tile identity.
- **Loop**: `startLoop({ update(dt), render(), fps })` — fixed-time friendly, dt-capped.
- **Input**: sampled each frame into a plain `InputState` (pointer, down, drag, wheel).
- **Picking**: screen point -> ray -> nearest undug tile. The game decides if the dig is
  legal; the engine only reports what was hit.

## What this is NOT

- Not a general-purpose engine. It only grows features Dig the Planet needs.
- Not a physics engine. Tile breaks are scripted animations.
- Not an ECS. There are < 10 kinds of things in this game; objects are clearer.

## How to work with it (for humans and agents)

1. Read this file, then `src/engine/types.ts`, then `src/engine/index.ts`.
2. To change how the planet looks: `src/engine/renderer.ts` and `src/game/planet3d.ts`.
3. To change controls: `src/game/camera.ts` and `src/engine/input.ts`.
4. To change game rules: `src/main.ts` / `src/state.ts` (never in the renderer).
5. Keep modules under ~300 lines. If one grows, split by responsibility.

## Phase A target (3D single-planet slice)

- Orbitable 3D cube-sphere planet (Verdant).
- Raycast pick + dig animation + shard burst.
- HUD parity with the 2D slice (energy, dust, progress, boost).
- Works in local mode and server mode (`?api=`) with the existing authoritative API.
- 60 fps target on a mid-range laptop/mobile.
