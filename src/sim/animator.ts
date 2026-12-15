// Character animation (pure, S9): one animator per character turns what the body is doing (standing, walking at some
// speed, sitting, in the air) into joint rotations from the model's clips (src/sim/rig.ts), with cross-fades between
// motions, walk and run blended by speed on one shared step phase, and upper-body moves laid on top (a punch, a
// throw, holding something). Clip names and speeds come from data/character.json; the clips themselves are loaded by
// the game (src/game/character-models.ts). No allocation per update.
import type { AnimationConfig } from './character';
import { ARM_L, ARM_R } from './character';
import { ARMS_MASK, JOINT_FLOATS, mixJoints, RIGHT_ARM_MASK, sampleClip, toJoint, type Clip } from './rig';

/** The body's motion (base layer). */
// Seated arms: hanging down, then swung forward LAP_DEG onto the lap. Built in the model frame (left arm Rx(-LAP) ×
// Rz(-90°), right arm Rx(-LAP) × Rz(+90°)) and turned into joints like a clip key.
const LAP_DEG = 55;
const LAP_ARMS = (() => {
  const a = -LAP_DEG * Math.PI / 360, cx = Math.cos(a), sx = Math.sin(a), h = Math.SQRT1_2, q = { x: 0, y: 0, z: 0, w: 1 };
  const arm = (part: number, sz: number) => { toJoint(part, sx * h, -sx * sz * h, cx * sz * h, cx * h, q); return [q.x, q.y, q.z, q.w]; };
  return Float32Array.from([...arm(ARM_L, -1), ...arm(ARM_R, 1)]);
})();

export type Motion = 'idle' | 'walk' | 'sit' | 'jump' | 'fall';
/** A one-shot or held move over the base: punch and throw play once (right arm), hold keeps both arms up. */
export type Gesture = 'punch' | 'throw';

export interface ClipSet { idle: Clip; walk: Clip; run: Clip; sit: Clip; jump: Clip; fall: Clip; punch: Clip; throw: Clip; hold: Clip }

/** Finds the clips data/character.json names; throws naming a missing one (a wrong asset set). */
export function clipSet(cfg: AnimationConfig, byName: ReadonlyMap<string, Clip>): ClipSet {
  const get = (k: keyof AnimationConfig['clips']) => {
    const c = byName.get(cfg.clips[k]);
    if (!c) throw new Error(`animation clip "${cfg.clips[k]}" (${k}) is missing from the character animations`);
    return c;
  };
  return { idle: get('idle'), walk: get('walk'), run: get('run'), sit: get('sit'), jump: get('jump'), fall: get('fall'), punch: get('punch'), throw: get('throw'), hold: get('hold') };
}

export class Animator {
  /** Joints of the last update (part order, xyzw). */
  readonly joints = new Float32Array(JOINT_FLOATS);
  /** Root bounce of the last update (model units). */
  lift = 0;
  motion: Motion = 'idle';
  private from = new Float32Array(JOINT_FLOATS); private fade = 1; private fromLift = 0;
  private phase = 0; private t = 0;
  private walkJ = new Float32Array(JOINT_FLOATS); private runJ = new Float32Array(JOINT_FLOATS); private overJ = new Float32Array(JOINT_FLOATS);
  private gesture: Gesture | null = null; private gestureT = 0; private holdW = 0;

  constructor(private clips: ClipSet, private cfg: AnimationConfig, phase = 0) { this.phase = phase; }

  /** Starts a one-shot move (replaces one still playing). */
  play(g: Gesture): void { this.gesture = g; this.gestureT = 0; }

  /** Advances by dt: motion and ground speed (m/s), holding (both arms carry something). Returns the joints. */
  update(dt: number, motion: Motion, speed: number, holding: boolean): Float32Array {
    const c = this.cfg, k = this.clips;
    if (motion !== this.motion) {
      // Cross-fade from the pose as it is now.
      this.from.set(this.joints); this.fromLift = this.lift; this.fade = 0; this.t = 0; this.motion = motion;
    }
    this.t += dt;
    let lift = 0;
    const out = this.joints;
    switch (motion) {
      case 'walk': {
        // Walk and run share one phase (0..1 per cycle) so blending them keeps the feet in step.
        const runK = Math.min(1, Math.max(0, (speed - c.walkSpeed) / (c.runFrom - c.walkSpeed)));
        const walkRate = speed / c.walkSpeed / k.walk.duration, runRate = speed / c.runSpeed / k.run.duration;
        this.phase = (this.phase + dt * (walkRate + (runRate - walkRate) * runK)) % 1;
        const lw = sampleClip(k.walk, this.phase * k.walk.duration, true, this.walkJ);
        const lr = sampleClip(k.run, this.phase * k.run.duration, true, this.runJ);
        mixJoints(this.walkJ, this.runJ, runK, out);
        lift = lw + (lr - lw) * runK;
        break;
      }
      // The clip's arms stand out sideways (over the armrest into the aisle): seated hands rest on the lap instead.
      case 'sit': lift = 0; sampleClip(k.sit, this.t, true, out); out.set(LAP_ARMS, ARM_L * 4); break;
      case 'jump': lift = 0; sampleClip(k.jump, this.t, false, out); break;
      case 'fall': lift = 0; sampleClip(k.fall, this.t, true, out); break;
      default: lift = sampleClip(k.idle, this.t, true, out);
    }
    lift *= c.liftScale;
    if (this.fade < 1) {
      this.fade = c.blendSeconds > 0 ? Math.min(1, this.fade + dt / c.blendSeconds) : 1;
      mixJoints(this.from, out, this.fade, out);
      lift = this.fromLift + (lift - this.fromLift) * this.fade;
    }
    // Holding: both arms come up to carry (eased in and out over the blend time).
    const step = c.blendSeconds > 0 ? dt / c.blendSeconds : 1;
    this.holdW = holding ? Math.min(1, this.holdW + step) : Math.max(0, this.holdW - step);
    if (this.holdW > 0) { sampleClip(k.hold, 0, true, this.overJ); mixJoints(out, this.overJ, this.holdW, out, ARMS_MASK); }
    if (this.gesture) {
      const clip = this.gesture === 'punch' ? k.punch : k.throw;
      this.gestureT += dt;
      if (this.gestureT >= clip.duration) this.gesture = null;
      else {
        sampleClip(clip, this.gestureT, false, this.overJ);
        // Ease in and out over the first and last fifth of the move.
        const u = this.gestureT / clip.duration, w = Math.min(1, u * GESTURE_EASE, (1 - u) * GESTURE_EASE);
        mixJoints(out, this.overJ, w, out, RIGHT_ARM_MASK);
      }
    }
    this.lift = lift;
    return out;
  }
}
// A one-shot move eases in over 1/GESTURE_EASE of its length and out over the same at the end.
const GESTURE_EASE = 5;
