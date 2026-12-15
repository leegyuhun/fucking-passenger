// The character rig (pure, S9): joint rotations ↔ the six part transforms of src/sim/character.ts, and animation clips
// (keyframed bone rotations of the character model, PRD 11) sampled and blended into joint rotations. The renderer
// puts the model's bones on the parts and the ragdoll starts from the parts, so a clip-driven walk, a replay and a
// knock-out all show the same body.
//
// Joints (one quaternion per part, in part order) are relative rotations in the character frame (y up, facing -z):
//  - torso: relative to the facing (yaw) frame; head and both arms: relative to the torso; legs: relative to the
//    facing frame (as in poseParts: leaning the torso does not lift the legs);
//  - identity is the rest pose of src/sim/character.ts: arms and legs hanging straight down.
// Model clips are keyed in the model's own frame (facing +z, arms straight out to the sides at rest); `toJoint`
// converts a model bone rotation into a joint.
import { ARM_L, ARM_R, HEAD, LEG_L, LEG_R, PART_COUNT, TORSO, type CharacterConfig, type Pose } from './character';
import { mulQuat, rotateVec, type Quat, type Vec3 } from './geom';

export const JOINT_FLOATS = PART_COUNT * 4;

/** The model's arm at rest points sideways; as a joint that is a quarter turn about z from hanging (left: -90°). */
const ARM_FIX: readonly Quat[] = (() => {
  const s = Math.SQRT1_2;
  const fix: Quat[] = Array.from({ length: PART_COUNT }, () => ({ x: 0, y: 0, z: 0, w: 1 }));
  fix[ARM_L] = { x: 0, y: 0, z: -s, w: s };
  fix[ARM_R] = { x: 0, y: 0, z: s, w: s };
  return fix;
})();
/** The part's rest frame inside the model bone's frame: for arms the inverse of ARM_FIX, then a half turn (the model
 *  faces +z). Bone world rotation = part rotation × BONE_FROM_PART. */
export const BONE_FROM_PART: readonly Quat[] = ARM_FIX.map((f) => {
  const inv = { x: -f.x, y: -f.y, z: -f.z, w: f.w }, out = { x: 0, y: 0, z: 0, w: 1 };
  return mulQuat(inv, { x: 0, y: 1, z: 0, w: 0 }, out);
});

const qa: Quat = { x: 0, y: 0, z: 0, w: 1 }, qb: Quat = { x: 0, y: 0, z: 0, w: 1 }, qRoot: Quat = { x: 0, y: 0, z: 0, w: 1 };
const qT: Quat = { x: 0, y: 0, z: 0, w: 1 }, qP: Quat = { x: 0, y: 0, z: 0, w: 1 };
const t: Vec3 = { x: 0, y: 0, z: 0 };
const axisQuat = (ax: number, ay: number, az: number, angle: number, out: Quat): Quat => {
  const s = Math.sin(angle / 2);
  out.x = ax * s; out.y = ay * s; out.z = az * s; out.w = Math.cos(angle / 2);
  return out;
};
const read = (j: Float32Array, k: number, out: Quat): Quat => { const b = k * 4; out.x = j[b]; out.y = j[b + 1]; out.z = j[b + 2]; out.w = j[b + 3]; return out; };
const store = (j: Float32Array, k: number, q: Quat): void => { const b = k * 4; j[b] = q.x; j[b + 1] = q.y; j[b + 2] = q.z; j[b + 3] = q.w; };

/** All joints at rest (identity). */
export function restJoints(out: Float32Array): Float32Array {
  for (let k = 0; k < PART_COUNT; k++) { const b = k * 4; out[b] = 0; out[b + 1] = 0; out[b + 2] = 0; out[b + 3] = 1; }
  return out;
}

