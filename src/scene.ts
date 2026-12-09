/**
 * Canvas 2D renderer + input for the dig field.
 *
 * The scene is deliberately "dumb" about the economy: it asks the host to
 * spend energy, reports cleared tiles, and paints. All rewards and persistence
 * live in main.ts / state.ts, which is where a server-authoritative version
 * would take over.
 */

import {
  applyDugKeys,
  isFrontier,
  pickAutoTarget,
  progressOf,
  type PlanetField,
  type PlanetTile,
  type ProgressSnapshot,
} from "./planet";

export interface SceneHooks {
  getDamage(): number;
  /** Returns false when the swing is not paid for (e.g. out of energy). */
  requestDig(tile: PlanetTile): boolean;
  /**
   * Optional gate for idle auto-drill. When present and it returns false the
   * swing is skipped (used by the authoritative mode to charge energy).
   */
  requestAutoDig?(tile: PlanetTile): boolean;
  onEnergyEmpty(): void;
  onBlocked(): void;
  /** Called after a tile is cleared; returns the Stardust granted. */
  onTileCleared(tile: PlanetTile): number;
  onPlanetCleared(): void;
  playHit(ore: boolean): void;
  playBreak(ore: boolean): void;
  isBoosted(): boolean;
}

interface Palette {
  base: string;
  frontier: string;
  edge: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface Floater {
  x: number;
  y: number;
  life: number;
  text: string;
  color: string;
}

interface Star {
  nx: number;
  ny: number;
  size: number;
  phase: number;
  speed: number;
  alpha: number;
}

const TAU = Math.PI * 2;

const parseHex = (hex: string): [number, number, number] => {
  let value = hex.replace("#", "");
  if (value.length === 3) {
    value = value
      .split("")
      .map((char) => char + char)
      .join("");
  }
  const numeric = Number.parseInt(value, 16);
  if (!Number.isFinite(numeric)) return [255, 255, 255];
  return [(numeric >> 16) & 255, (numeric >> 8) & 255, numeric & 255];
};

const toHex = (r: number, g: number, b: number): string => {
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return `#${((1 << 24) | (clamp(r) << 16) | (clamp(g) << 8) | clamp(b)).toString(16).slice(1)}`;
};

const mixHex = (a: string, b: string, t: number): string => {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return toHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
};

const scaleHex = (hex: string, factor: number): string => {
  const [r, g, b] = parseHex(hex);
  return toHex(r * factor, g * factor, b * factor);
};

const sampleGradient = (stops: readonly string[], t: number): string => {
  const clamped = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const index = Math.floor(clamped);
  const from = stops[index] ?? stops[0] ?? "#888888";
  const to = stops[index + 1] ?? from;
  return mixHex(from, to, clamped - index);
};

const roundRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void => {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
};

export class PlanetScene {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly stars: Star[];

  private field: PlanetField | null = null;
  private palette = new Map<string, Palette>();

  private width = 0;
  private height = 0;
  private dpr = 1;
  private cx = 0;
  private cy = 0;
  private cell = 24;
  private planetRadius = 100;

  private hoverKey: string | null = null;
  private particles: Particle[] = [];
  private floaters: Floater[] = [];
  private shake = 0;
  private shakeX = 0;
  private shakeY = 0;
  private locked = false;

  private time = 0;
  private lastFrame = 0;
  private raf = 0;
  private observer: ResizeObserver | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hooks: SceneHooks,
  ) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D is not available in this browser.");
    this.ctx = ctx;

    const rng = (() => {
      let seed = 0x9e3779b9;
      return () => {
        seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
        return seed / 4_294_967_296;
      };
    })();
    this.stars = Array.from({ length: 120 }, () => ({
      nx: rng(),
      ny: rng(),
      size: 0.6 + rng() * 1.7,
      phase: rng() * TAU,
      speed: 0.4 + rng() * 1.4,
      alpha: 0.16 + rng() * 0.6,
    }));

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("contextmenu", this.onContextMenu);

    if (typeof ResizeObserver !== "undefined") {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(canvas);
    }
    window.addEventListener("resize", this.resize);

