// The 2.5-head cartoon character (pure), shared by the player and the passengers (PRD 11). Six parts — torso, head,
// two arms, two legs — sized by data/character.json. A pose (where the hips are, which way the body faces, how the
// torso leans and how the arms and legs swing) turns into the six part transforms; the renderer draws the parts there
// and the ragdoll starts its bodies there, so a knock-out continues exactly from the drawn pose.
// Character space: y up, facing -z (yaw 0 = toward the nose). Limb angles: pitch > 0 swings a limb forward from
// hanging straight down; spread > 0 swings it out to its own side.
import { mulQuat, rotateVec, type Quat, type Vec3 } from './geom';

/** A character's look (S9): which model (Kenney "Mini Characters", docs/ASSETS.md), how wide the body is (body types,
 *  1 = standard), a hat on top, and an optional shirt colour that replaces the model's own. */
export interface Look { model: CharacterModel; width: number; hat: Hat; shirt: string | null }
/** The character models the game ships (public/models/characters/<model>.glb). */
export const CHARACTER_MODELS = [
  'character-female-a', 'character-female-b', 'character-female-c', 'character-female-d', 'character-female-e', 'character-female-f',
  'character-male-a', 'character-male-b', 'character-male-c', 'character-male-d', 'character-male-e', 'character-male-f', 'character-male-g',
] as const;
export type CharacterModel = typeof CHARACTER_MODELS[number];
/** pilot: a pilot's cap (S5). */
export type Hat = 'none' | 'pilot';
export const HATS: readonly Hat[] = ['none', 'pilot'];
/** Body width range for looks. */
export const LOOK_WIDTH = { min: 0.8, max: 1.3 };

/** Clip names (in public/models/characters/animations.glb) per motion, and how they play (S9). */
export interface AnimationConfig {
  clips: { idle: string; walk: string; run: string; sit: string; jump: string; fall: string; punch: string; throw: string; hold: string };
  /** Ground speed (m/s) the walk and run clips show at their own rate; above runFrom the run clip takes over. */
  walkSpeed: number; runSpeed: number; runFrom: number;
  /** Cross-fade between motions (s); share of the root's bounce kept (model units → metres after the fit). */
  blendSeconds: number; liftScale: number;
}

export interface CharacterConfig {
  headRadius: number; neckGap: number;
  torso: { width: number; height: number; depth: number };
  arm: { length: number; radius: number };
  /** spread: how far each hip joint sits from the middle. */
  leg: { length: number; radius: number; spread: number };
  /** Whole-body mass (kg) and how it splits over the parts (arm and leg are per limb). */
  mass: number; massShare: { torso: number; head: number; arm: number; leg: number };
  /** Walking: leg swing amplitude, swing cycles per metre walked, arm swing amplitude. */
  walk: { strideDeg: number; cyclesPerMeter: number; armSwingDeg: number };
  /** Seated: how far the legs swing forward (90 = straight out). */
  seatedLegDeg: number;
  player: Look;
  animation: AnimationConfig;
}

export const TORSO = 0, HEAD = 1, ARM_L = 2, ARM_R = 3, LEG_L = 4, LEG_R = 5, PART_COUNT = 6;
export type PartShape = 'box' | 'sphere' | 'capsule';
export const PART_SHAPE: readonly PartShape[] = ['box', 'sphere', 'capsule', 'capsule', 'capsule', 'capsule'];

/** Pose: hip point (the top of the legs) in the world, facing yaw, and the joint angles in radians. */
export interface Pose {
  x: number; y: number; z: number; yaw: number;
  /** Torso lean forward. */
  lean: number;
  armL: number; armR: number; spreadL: number; spreadR: number;
  legL: number; legR: number;
}
export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, lean: 0, armL: 0, armR: 0, spreadL: 0, spreadR: 0, legL: 0, legR: 0 });

const RAD = Math.PI / 180;
// Pose shapes (radians, Hz): presentation only, the same for every character.
const LAP_ARM = 0.45, LAP_SPREAD = 0.05;
const FLAIL_ARM = 2.6, FLAIL_ARM_WAVE = 0.35, FLAIL_ARM_HZ = 2.7, FLAIL_SPREAD = 0.45, FLAIL_SPREAD_WAVE = 0.2, FLAIL_SPREAD_HZ = 1.75;
const STARTLE_ARM = 2.2, STARTLE_SPREAD = 0.25;

/** Full size of each part: box extents, sphere diameter, capsule diameter and full height (x = z = diameter). */
export function partSize(c: CharacterConfig, part: number, out: Vec3): Vec3 {
  switch (part) {
    case TORSO: out.x = c.torso.width; out.y = c.torso.height; out.z = c.torso.depth; break;
    case HEAD: out.x = out.y = out.z = c.headRadius * 2; break;
    case ARM_L: case ARM_R: out.x = out.z = c.arm.radius * 2; out.y = c.arm.length; break;
    default: out.x = out.z = c.leg.radius * 2; out.y = c.leg.length; break;
  }
  return out;
}

