// Physics settings and debris (pure). Broken things turn into their pre-split pieces taken from a fixed pool (NFR-02);
// a piece lives for the quality level's debris time, then shrinks away. Quality changes only how long pieces stay and
// how many show at once, never whether something breaks (AGENTS.md: performance is handled by looks first).
// Numbers: data/physics.json and data/quality.json.
import type { Vec3 } from './geom';

export interface PhysicsConfig {
  gravity: number; stepHz: number; maxSubSteps: number;
  friction: number; restitution: number; linearDamping: number; angularDamping: number;
  /** Pieces fly out from the break: outward speed, extra up speed, share of the object's own velocity, spin. */
  burst: { speed: number; up: number; inherit: number; spin: number };
  /** Size of the piece pool (the most any quality level shows at once). */
  piecePool: number;
  /** Seconds a piece shrinks away at the end of its life. */
  pieceShrinkSeconds: number;
  /** Seconds after a throw or a spawn in which impacts do not break (the hand release is not an impact). */
  breakGraceSeconds: number;
}

/** Piece scale for its age: full size, then shrinking to 0 over the last `shrink` seconds of `life`. */
export function pieceScale(age: number, life: number, shrink: number): number {
  if (age >= life) return 0;
  const left = life - age;
  return left >= shrink ? 1 : left / shrink;
}

/** Slot for a new piece: a free one, otherwise the oldest live one (it vanishes early). `limit` caps how many slots
 *  are in use (the quality level's piece count); slots beyond it are not used. */
export function pieceSlot(active: Uint8Array, age: Float32Array, limit: number): number {
  const n = Math.min(limit, active.length);
  let oldest = 0, oldestAge = -1;
  for (let i = 0; i < n; i++) {
    if (active[i] === 0) return i;
    if (age[i] > oldestAge) { oldestAge = age[i]; oldest = i; }
  }
  return oldest;
}

/** Launch velocity of one piece: outward from the object's centre along `offset` (already rotated into the world),
 *  plus up speed and part of the object's velocity before the impact. */
export function burstVelocity(offset: Vec3, objectVelocity: Vec3, cfg: PhysicsConfig, out: Vec3): Vec3 {
  const d = Math.hypot(offset.x, offset.y, offset.z), b = cfg.burst;
  const ox = d > 1e-6 ? offset.x / d : 0, oy = d > 1e-6 ? offset.y / d : 0, oz = d > 1e-6 ? offset.z / d : 0;
  out.x = objectVelocity.x * b.inherit + ox * b.speed;
  out.y = objectVelocity.y * b.inherit + oy * b.speed + b.up;
  out.z = objectVelocity.z * b.inherit + oz * b.speed;
  return out;
}