    this.resize();
    this.raf = window.requestAnimationFrame(this.render);
  }

  /* ------------------------------------------------------------- public API */

  setField(field: PlanetField, dugKeys: Iterable<string>): void {
    this.field = field;
    for (const tile of field.tiles) tile.dug = false;
    applyDugKeys(field, dugKeys);
    this.buildPalette(field);
    this.particles = [];
    this.floaters = [];
    this.hoverKey = null;
    this.shake = 0;
    this.locked = false;
    this.resize();
  }

  setLocked(value: boolean): void {
    this.locked = value;
  }

  progress(): ProgressSnapshot {
    if (!this.field) {
      return { pct: 0, dug: 0, total: 0, core: false, complete: false, label: "Surface" };
    }
    return progressOf(this.field);
  }

  /** Idle auto-drill tick. Returns true when a tile was struck. */
  autoDig(damage: number): boolean {
    if (!this.field || this.locked) return false;
    const target = pickAutoTarget(this.field);
    if (!target) return false;
    if (this.hooks.requestAutoDig && !this.hooks.requestAutoDig(target)) return false;
    this.applyDamage(target, Math.max(1, damage), false);
    return true;
  }

  /** QA helper: perform a manual swing on a specific grid tile. */
  digTile(x: number, y: number): boolean {
    if (!this.field || this.locked) return false;
    const tile = this.field.byKey.get(`${x},${y}`);
    if (!tile) return false;
    return this.dig(tile);
  }

  destroy(): void {
    window.cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    window.removeEventListener("resize", this.resize);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
  }

  /* --------------------------------------------------------------- layout */

  private resize = (): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width));
    this.height = Math.max(1, Math.round(rect.height));
    this.dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.layout();
  };

  private layout(): void {
    const radius = this.field?.def.radius ?? 5.5;
    const min = Math.min(this.width, this.height);
    this.cell = Math.max(10, (min * 0.9) / (2 * radius + 1.5));
    this.cx = this.width / 2;
    this.cy = this.height / 2;
    this.planetRadius = (radius + 0.5) * this.cell;
  }

  private buildPalette(field: PlanetField): void {
    this.palette.clear();
    const layers = field.def.colors.layers;
    for (const tile of field.tiles) {
      const rock = sampleGradient(layers, tile.depth);
      const jitter = 0.9 + tile.shade * 0.18;
      this.palette.set(tile.key, {
        base: scaleHex(rock, jitter * 0.82),
        frontier: scaleHex(mixHex(rock, "#ffffff", 0.1), jitter * 1.02),
        edge: scaleHex(rock, jitter * 0.42),
      });
    }
  }

  /* ---------------------------------------------------------------- input */

  private onContextMenu = (event: Event): void => {
    event.preventDefault();
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    const tile = this.tileAt(event.clientX, event.clientY);
    if (!tile) return;
    event.preventDefault();
    this.hoverKey = tile.key;
    this.dig(tile);
  };

  private onPointerMove = (event: PointerEvent): void => {
    const tile = this.tileAt(event.clientX, event.clientY);
    this.hoverKey = tile?.key ?? null;
  };

  private onPointerLeave = (): void => {
    this.hoverKey = null;
  };

  private tileAt(clientX: number, clientY: number): PlanetTile | null {
    if (!this.field) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left - this.cx;
    const y = clientY - rect.top - this.cy;
    const gx = Math.round(x / this.cell);
    const gy = Math.round(y / this.cell);
    return this.field.byKey.get(`${gx},${gy}`) ?? null;
  }

  private dig(tile: PlanetTile): boolean {
    if (!this.field || this.locked || tile.dug) return false;
    if (!isFrontier(this.field, tile)) {
      this.hooks.onBlocked();
      return false;
    }
    if (!this.hooks.requestDig(tile)) {
      this.hooks.onEnergyEmpty();
      return false;
    }
    this.applyDamage(tile, Math.max(1, this.hooks.getDamage()), true);
    return true;
  }

  private applyDamage(tile: PlanetTile, damage: number, manual: boolean): void {
    tile.hp -= damage;
    this.shake = Math.min(8, this.shake + (manual ? 1.8 : 0.9));

    const px = this.cx + tile.x * this.cell;
    const py = this.cy + tile.y * this.cell;
    const colors = this.field?.def.colors.spark ?? ["#ffffff", "#58f5c0", "#ffcf5c"];
    this.spawnParticles(px, py, manual ? 7 : 3, colors, manual ? 1 : 0.6);

    if (tile.hp > 0) {
      this.hooks.playHit(tile.ore);
      return;
    }

    tile.dug = true;
    const gained = this.hooks.onTileCleared(tile);
    this.hooks.playBreak(tile.ore);
    this.spawnParticles(px, py, 18, colors, 1.5);
    this.floaters.push({
      x: px,
      y: py - this.cell * 0.35,
      life: 1,
      text: `+${gained} ✦`,
      color: tile.ore ? "#ffe6a3" : "#a8ffe2",
    });

    const snapshot = this.field ? progressOf(this.field) : null;
    if (snapshot?.complete) {
      this.locked = true;
      this.hooks.onPlanetCleared();
    }
  }

  private spawnParticles(
    x: number,
    y: number,
    count: number,
    colors: readonly string[],
    power: number,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * TAU;
      const speed = (40 + Math.random() * 150) * power;
      this.particles.push({
        x: x + (Math.random() - 0.5) * this.cell * 0.5,
        y: y + (Math.random() - 0.5) * this.cell * 0.5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        life: 0.45 + Math.random() * 0.5,
        maxLife: 0.95,
        size: 1 + Math.random() * 2.6,
        color: colors[Math.floor(Math.random() * colors.length)] ?? "#ffffff",
      });
    }
    if (this.particles.length > 260) {
      this.particles.splice(0, this.particles.length - 260);
    }
  }

  /* --------------------------------------------------------------- render */

  private render = (timestamp: number): void => {
    this.raf = window.requestAnimationFrame(this.render);
    if (!this.lastFrame) this.lastFrame = timestamp;
    const dt = Math.min(0.05, (timestamp - this.lastFrame) / 1000);
    this.lastFrame = timestamp;
    this.time += dt;

    this.updateEffects(dt);
    this.draw();
  };

  private updateEffects(dt: number): void {
    for (const particle of this.particles) {
      particle.life -= dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 260 * dt;
      particle.vx *= 0.985;
    }
    this.particles = this.particles.filter((particle) => particle.life > 0);

    for (const floater of this.floaters) {
      floater.life -= dt;
      floater.y -= 30 * dt;
    }
    this.floaters = this.floaters.filter((floater) => floater.life > 0);

    this.shake = Math.max(0, this.shake - dt * 16);
    this.shakeX = (Math.random() * 2 - 1) * this.shake;
    this.shakeY = (Math.random() * 2 - 1) * this.shake;
  }

  private draw(): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawSpace();

    if (!this.field) return;
    const field = this.field;
    const def = field.def;
    const progress = progressOf(field);

    ctx.save();
    ctx.translate(this.shakeX, this.shakeY);

    // Atmosphere.
    const glow = ctx.createRadialGradient(
      this.cx,
      this.cy,
      this.planetRadius * 0.55,
      this.cx,
      this.cy,
      this.planetRadius * 1.65,
    );
    glow.addColorStop(0, def.colors.atmosphere);
    glow.addColorStop(0.55, def.colors.atmosphere);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, this.planetRadius * 1.65, 0, TAU);
    ctx.fill();

    // Orbital ring.
    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.rotate(-0.32);
    ctx.scale(1, 0.36);
    ctx.beginPath();
    ctx.arc(0, 0, this.planetRadius * 1.28, 0, TAU);
    ctx.restore();
    ctx.strokeStyle = "rgba(151, 190, 255, 0.13)";
    ctx.lineWidth = Math.max(1, this.cell * 0.08);
    ctx.stroke();

    // Planet body + strata (visible through dug holes).
    ctx.save();
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, this.planetRadius, 0, TAU);
    ctx.clip();

    const body = ctx.createRadialGradient(
      this.cx - this.planetRadius * 0.18,
      this.cy - this.planetRadius * 0.22,
      this.planetRadius * 0.04,
      this.cx,
      this.cy,
      this.planetRadius,
    );
    body.addColorStop(0, scaleHex(def.colors.layers[3], 0.62));
    body.addColorStop(0.34, scaleHex(def.colors.layers[2], 0.5));
    body.addColorStop(0.66, scaleHex(def.colors.layers[1], 0.42));
    body.addColorStop(0.9, scaleHex(def.colors.layers[0], 0.34));
    body.addColorStop(1, "rgba(3, 6, 12, 0.96)");
    ctx.fillStyle = body;
    ctx.fillRect(
      this.cx - this.planetRadius,
      this.cy - this.planetRadius,
      this.planetRadius * 2,
      this.planetRadius * 2,
    );

    // Faint strata arcs.
    for (let i = 0; i < 3; i += 1) {
      ctx.beginPath();
      ctx.arc(
        this.cx,
        this.cy,
        this.planetRadius * (0.3 + i * 0.22),
        this.time * 0.03 + i,
        this.time * 0.03 + i + 2.1,
      );
      ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
      ctx.lineWidth = Math.max(1, this.cell * 0.12);
      ctx.stroke();
    }

    // Core heat grows as the player approaches the centre.
    const heat = 0.3 + (progress.pct / 100) * 0.7;
    const pulse = 0.86 + Math.sin(this.time * 1.8) * 0.14;
    const coreRadius = this.cell * (1.2 + heat * 1.9) * pulse;
    const core = ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, coreRadius);
    core.addColorStop(0, `rgba(255, 250, 224, ${0.5 + heat * 0.45})`);
    core.addColorStop(0.3, `rgba(255, 207, 92, ${0.28 + heat * 0.3})`);
    core.addColorStop(0.7, "rgba(255, 110, 40, 0.12)");
    core.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, coreRadius, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Tiles, outer ring first.
    const boosted = this.hooks.isBoosted();
    for (const tile of field.tiles) {
      if (tile.dug) continue;
      this.drawTile(tile, isFrontier(field, tile), boosted);
    }

    // Rim + highlight.
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, this.planetRadius, 0, TAU);
    ctx.strokeStyle = "rgba(5, 9, 16, 0.55)";
    ctx.lineWidth = Math.max(1, this.cell * 0.16);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(
      this.cx,
      this.cy,
      this.planetRadius,
      Math.PI * 1.05,
      Math.PI * 1.62,
    );
    ctx.strokeStyle = def.colors.rim;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = Math.max(1, this.cell * 0.1);
    ctx.stroke();
    ctx.globalAlpha = 1;

    this.drawEffects();
    ctx.restore();
  }

  private drawSpace(): void {
    const { ctx } = this;
    ctx.fillStyle = "#05070f";
    ctx.fillRect(0, 0, this.width, this.height);

    const tint = this.field?.def.colors.atmosphere ?? "rgba(88, 245, 192, 0.18)";
    const nebula = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.42,
      0,
      this.width * 0.5,
      this.height * 0.42,
      Math.max(this.width, this.height) * 0.72,
    );
    nebula.addColorStop(0, tint);
    nebula.addColorStop(0.55, "rgba(5, 9, 18, 0.35)");
    nebula.addColorStop(1, "rgba(5, 7, 15, 0)");
    ctx.fillStyle = nebula;
    ctx.fillRect(0, 0, this.width, this.height);

    for (const star of this.stars) {
      const alpha = star.alpha * (0.6 + 0.4 * Math.sin(this.time * star.speed + star.phase));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#dceaff";
      const x = star.nx * this.width;
      const y = star.ny * this.height;
      ctx.fillRect(x, y, star.size, star.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawTile(tile: PlanetTile, frontier: boolean, boosted: boolean): void {
    const { ctx } = this;
    const palette = this.palette.get(tile.key);
    if (!palette) return;

    const px = this.cx + tile.x * this.cell;
    const py = this.cy + tile.y * this.cell;
    const half = this.cell * 0.5 - this.cell * 0.05;
    const size = half * 2;
    const radius = Math.max(2, this.cell * 0.18);
    const x = px - half;
    const y = py - half;

    if (frontier) {
      const glowPulse = 0.13 + 0.1 * Math.sin(this.time * 2.6 + (tile.x + tile.y) * 0.7);
      const halo = boosted ? `rgba(255, 207, 92, ${glowPulse + 0.04})` : `rgba(88, 245, 192, ${glowPulse})`;
      ctx.fillStyle = halo;
      roundRect(ctx, x - this.cell * 0.07, y - this.cell * 0.07, size + this.cell * 0.14, size + this.cell * 0.14, radius + 3);
      ctx.fill();
    }

    roundRect(ctx, x, y, size, size, radius);
    ctx.fillStyle = frontier ? palette.frontier : palette.base;
    ctx.fill();
    ctx.strokeStyle = frontier ? palette.edge : "rgba(4, 8, 14, 0.4)";
    ctx.lineWidth = Math.max(1, this.cell * 0.045);
    ctx.stroke();

    // Top light.
    ctx.beginPath();
    ctx.moveTo(x + radius, y + ctx.lineWidth);
    ctx.lineTo(x + size - radius, y + ctx.lineWidth);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.stroke();

    // Damage cracks.
    const damage = 1 - tile.hp / tile.maxHp;
    if (damage > 0.02) {
      const angle = tile.shade * TAU;
      ctx.strokeStyle = `rgba(3, 6, 11, ${0.28 + damage * 0.55})`;
      ctx.lineWidth = Math.max(1, this.cell * 0.045);
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(angle) * half * 0.1, py + Math.sin(angle) * half * 0.1);
      ctx.lineTo(px + Math.cos(angle + 0.5) * half * 0.5, py + Math.sin(angle + 0.5) * half * 0.5);
      ctx.lineTo(px + Math.cos(angle + 0.2) * half * 0.86, py + Math.sin(angle + 0.2) * half * 0.86);
      if (damage > 0.45) {
        ctx.moveTo(px + Math.cos(angle + 2.4) * half * 0.2, py + Math.sin(angle + 2.4) * half * 0.2);
        ctx.lineTo(px + Math.cos(angle + 2.9) * half * 0.7, py + Math.sin(angle + 2.9) * half * 0.7);
      }
      ctx.stroke();
    }

    // Ore crystal.
    if (tile.ore) {
      const crystal = Math.max(2.2, this.cell * 0.12);
      ctx.beginPath();
      ctx.moveTo(px, py - crystal * 1.4);
      ctx.lineTo(px + crystal, py);
      ctx.lineTo(px, py + crystal * 1.4);
      ctx.lineTo(px - crystal, py);
      ctx.closePath();
      ctx.fillStyle = this.field?.def.colors.ore ?? "#ffffff";
      ctx.globalAlpha = frontier ? 0.98 : 0.52;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    if (frontier) {
      const pulse = 0.36 + 0.26 * Math.sin(this.time * 3 + (tile.x - tile.y) * 0.8);
      roundRect(ctx, x, y, size, size, radius);
      ctx.strokeStyle = boosted ? `rgba(255, 224, 150, ${pulse + 0.16})` : `rgba(168, 255, 226, ${pulse})`;
      ctx.lineWidth = Math.max(1.1, this.cell * 0.06);
      ctx.stroke();
    }

    if (this.hoverKey === tile.key) {
      roundRect(ctx, x - 2, y - 2, size + 4, size + 4, radius + 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  private drawEffects(): void {
    const { ctx } = this;

    for (const particle of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, particle.life / particle.maxLife));
      ctx.fillStyle = particle.color;
      ctx.fillRect(
        particle.x - particle.size / 2,
        particle.y - particle.size / 2,
        particle.size,
        particle.size,
      );
    }
    ctx.globalAlpha = 1;

    const font = Math.max(11, Math.round(this.cell * 0.38));
    ctx.font = `700 ${font}px "Cascadia Mono", "SFMono-Regular", Consolas, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const floater of this.floaters) {
      ctx.globalAlpha = Math.max(0, Math.min(1, floater.life));
      ctx.fillStyle = floater.color;
      ctx.fillText(floater.text, floater.x, floater.y);
    }
    ctx.globalAlpha = 1;
  }
}