export function partMass(c: CharacterConfig, part: number): number {
  const s = c.massShare;
  return c.mass * (part === TORSO ? s.torso : part === HEAD ? s.head : part === ARM_L || part === ARM_R ? s.arm : s.leg);
}

/** Hip height above the feet when standing. */
export const hipHeight = (c: CharacterConfig): number => c.leg.length;
/** Full standing height. */
export const standingHeight = (c: CharacterConfig): number => c.leg.length + c.torso.height + c.neckGap + c.headRadius * 2;
/** How far the body reaches from the torso centre (arc preview margin when the character is thrown). */
export const characterReach = (c: CharacterConfig): number => Math.max(c.torso.width / 2 + c.arm.radius * 2, c.torso.height / 2);

/** Joints of the ragdoll: [parent part, child part, anchor in the parent's frame, anchor in the child's frame].
 *  The neck, both shoulders and both hips; anchors match `poseParts` so the joints start closed. */
export interface Joint { parent: number; child: number; a: Vec3; b: Vec3 }
export function joints(c: CharacterConfig): Joint[] {
  const h = c.torso.height / 2, sx = c.torso.width / 2 + c.arm.radius, sy = h - c.arm.radius;
  return [
    { parent: TORSO, child: HEAD, a: { x: 0, y: h + c.neckGap / 2, z: 0 }, b: { x: 0, y: -c.headRadius - c.neckGap / 2, z: 0 } },
    { parent: TORSO, child: ARM_L, a: { x: -sx, y: sy, z: 0 }, b: { x: 0, y: c.arm.length / 2, z: 0 } },
    { parent: TORSO, child: ARM_R, a: { x: sx, y: sy, z: 0 }, b: { x: 0, y: c.arm.length / 2, z: 0 } },
    { parent: TORSO, child: LEG_L, a: { x: -c.leg.spread, y: -h, z: 0 }, b: { x: 0, y: c.leg.length / 2, z: 0 } },
    { parent: TORSO, child: LEG_R, a: { x: c.leg.spread, y: -h, z: 0 }, b: { x: 0, y: c.leg.length / 2, z: 0 } },
  ];
}

const qa: Quat = { x: 0, y: 0, z: 0, w: 1 }, qb: Quat = { x: 0, y: 0, z: 0, w: 1 }, qc: Quat = { x: 0, y: 0, z: 0, w: 1 };
const qRoot: Quat = { x: 0, y: 0, z: 0, w: 1 }, qT: Quat = { x: 0, y: 0, z: 0, w: 1 };
const t: Vec3 = { x: 0, y: 0, z: 0 };
const axisQuat = (ax: number, ay: number, az: number, angle: number, out: Quat): Quat => {
  const s = Math.sin(angle / 2);
  out.x = ax * s; out.y = ay * s; out.z = az * s; out.w = Math.cos(angle / 2);
  return out;
};
function write(pos: Float32Array, rot: Float32Array, base: number, part: number, x: number, y: number, z: number, q: Quat): void {
  const k = (base + part) * 3, j = (base + part) * 4;
  pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
  rot[j] = q.x; rot[j + 1] = q.y; rot[j + 2] = q.z; rot[j + 3] = q.w;
}

/** Writes the six part transforms (centre xyz, rotation xyzw) of pose p at slot `base` (in parts) of pos / rot. */
export function poseParts(c: CharacterConfig, p: Pose, pos: Float32Array, rot: Float32Array, base = 0): void {
  axisQuat(0, 1, 0, p.yaw, qRoot);
  mulQuat(qRoot, axisQuat(1, 0, 0, -p.lean, qa), qT);
  const h = c.torso.height / 2;
  rotateVec(qT, 0, h, 0, t);
  write(pos, rot, base, TORSO, p.x + t.x, p.y + t.y, p.z + t.z, qT);
  rotateVec(qT, 0, c.torso.height + c.neckGap + c.headRadius, 0, t);
  write(pos, rot, base, HEAD, p.x + t.x, p.y + t.y, p.z + t.z, qT);
  const sx = c.torso.width / 2 + c.arm.radius, sy = c.torso.height - c.arm.radius;
  for (const side of [-1, 1]) {
    const pitch = side < 0 ? p.armL : p.armR, spread = side < 0 ? p.spreadL : p.spreadR;
    // Shoulder in the torso frame, then the arm hangs from it: spread about z (outward), pitch about x (forward).
    mulQuat(qT, axisQuat(0, 0, 1, side * spread, qa), qb);
    mulQuat(qb, axisQuat(1, 0, 0, pitch, qa), qc);
    rotateVec(qT, side * sx, sy, 0, t);
    const ox = t.x, oy = t.y, oz = t.z;
    rotateVec(qc, 0, -c.arm.length / 2, 0, t);
    write(pos, rot, base, side < 0 ? ARM_L : ARM_R, p.x + ox + t.x, p.y + oy + t.y, p.z + oz + t.z, qc);
  }
  for (const side of [-1, 1]) {
    // Legs hang from the hips in the root frame (leaning the torso does not lift the legs).
    mulQuat(qRoot, axisQuat(1, 0, 0, side < 0 ? p.legL : p.legR, qa), qc);
    rotateVec(qT, side * c.leg.spread, 0, 0, t);
    const ox = t.x, oy = t.y, oz = t.z;
    rotateVec(qc, 0, -c.leg.length / 2, 0, t);
    write(pos, rot, base, side < 0 ? LEG_L : LEG_R, p.x + ox + t.x, p.y + oy + t.y, p.z + oz + t.z, qc);
  }
}