/** The joints of a src/sim/character.ts pose (lean, limb pitch and spread). */
export function jointsFromPose(p: Pose, out: Float32Array): Float32Array {
  store(out, TORSO, axisQuat(1, 0, 0, -p.lean, qa));
  store(out, HEAD, axisQuat(0, 0, 0, 0, qa));
  for (const side of [-1, 1]) {
    const pitch = side < 0 ? p.armL : p.armR, spread = side < 0 ? p.spreadL : p.spreadR;
    mulQuat(axisQuat(0, 0, 1, side * spread, qa), axisQuat(1, 0, 0, pitch, qb), qP);
    store(out, side < 0 ? ARM_L : ARM_R, qP);
    store(out, side < 0 ? LEG_L : LEG_R, axisQuat(1, 0, 0, side < 0 ? p.legL : p.legR, qa));
  }
  return out;
}

function write(pos: Float32Array, rot: Float32Array, base: number, part: number, x: number, y: number, z: number, q: Quat): void {
  const k = (base + part) * 3, j = (base + part) * 4;
  pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
  rot[j] = q.x; rot[j + 1] = q.y; rot[j + 2] = q.z; rot[j + 3] = q.w;
}

/** Writes the six part transforms for hips at (x, y, z) facing yaw with these joints, at slot `base` (in parts). */
export function partsFromJoints(c: CharacterConfig, x: number, y: number, z: number, yaw: number, j: Float32Array,
  pos: Float32Array, rot: Float32Array, base = 0): void {
  axisQuat(0, 1, 0, yaw, qRoot);
  mulQuat(qRoot, read(j, TORSO, qa), qT);
  const h = c.torso.height / 2;
  rotateVec(qT, 0, h, 0, t);
  write(pos, rot, base, TORSO, x + t.x, y + t.y, z + t.z, qT);
  // Head: hangs from the neck (the middle of the gap above the torso).
  rotateVec(qT, 0, c.torso.height + c.neckGap / 2, 0, t);
  const nx = x + t.x, ny = y + t.y, nz = z + t.z;
  mulQuat(qT, read(j, HEAD, qa), qP);
  rotateVec(qP, 0, c.neckGap / 2 + c.headRadius, 0, t);
  write(pos, rot, base, HEAD, nx + t.x, ny + t.y, nz + t.z, qP);
  const sx = c.torso.width / 2 + c.arm.radius, sy = c.torso.height - c.arm.radius;
  for (const side of [-1, 1]) {
    const part = side < 0 ? ARM_L : ARM_R;
    mulQuat(qT, read(j, part, qa), qP);
    rotateVec(qT, side * sx, sy, 0, t);
    const ox = t.x, oy = t.y, oz = t.z;
    rotateVec(qP, 0, -c.arm.length / 2, 0, t);
    write(pos, rot, base, part, x + ox + t.x, y + oy + t.y, z + oz + t.z, qP);
  }
  for (const side of [-1, 1]) {
    const part = side < 0 ? LEG_L : LEG_R;
    mulQuat(qRoot, read(j, part, qa), qP);
    rotateVec(qT, side * c.leg.spread, 0, 0, t);
    const ox = t.x, oy = t.y, oz = t.z;
    rotateVec(qP, 0, -c.leg.length / 2, 0, t);
    write(pos, rot, base, part, x + ox + t.x, y + oy + t.y, z + oz + t.z, qP);
  }
}

/** Where each part's bone sits (its joint) as a point in the part's own frame: torso at the hips, head at the neck,
 *  limbs at the shoulder or hip. */
export function boneAnchor(c: CharacterConfig, part: number, out: Vec3): Vec3 {
  out.x = 0; out.z = 0;
  switch (part) {
    case TORSO: out.y = -c.torso.height / 2; break;
    case HEAD: out.y = -(c.headRadius + c.neckGap / 2); break;
    case ARM_L: case ARM_R: out.y = c.arm.length / 2; break;
    default: out.y = c.leg.length / 2; break;
  }
  return out;
}

/** Converts a model bone's local rotation (model frame) into a joint: a half turn about y moves the model's +z front
 *  to the character's -z front (negating x and z), then the arm's sideways rest is folded in. */
export function toJoint(part: number, qx: number, qy: number, qz: number, qw: number, out: Quat): Quat {
  qa.x = -qx; qa.y = qy; qa.z = -qz; qa.w = qw;
  return mulQuat(qa, ARM_FIX[part], out);
}

// ---- Clips ----

