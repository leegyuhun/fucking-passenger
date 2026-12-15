// Character rig (S9): clip joints → part transforms, the model-to-sim conversion, clip sampling, the model fit, the
// animator and the one-card-at-a-time rule.
import { describe, expect, it } from 'vitest';
import { characterConfig as cc } from '../../src/data/character';
import { ARM_L, ARM_R, HEAD, newPose, PART_COUNT, poseParts, seatPose, standPose, startle, TORSO } from '../../src/sim/character';
import { ARMS_MASK, fitBones, fitPoint, fittedJoints, JOINT_FLOATS, jointsFromPose, mixJoints, partsFromJoints, restJoints, sampleClip, toJoint, type Clip } from '../../src/sim/rig';
import { Animator, clipSet, type ClipSet } from '../../src/sim/animator';
import { topCard } from '../../src/sim/card-slot';

const N = PART_COUNT;
const rotate = (r: Float32Array, k: number, v: [number, number, number]): [number, number, number] => {
  const x = r[k * 4], y = r[k * 4 + 1], z = r[k * 4 + 2], w = r[k * 4 + 3];
  const [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
const sameRot = (a: Float32Array, b: Float32Array, k: number) => {
  const d = Math.abs(a[k * 4] * b[k * 4] + a[k * 4 + 1] * b[k * 4 + 1] + a[k * 4 + 2] * b[k * 4 + 2] + a[k * 4 + 3] * b[k * 4 + 3]);
  expect(d).toBeCloseTo(1, 5);
};
// One-track clip: `part` turns from q0 to q1 over 1 s.
const clip = (name: string, part: number, q0: number[], q1: number[], duration = 1): Clip => {
  const tracks: Clip['tracks'] = new Array(N).fill(null);
  tracks[part] = { times: Float32Array.from([0, duration]), values: Float32Array.from([...q0, ...q1]) };
  return { name, duration, tracks, lift: { times: Float32Array.from([0, duration]), values: Float32Array.from([0, 0.1]) } };
};
const I = [0, 0, 0, 1], s45 = Math.sin(Math.PI / 8), c45 = Math.cos(Math.PI / 8);

describe('rig: joints and parts', () => {
  it('the joints of a pose put every part where the old pose layout did', () => {
    const poses = [standPose(cc, 1, 0, 2, 0.4, 0.3, 1, newPose()), seatPose(cc, 0.5, 0.45, 3, Math.PI, newPose()), startle(standPose(cc, 0, 0, 0, 0, 0, 0, newPose()))];
    for (const p of poses) {
      const aPos = new Float32Array(N * 3), aRot = new Float32Array(N * 4), bPos = new Float32Array(N * 3), bRot = new Float32Array(N * 4);
      poseParts(cc, p, aPos, aRot);
      partsFromJoints(cc, p.x, p.y, p.z, p.yaw, jointsFromPose(p, new Float32Array(JOINT_FLOATS)), bPos, bRot);
      for (let k = 0; k < N; k++) {
        for (let a = 0; a < 3; a++) expect(bPos[k * 3 + a]).toBeCloseTo(aPos[k * 3 + a], 4);
        sameRot(aRot, bRot, k);
      }
    }
  });
  it('a model key turns into the same arm direction in the game frame (the model faces +z, its left is +x)', () => {
    // Idle: the model's left arm 45° down from sideways (about z). In the game the left side is -x and the arm
    // hangs along -y at rest, so it ends up 45° out to -x.
    const q = toJoint(ARM_L, 0, 0, -s45, c45, { x: 0, y: 0, z: 0, w: 1 });
    const j = restJoints(new Float32Array(JOINT_FLOATS)); j.set([q.x, q.y, q.z, q.w], ARM_L * 4);
    const pos = new Float32Array(N * 3), rot = new Float32Array(N * 4);
    partsFromJoints(cc, 0, 1, 0, 0, j, pos, rot);
    const [x, y, z] = rotate(rot, ARM_L, [0, -1, 0]);
    expect(x).toBeCloseTo(-Math.SQRT1_2, 4); expect(y).toBeCloseTo(-Math.SQRT1_2, 4); expect(z).toBeCloseTo(0, 4);
    // The model's right arm mirrors it to +x.
    const r = toJoint(ARM_R, 0, 0, s45, c45, { x: 0, y: 0, z: 0, w: 1 });
    j.set([r.x, r.y, r.z, r.w], ARM_R * 4); partsFromJoints(cc, 0, 1, 0, 0, j, pos, rot);
    expect(rotate(rot, ARM_R, [0, -1, 0])[0]).toBeCloseTo(Math.SQRT1_2, 4);
  });
  it('the head stays on the neck whatever the torso does', () => {
    const p = standPose(cc, 0, 0, 0, 0, 0, 0, newPose()); p.lean = 0.6;
    const pos = new Float32Array(N * 3), rot = new Float32Array(N * 4);
    partsFromJoints(cc, 0, 1, 0, 0, jointsFromPose(p, new Float32Array(JOINT_FLOATS)), pos, rot);
    const d = Math.hypot(pos[HEAD * 3] - pos[TORSO * 3], pos[HEAD * 3 + 1] - pos[TORSO * 3 + 1], pos[HEAD * 3 + 2] - pos[TORSO * 3 + 2]);
    expect(d).toBeCloseTo(cc.torso.height / 2 + cc.neckGap + cc.headRadius, 4);
  });
});

describe('rig: clips', () => {
  const turn = clip('turn', ARM_R, I, [0, 0, Math.sin(Math.PI / 4), Math.cos(Math.PI / 4)]);
  it('samples between keys, wraps when looping, holds the last key when not, and gives parts without a track their rest', () => {
    const j = new Float32Array(JOINT_FLOATS), want = { x: 0, y: 0, z: 0, w: 1 };
    sampleClip(turn, 0.5, false, j);
    toJoint(ARM_R, 0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8), want);
    expect(j[ARM_R * 4 + 2]).toBeCloseTo(want.z, 4); expect(j[ARM_R * 4 + 3]).toBeCloseTo(want.w, 4);
    const looped = new Float32Array(JOINT_FLOATS); sampleClip(turn, 1.5, true, looped);
    expect(Array.from(looped)).toEqual(Array.from(j));
    const held = new Float32Array(JOINT_FLOATS); sampleClip(turn, 3, false, held);
    toJoint(ARM_R, 0, 0, Math.sin(Math.PI / 4), Math.cos(Math.PI / 4), want);
    expect(held[ARM_R * 4 + 2]).toBeCloseTo(want.z, 4);
    toJoint(TORSO, 0, 0, 0, 1, want);
    expect(j[TORSO * 4 + 3]).toBeCloseTo(want.w, 6);
    expect(sampleClip(turn, 0.5, false, j)).toBeCloseTo(0.05, 6);
  });
  it('mixing with a mask moves only the masked joints', () => {
    const a = restJoints(new Float32Array(JOINT_FLOATS)), b = new Float32Array(JOINT_FLOATS);
    sampleClip(clip('all', TORSO, [0, 0, 0.6, 0.8], [0, 0, 0.6, 0.8]), 0, false, b);
    b.set([0, 0.6, 0, 0.8], ARM_L * 4);
    const out = mixJoints(a, b, 1, new Float32Array(JOINT_FLOATS), ARMS_MASK);
    expect(Array.from(out.slice(TORSO * 4, TORSO * 4 + 4))).toEqual(Array.from(a.slice(TORSO * 4, TORSO * 4 + 4)));
    expect(out[ARM_L * 4 + 1]).toBeCloseTo(0.6, 5);
  });
});

describe('rig: model fit', () => {
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });
  const bounds = [box(-0.1, 0, -0.07, 0.1, 0.2, 0.07), box(-0.2, 0, -0.18, 0.2, 0.4, 0.2), box(0, -0.03, -0.03, 0.12, 0.03, 0.03), box(-0.12, -0.03, -0.03, 0, 0.03, 0.03), box(-0.04, -0.17, -0.05, 0.04, 0, 0.05), box(-0.04, -0.17, -0.05, 0.04, 0, 0.05)];
  it('stretches each bone mesh over its part: torso from the hips up, arms out from the shoulder, legs down to the sole', () => {
    const f = fitBones(cc, bounds), v = { x: 0, y: 0, z: 0 };
    fitPoint(f[TORSO], 0.1, 0.2, 0.07, v);
    expect(v.x).toBeCloseTo(cc.torso.width / 2, 5); expect(v.y).toBeCloseTo(cc.torso.height, 5); expect(v.z).toBeCloseTo(cc.torso.depth / 2, 5);
    expect(fitPoint(f[ARM_L], 0.12, 0, 0, v).x).toBeCloseTo(cc.arm.length, 5);
    expect(fitPoint(f[ARM_R], -0.12, 0, 0, v).x).toBeCloseTo(-cc.arm.length, 5);
    expect(fitPoint(f[4], 0, -0.17, 0, v).y).toBeCloseTo(-cc.leg.length, 5);
    // A wider body type widens torso and legs, not the height.
    const wide = fitBones(cc, bounds, 1.2);
    expect(wide[TORSO].scale.x).toBeCloseTo(f[TORSO].scale.x * 1.2, 6); expect(wide[TORSO].scale.y).toBeCloseTo(f[TORSO].scale.y, 6);
  });
  it('the fitted joints are mirror images left and right, at the hips and shoulders of the part layout', () => {
    const j = fittedJoints(cc);
    expect(j[ARM_L].x).toBeCloseTo(-j[ARM_R].x, 6); expect(j[4].x).toBeCloseTo(-j[5].x, 6);
    expect(j[TORSO].y).toBeCloseTo(cc.leg.length, 6);
  });
});