// ---- Poses (pure functions of time / distance; presentation numbers come from data/character.json) ----

/** Standing at feet (x, y, z): walking swings legs and arms with the distance walked (`stride` metres so far). */
export function standPose(c: CharacterConfig, x: number, y: number, z: number, yaw: number, stride: number, moving: number, out: Pose): Pose {
  const phase = Math.sin(stride * c.walk.cyclesPerMeter * Math.PI * 2) * moving;
  out.x = x; out.y = y + hipHeight(c); out.z = z; out.yaw = yaw; out.lean = 0;
  out.legL = phase * c.walk.strideDeg * RAD; out.legR = -out.legL;
  out.armL = -phase * c.walk.armSwingDeg * RAD; out.armR = -out.armL;
  out.spreadL = out.spreadR = 0;
  return out;
}

/** Sitting on a seat whose cushion top is at height y, hips at (x, z). Arms rest on the lap. */
export function seatPose(c: CharacterConfig, x: number, cushion: number, z: number, yaw: number, out: Pose): Pose {
  out.x = x; out.y = cushion + c.leg.radius; out.z = z; out.yaw = yaw; out.lean = 0;
  out.legL = out.legR = c.seatedLegDeg * RAD;
  out.armL = out.armR = LAP_ARM; out.spreadL = out.spreadR = LAP_SPREAD;
  return out;
}

/** Panic: arms thrown up and waving (time in seconds). */
export function flail(out: Pose, time: number): Pose {
  const a = time * FLAIL_ARM_HZ * Math.PI * 2, b = time * FLAIL_SPREAD_HZ * Math.PI * 2;
  out.armL = FLAIL_ARM + Math.sin(a) * FLAIL_ARM_WAVE; out.armR = FLAIL_ARM + Math.sin(a + 1.7) * FLAIL_ARM_WAVE;
  out.spreadL = FLAIL_SPREAD + Math.sin(b) * FLAIL_SPREAD_WAVE; out.spreadR = FLAIL_SPREAD + Math.sin(b + 2) * FLAIL_SPREAD_WAVE;
  return out;
}

/** Surprised: hands up by the face. */
export function startle(out: Pose): Pose {
  out.armL = out.armR = STARTLE_ARM; out.spreadL = out.spreadR = STARTLE_SPREAD;
  return out;
}

/** Blends the six part transforms at slot `base` (in parts) of from → to, k = 0 → from, 1 → to, into the same slot of
 *  out (getting up: from the ragdoll toward the standing pose). `out` may be `to`. */
export function blendParts(fromPos: Float32Array, fromRot: Float32Array, toPos: Float32Array, toRot: Float32Array, k: number,
  outPos: Float32Array, outRot: Float32Array, base = 0): void {
  for (let p = 0; p < PART_COUNT; p++) {
    const a = (base + p) * 3, b = (base + p) * 4;
    for (let n = 0; n < 3; n++) outPos[a + n] = fromPos[a + n] + (toPos[a + n] - fromPos[a + n]) * k;
    // Normalised lerp along the shorter way.
    const dot = fromRot[b] * toRot[b] + fromRot[b + 1] * toRot[b + 1] + fromRot[b + 2] * toRot[b + 2] + fromRot[b + 3] * toRot[b + 3];
    const s = dot < 0 ? -1 : 1;
    let len = 0;
    for (let n = 0; n < 4; n++) { const v = fromRot[b + n] + (toRot[b + n] * s - fromRot[b + n]) * k; outRot[b + n] = v; len += v * v; }
    len = Math.sqrt(len) || 1;
    for (let n = 0; n < 4; n++) outRot[b + n] /= len;
  }
}