/** One bone's keys: times (s) and xyzw rotations in the model frame (linear interpolation). */
export interface ClipTrack { times: Float32Array; values: Float32Array }
/** A clip: per part a rotation track (null: the joint stays at the model's rest), and the root's height keys (model
 *  units; null: none). */
export interface Clip { name: string; duration: number; tracks: (ClipTrack | null)[]; lift: ClipTrack | null }

/** Index of the last key at or before time `time` (keys sorted). */
function keyAt(times: Float32Array, time: number): number {
  let lo = 0, hi = times.length - 1;
  if (time <= times[0]) return 0;
  if (time >= times[hi]) return hi;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (times[mid] <= time) lo = mid; else hi = mid; }
  return lo;
}

const qk: Quat = { x: 0, y: 0, z: 0, w: 1 };
/** Samples a clip at time `time` (looped when `loop`, else held at the end) into joints; returns the root lift. */
export function sampleClip(clip: Clip, time: number, loop: boolean, out: Float32Array): number {
  const d = clip.duration;
  const at = d <= 0 ? 0 : loop ? ((time % d) + d) % d : Math.min(Math.max(time, 0), d);
  for (let part = 0; part < PART_COUNT; part++) {
    const tr = clip.tracks[part];
    if (!tr) { toJoint(part, 0, 0, 0, 1, qk); store(out, part, qk); continue; }
    const k = keyAt(tr.times, at), n = tr.times.length;
    const k1 = Math.min(k + 1, n - 1), span = tr.times[k1] - tr.times[k];
    const f = span > 0 ? Math.min(1, Math.max(0, (at - tr.times[k]) / span)) : 0;
    const a = k * 4, b = k1 * 4, v = tr.values;
    const s = v[a] * v[b] + v[a + 1] * v[b + 1] + v[a + 2] * v[b + 2] + v[a + 3] * v[b + 3] < 0 ? -1 : 1;
    let x = v[a] + (v[b] * s - v[a]) * f, y = v[a + 1] + (v[b + 1] * s - v[a + 1]) * f, z = v[a + 2] + (v[b + 2] * s - v[a + 2]) * f, w = v[a + 3] + (v[b + 3] * s - v[a + 3]) * f;
    const len = Math.hypot(x, y, z, w) || 1;
    x /= len; y /= len; z /= len; w /= len;
    toJoint(part, x, y, z, w, qk); store(out, part, qk);
  }
  const lift = clip.lift;
  if (!lift) return 0;
  const k = keyAt(lift.times, at), k1 = Math.min(k + 1, lift.times.length - 1), span = lift.times[k1] - lift.times[k];
  const f = span > 0 ? Math.min(1, Math.max(0, (at - lift.times[k]) / span)) : 0;
  return lift.values[k] + (lift.values[k1] - lift.values[k]) * f;
}

/** Blends joints a → b by k (0 = a, 1 = b) into out, per joint with `mask` weights (null: all joints); out may be a
 *  or b. Normalised lerp along the shorter way. */
export function mixJoints(a: Float32Array, b: Float32Array, k: number, out: Float32Array, mask: ArrayLike<number> | null = null): Float32Array {
  for (let part = 0; part < PART_COUNT; part++) {
    const w = k * (mask ? mask[part] : 1), o = part * 4;
    if (w <= 0) { if (out !== a) for (let n = 0; n < 4; n++) out[o + n] = a[o + n]; continue; }
    const s = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3] < 0 ? -1 : 1;
    let len = 0;
    for (let n = 0; n < 4; n++) { const v = a[o + n] + (b[o + n] * s - a[o + n]) * w; out[o + n] = v; len += v * v; }
    len = Math.sqrt(len) || 1;
    for (let n = 0; n < 4; n++) out[o + n] /= len;
  }
  return out;
}

/** Per-joint masks for overlays: the arms only, the upper body (torso, head, arms). */
export const ARMS_MASK: readonly number[] = [0, 0, 1, 1, 0, 0];
export const UPPER_MASK: readonly number[] = [1, 1, 1, 1, 0, 0];
export const RIGHT_ARM_MASK: readonly number[] = [0, 0, 0, 1, 0, 0];