describe('animator', () => {
  const still = (name: string) => clip(name, TORSO, I, I);
  const clips: ClipSet = {
    idle: still('idle'), walk: still('walk'), run: still('run'), sit: still('sit'), jump: still('jump'), fall: still('fall'),
    punch: clip('punch', ARM_R, I, [0.6, 0, 0, 0.8], 0.5), throw: clip('throw', ARM_R, I, [0.6, 0, 0, 0.8], 0.5), hold: clip('hold', ARM_L, [0, 0.5, 0, 0.866], [0, 0.5, 0, 0.866]),
  };
  it('finds every clip the data names, and refuses a missing one', () => {
    const byName = new Map(Object.values(clips).map((c) => [c.name, c]));
    expect(() => clipSet({ ...cc.animation, clips: { ...cc.animation.clips, idle: 'idle', walk: 'walk', run: 'run', sit: 'sit', jump: 'jump', fall: 'fall', punch: 'punch', throw: 'throw', hold: 'hold' } }, byName)).not.toThrow();
    expect(() => clipSet({ ...cc.animation, clips: { ...cc.animation.clips, idle: 'nap' } }, byName)).toThrow(/nap/);
  });
  it('seated hands rest on the lap: both arms reach forward and down, never out to the side', () => {
    const a = new Animator(clips, { ...cc.animation, blendSeconds: 0 });
    const j = a.update(0.1, 'sit', 0, false), pos = new Float32Array(N * 3), rot = new Float32Array(N * 4);
    partsFromJoints(cc, 0, 1, 0, 0, j, pos, rot);
    for (const k of [ARM_L, ARM_R]) {
      const [x, y, z] = rotate(rot, k, [0, -1, 0]);
      expect(z).toBeLessThan(-0.5); expect(y).toBeLessThan(0); expect(Math.abs(x)).toBeLessThan(0.1);
    }
  });
  it('cross-fades from the pose it had when the motion changes', () => {
    const a = new Animator(clips, { ...cc.animation, blendSeconds: 0.2 });
    a.update(0.1, 'sit', 0, false); a.update(0.5, 'sit', 0, false);
    const before = Array.from(a.joints);
    const j = a.update(0.1, 'idle', 0, false);
    // Halfway: between the lap arms and the idle (rest) arms.
    expect(j[ARM_L * 4]).not.toBeCloseTo(before[ARM_L * 4], 3);
    expect(Math.abs(j[ARM_L * 4])).toBeLessThan(Math.abs(before[ARM_L * 4]));
  });
  it('a punch plays once on the right arm and then lets go', () => {
    const a = new Animator(clips, { ...cc.animation, blendSeconds: 0 });
    a.update(0.1, 'idle', 0, false);
    const rest = Array.from(a.joints);
    a.play('punch');
    const mid = Array.from(a.update(0.25, 'idle', 0, false));
    expect(mid[ARM_R * 4]).not.toBeCloseTo(rest[ARM_R * 4], 3);
    expect(mid[ARM_L * 4]).toBeCloseTo(rest[ARM_L * 4], 6);
    const after = Array.from(a.update(0.5, 'idle', 0, false));
    expect(after[ARM_R * 4]).toBeCloseTo(rest[ARM_R * 4], 6);
  });
  it('holding eases both arms into the carry pose', () => {
    const a = new Animator(clips, { ...cc.animation, blendSeconds: 0.2 });
    a.update(0.1, 'idle', 0, false);
    const half = a.update(0.1, 'idle', 0, true)[ARM_L * 4 + 1], full = a.update(0.2, 'idle', 0, true)[ARM_L * 4 + 1];
    expect(Math.abs(half)).toBeGreaterThan(0); expect(Math.abs(full)).toBeGreaterThan(Math.abs(half));
  });
});

describe('card slot: one card at a time', () => {
  it('a banner outranks the guide, the guide outranks the start card', () => {
    expect(topCard({ banner: true, guide: true, missions: true })).toBe('banner');
    expect(topCard({ banner: false, guide: true, missions: true })).toBe('guide');
    expect(topCard({ banner: false, guide: false, missions: true })).toBe('missions');
    expect(topCard({ banner: false, guide: false, missions: false })).toBeNull();
  });
});
