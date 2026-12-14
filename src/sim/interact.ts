// Grab / throw / hit (pure). PRD 3.1 physical verbs and FR-03: the grab button picks the best thing in front, a second
// press throws it along the arc shown while holding; hit punches the thing in front. Numbers: data/interaction.json.
import { forward, segmentBox, type Box, type Vec3 } from './geom';
import type { Weight } from './objects';
import type { SituationConfig } from './situation';

/** firstSide moves the 1st-person hold point to the right (a carried passenger hangs beside the view, not in it). */
export interface HoldShape { thirdForward: number; thirdHeight: number; firstForward: number; firstDown: number; firstSide: number; wallMargin: number }

export interface InteractionConfig {
  /** Reach is measured from the chest (body.y + chestHeight). */
  chestHeight: number;
  grab: { reach: number; coneDeg: number };
  /** A passenger's pick score is multiplied by this (below 1: a passenger wins over a thing at a similar spot — the
   *  most reactive target, PRD 3.1). */
  passengerPreference: number;
  /** The situation button looks this far around (m) within coneDeg of the facing (src/sim/situation.ts). */
  situation: SituationConfig;
  /** maxSpeed caps how fast a punch sends a light unbroken thing (the break check uses the full impulse). */
  hit: { reach: number; coneDeg: number; impulse: number; upFraction: number; maxSpeed: number; cooldownSeconds: number; swingSeconds: number };
  hold: HoldShape;
  /** Where a carried passenger hangs: farther out and lower in 1st person so they do not fill the view. */
  holdPassenger: HoldShape;
  throw: {
    speed: Record<Weight, number>; liftDeg: number; minPitchDeg: number; maxPitchDeg: number; spin: number;
    ignorePlayerSeconds: number; swingSeconds: number; arcPoints: number; arcStepSeconds: number;
  };
}

const RAD = Math.PI / 180;
const v3 = (): Vec3 => ({ x: 0, y: 0, z: 0 });

/** Best target for a reach from (px, py, pz) facing `yaw`: the nearest one inside reach and inside the horizontal cone,
 *  with things straight ahead preferred over things at the edge, and nothing solid (seat back, seat, bin, wall) on the
 *  line to it. positions: xyz per object; usable: 1 if it can be picked; weight: optional score multiplier per target
 *  (lower wins). Returns the index or -1. One linear pass, no allocation; the line check runs only for candidates that
 *  would win. */
export function pickTarget(px: number, py: number, pz: number, yaw: number, positions: Float32Array, usable: Uint8Array, count: number, reach: number, coneDeg: number, solids: readonly { box: Box }[], weight: Float32Array | null = null): number {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), cosCone = Math.cos(coneDeg * RAD);
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < count; i++) {
    if (usable[i] !== 1) continue;
    const dx = positions[i * 3] - px, dy = positions[i * 3 + 1] - py, dz = positions[i * 3 + 2] - pz;
    const d = Math.hypot(dx, dy, dz);
    if (d > reach) continue;
    const h = Math.hypot(dx, dz);
    const cos = h < 1e-6 ? 1 : (dx * fx + dz * fz) / h;
    if (cos < cosCone) continue;
    const score = d * (2 - cos) * (weight ? weight[i] : 1);
    if (score >= bestScore || blocked(px, py, pz, positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], solids)) continue;
    bestScore = score; best = i;
  }
  return best;
}

function blocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number, solids: readonly { box: Box }[]): boolean {
  for (const s of solids) if (segmentBox(ax, ay, az, bx, by, bz, s.box) >= 0) return true;
  return false;
}

/** Throw pitch in radians: the look pitch plus the arc lift, kept inside the allowed range. */
export function throwPitch(lookPitch: number, cfg: InteractionConfig): number {
  const p = lookPitch + cfg.throw.liftDeg * RAD;
  return Math.min(cfg.throw.maxPitchDeg * RAD, Math.max(cfg.throw.minPitchDeg * RAD, p));
}

/** Launch velocity: light things fly fast and far, heavy ones drop short. */
export function throwVelocity(yaw: number, pitch: number, weight: Weight, cfg: InteractionConfig, out: Vec3): Vec3 {
  forward(yaw, pitch, out);
  const s = cfg.throw.speed[weight];
  out.x *= s; out.y *= s; out.z *= s;
  return out;
}

const arcA = v3();
/** Fills `out` with up to cfg.throw.arcPoints points (xyz) of the flight from (x, y, z) with velocity v under gravity,
 *  stopping at the first solid box, the floor or the ceiling, each grown by `margin` (the thrown thing's size, see
 *  reachRadius) so the arc ends where the thing would hit. Returns the number of points written. */
