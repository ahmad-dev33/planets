import type { Vec3 } from "./math";

export interface Camera {
  /** Target the camera orbits around (planet center). */
  target: Vec3;
  /** Distance from target. */
  distance: number;
  /** Horizontal angle in radians. */
  yaw: number;
  /** Vertical angle in radians (clamped). */
  pitch: number;
  /** Vertical field of view in radians. */
  fov: number;
  near: number;
  far: number;
}

export interface Tile3D {
  key: string;
  gridX: number;
  gridY: number;
  /** Unit-sphere position (center of tile). */
  normal: Vec3;
  /** World position at planet radius. */
  position: Vec3;
  /** 0..1 distance from center in grid terms (0=core, 1=surface). */
  depth: number;
  dist: number;
  hp: number;
  maxHp: number;
  dug: boolean;
  ore: boolean;
  dust: number;
  /** Base display color (rgb 0..1). */
  color: [number, number, number];
  /** Visual scale 0..1 (animated when breaking). */
  scale: number;
}

export interface Planet3D {
  id: string;
  radius: number;
  tiles: Tile3D[];
  byKey: Map<string, Tile3D>;
  /** Planet rotation in radians (visual spin). */
  rotation: number;
}

export interface InputState {
  pointerX: number;
  pointerY: number;
  pointerDown: boolean;
  /** Pointer moved while down this frame. */
  dragging: boolean;
  dragDx: number;
  dragDy: number;
  wheelDelta: number;
  clicked: boolean;
}

export interface PickHit {
  tile: Tile3D;
  distance: number;
}