// ---- Model fit ----

/** Share of the head ball's width the model's head is drawn at. */
export const HEAD_DRAWN = 0.86;

/** A bone's mesh bounds in the bone's own frame (model units, model frame: +x = the model's left, +z = its front). */
export interface BoneBounds { min: Vec3; max: Vec3 }
/** How a bone's mesh is reshaped to fill its part: local' = (local - centre) × scale + offset, per axis. */
export interface BoneFit { centre: Vec3; scale: Vec3; offset: Vec3 }

/** Fits each part's model mesh to the part's size (src/sim/character.ts), in the bone frame (joint at the origin):
 *  torso from the hips up, head from the neck up (uniform, by width), arms outward from the shoulder (the model's left
 *  arm points +x), legs down from the hip to the sole. `width` widens torso and legs (body types, 1 = standard). */
export function fitBones(c: CharacterConfig, bounds: readonly BoneBounds[], width = 1): BoneFit[] {
  return bounds.map((b, part) => {
    const sx = b.max.x - b.min.x, sy = b.max.y - b.min.y, sz = b.max.z - b.min.z;
    const mid = (lo: number, hi: number) => (lo + hi) / 2;
    switch (part) {
      case TORSO: return {
        centre: { x: mid(b.min.x, b.max.x), y: b.min.y, z: mid(b.min.z, b.max.z) },
        scale: { x: c.torso.width * width / sx, y: c.torso.height / sy, z: c.torso.depth * width / sz },
        offset: { x: 0, y: 0, z: 0 },
      };
      case HEAD: {
        // The drawn head is a little smaller than the head's ball (the model's head is all box, hair included).
        const s = 2 * c.headRadius * HEAD_DRAWN / sx;
        return { centre: { x: mid(b.min.x, b.max.x), y: b.min.y, z: mid(b.min.z, b.max.z) }, scale: { x: s, y: s, z: s }, offset: { x: 0, y: c.neckGap / 2, z: 0 } };
      }
      case ARM_L: case ARM_R: {
        const out = part === ARM_L ? b.max.x : -b.min.x, thick = 2 * c.arm.radius / Math.max(sy, sz);
        return { centre: { x: 0, y: mid(b.min.y, b.max.y), z: mid(b.min.z, b.max.z) }, scale: { x: c.arm.length / out, y: thick, z: thick }, offset: { x: 0, y: 0, z: 0 } };
      }
      default: {
        const across = 2 * c.leg.radius * width / sx;
        return { centre: { x: mid(b.min.x, b.max.x), y: 0, z: 0 }, scale: { x: across, y: c.leg.length / -b.min.y, z: across }, offset: { x: 0, y: 0, z: 0 } };
      }
    }
  });
}

/** Applies a fit to one point of the bone's mesh (bone frame). */
export function fitPoint(f: BoneFit, x: number, y: number, z: number, out: Vec3): Vec3 {
  out.x = (x - f.centre.x) * f.scale.x + f.offset.x;
  out.y = (y - f.centre.y) * f.scale.y + f.offset.y;
  out.z = (z - f.centre.z) * f.scale.z + f.offset.z;
  return out;
}

/** The bones' rest positions after the fit (model frame, relative to the model root at the feet): hips, neck,
 *  shoulders and hip joints of the part layout (the model's left is +x). Order: part order. */
export function fittedJoints(c: CharacterConfig): Vec3[] {
  const hip = c.leg.length, sx = c.torso.width / 2 + c.arm.radius, sy = c.torso.height - c.arm.radius;
  const out: Vec3[] = [];
  out[TORSO] = { x: 0, y: hip, z: 0 };
  out[HEAD] = { x: 0, y: hip + c.torso.height + c.neckGap / 2, z: 0 };
  out[ARM_L] = { x: sx, y: hip + sy, z: 0 };
  out[ARM_R] = { x: -sx, y: hip + sy, z: 0 };
  out[LEG_L] = { x: c.leg.spread, y: hip, z: 0 };
  out[LEG_R] = { x: -c.leg.spread, y: hip, z: 0 };
  return out;
}