export function throwArc(x: number, y: number, z: number, v: Vec3, gravity: number, ceiling: number, solids: readonly { box: Box }[], cfg: InteractionConfig, out: Float32Array, margin = 0): number {
  const dt = cfg.throw.arcStepSeconds, n = Math.min(cfg.throw.arcPoints, Math.floor(out.length / 3));
  let vx = v.x, vy = v.y, vz = v.z, count = 0;
  arcA.x = x; arcA.y = y; arcA.z = z;
  for (let i = 0; i < n; i++) {
    const nx = arcA.x + vx * dt, ny = arcA.y + vy * dt - 0.5 * gravity * dt * dt, nz = arcA.z + vz * dt;
    vy -= gravity * dt;
    let t = 1;
    for (const s of solids) { const h = segmentBox(arcA.x, arcA.y, arcA.z, nx, ny, nz, s.box, margin); if (h >= 0 && h < t) t = h; }
    if (ny < margin) t = Math.min(t, Math.max(0, (arcA.y - margin) / (arcA.y - ny)));
    if (ny > ceiling - margin) t = Math.min(t, Math.max(0, (ceiling - margin - arcA.y) / (ny - arcA.y)));
    arcA.x += (nx - arcA.x) * t; arcA.y += (ny - arcA.y) * t; arcA.z += (nz - arcA.z) * t;
    out[count * 3] = arcA.x; out[count * 3 + 1] = arcA.y; out[count * 3 + 2] = arcA.z; count++;
    if (t < 1) break;
  }
  return count;
}

/** Punch impulse along the facing direction with a little lift (N·s). */
export function hitImpulse(yaw: number, cfg: InteractionConfig, out: Vec3): Vec3 {
  const j = cfg.hit.impulse;
  out.x = -Math.sin(yaw) * j; out.y = j * cfg.hit.upFraction; out.z = -Math.cos(yaw) * j;
  return out;
}

/** Velocity change a punch gives a body of this mass. */
export const hitDeltaV = (cfg: InteractionConfig, mass: number): number => Math.hypot(1, cfg.hit.upFraction) * cfg.hit.impulse / mass;

/** Share of the punch impulse given to a body of this mass that does not break: light things are not sent faster
 *  than hit.maxSpeed. */
export const hitImpulseScale = (cfg: InteractionConfig, mass: number): number => Math.min(1, cfg.hit.maxSpeed / hitDeltaV(cfg, mass));

/** True when an impact's change of velocity reaches the break speed. */
export const breaks = (deltaV: number, breakSpeed: number): boolean => deltaV >= breakSpeed;

/** Change of velocity in one physics step that is not gravity: |v - (vPrev + g·dt)|. */
export function impactDeltaV(px: number, py: number, pz: number, vx: number, vy: number, vz: number, gravity: number, dt: number): number {
  return Math.hypot(vx - px, vy - (py - gravity * dt), vz - pz);
}

/** Where a held thing is carried. 3rd person: in front of the chest along the heading. 1st person: in front of and
 *  a little below the eye along the view. Pulled back toward the chest when it would sit inside a solid. */
export function holdPoint(first: boolean, bx: number, by: number, bz: number, heading: number, eye: Vec3, viewYaw: number, viewPitch: number,
  cfg: InteractionConfig, solids: readonly { box: Box }[], out: Vec3, h: HoldShape = cfg.hold): Vec3 {
  if (first) {
    forward(viewYaw, viewPitch, out);
    out.x = eye.x + out.x * h.firstForward + Math.cos(viewYaw) * h.firstSide; out.y = eye.y + out.y * h.firstForward - h.firstDown;
    out.z = eye.z + out.z * h.firstForward - Math.sin(viewYaw) * h.firstSide;
  } else {
    out.x = bx - Math.sin(heading) * h.thirdForward; out.y = by + h.thirdHeight; out.z = bz - Math.cos(heading) * h.thirdForward;
  }
  const cx = bx, cy = by + cfg.chestHeight, cz = bz;
  let t = 1;
  for (const s of solids) { const k = segmentBox(cx, cy, cz, out.x, out.y, out.z, s.box, h.wallMargin); if (k >= 0 && k < t) t = k; }
  if (t < 1) { out.x = cx + (out.x - cx) * t; out.y = cy + (out.y - cy) * t; out.z = cz + (out.z - cz) * t; }
  return out;
}

/** Arm swing for hit and throw: 0 → 1 → 0 over `seconds`, given the time since the swing started. */
export function swing(t: number, seconds: number): number {
  if (!(t >= 0) || t >= seconds) return 0;
  return Math.sin(Math.PI * t / seconds);
}
