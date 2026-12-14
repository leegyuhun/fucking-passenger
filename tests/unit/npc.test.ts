// Passengers (pure): the character pose, the noise field, the state machine (calm → surprised → panic → calm,
// knocked out → getting up), walking back to the seat, and the knock-out rules.
import { describe, expect, it } from 'vitest';
import { Quat as PcQuat } from 'playcanvas';
import { buildCabin } from '../../src/sim/cabin';
import { ARM_L, blendParts, HEAD, joints, LEG_L, newPose, PART_COUNT, partMass, poseParts, seatPose, standingHeight, standPose, TORSO } from '../../src/sim/character';
import { rotateVec } from '../../src/sim/geom';
import { faceOf, fleeTarget, groundUnder, impactKnock, impactKnocksOut, knockOut, NoiseField, npcGeometry, NPC_GET_UP, placeNpcs, punchKnock, pushOutOfNpcs, updateNpc, type NoiseSample } from '../../src/sim/npc';
import { cabinConfig } from '../../src/data/cabin';
import { characterConfig as cc } from '../../src/data/character';
import { npcsConfig as cfg } from '../../src/data/npcs';

const cabin = buildCabin(cabinConfig), geo = npcGeometry(cabin, cabinConfig, 0.9);
const quiet: NoiseSample = { level: 0, x: 0, z: 0 };
const loud = (level: number, z: number): NoiseSample => ({ level, x: 0, z });
const fresh = () => placeNpcs(cabin, cabinConfig, cfg, cc.torso.depth);
const run = (fn: () => void, seconds: number, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) fn(); };

describe('character pose', () => {
  const pos = new Float32Array(PART_COUNT * 3), rot = new Float32Array(PART_COUNT * 4);
  it('standing: feet on the ground, head on top, the whole body as tall as the data says (2.5 heads)', () => {
    poseParts(cc, standPose(cc, 1, 0, 2, 0, 0, 0, newPose()), pos, rot);
    const headTop = pos[HEAD * 3 + 1] + cc.headRadius, legBottom = pos[LEG_L * 3 + 1] - cc.leg.length / 2;
    expect(legBottom).toBeCloseTo(0, 5);
    expect(headTop).toBeCloseTo(standingHeight(cc), 5);
    expect(standingHeight(cc) / (cc.headRadius * 2)).toBeGreaterThan(2.3);
    expect(standingHeight(cc) / (cc.headRadius * 2)).toBeLessThan(2.8);
    expect(pos[TORSO * 3]).toBeCloseTo(1); expect(pos[TORSO * 3 + 2]).toBeCloseTo(2);
  });
  it('the ragdoll joints start closed: each anchor lands on the same point from both parts, in any pose', () => {
    const p = seatPose(cc, 0.5, 0.45, 3, 0.7, newPose()); p.lean = 0.3; p.armL = 2.4; p.spreadR = 0.5; p.legL = 1.2;
    poseParts(cc, p, pos, rot);
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
    for (const j of joints(cc)) {
      const qa = { x: rot[j.parent * 4], y: rot[j.parent * 4 + 1], z: rot[j.parent * 4 + 2], w: rot[j.parent * 4 + 3] };
      const qb = { x: rot[j.child * 4], y: rot[j.child * 4 + 1], z: rot[j.child * 4 + 2], w: rot[j.child * 4 + 3] };
      rotateVec(qa, j.a.x, j.a.y, j.a.z, a); rotateVec(qb, j.b.x, j.b.y, j.b.z, b);
      const d = Math.hypot(pos[j.parent * 3] + a.x - pos[j.child * 3] - b.x, pos[j.parent * 3 + 1] + a.y - pos[j.child * 3 + 1] - b.y, pos[j.parent * 3 + 2] + a.z - pos[j.child * 3 + 2] - b.z);
      expect(d, `joint ${j.parent}-${j.child}`).toBeLessThan(1e-5);
    }
  });
  it('a positive arm pitch swings the arm forward (toward -z when facing the nose), like the engine would', () => {
    const p = standPose(cc, 0, 0, 0, 0, 0, 0, newPose()); p.armL = Math.PI / 2;
    poseParts(cc, p, pos, rot);
    const shoulderZ = 0, armZ = pos[ARM_L * 3 + 2];
    expect(armZ).toBeLessThan(shoulderZ - cc.arm.length / 3);
    // Rotation matches PlayCanvas Euler (x = 90°) for the same limb.
    const q = new PcQuat().setFromEulerAngles(90, 0, 0);
    for (const [k, v] of [['x', q.x], ['y', q.y], ['z', q.z], ['w', q.w]] as const) expect(rot[ARM_L * 4 + 'xyzw'.indexOf(k)]).toBeCloseTo(v, 5);
  });
  it('seated: the hips sit on the cushion and the legs point forward', () => {
    poseParts(cc, seatPose(cc, 0.7, cabinConfig.seatHeight, 5, 0, newPose()), pos, rot);
    expect(pos[TORSO * 3 + 1] - cc.torso.height / 2).toBeCloseTo(cabinConfig.seatHeight + cc.leg.radius, 5);
    expect(pos[LEG_L * 3 + 2]).toBeLessThan(5 - cc.leg.length / 3);
  });
  it('blend goes from one set of transforms to the other', () => {
    const p2 = new Float32Array(pos.length), r2 = new Float32Array(rot.length), out = new Float32Array(pos.length), outR = new Float32Array(rot.length);
    poseParts(cc, standPose(cc, 0, 0, 0, 0, 0, 0, newPose()), pos, rot);
    poseParts(cc, standPose(cc, 2, 0, 0, 1, 0, 0, newPose()), p2, r2);
    blendParts(pos, rot, p2, r2, 0, out, outR); expect(out[0]).toBeCloseTo(0);
    blendParts(pos, rot, p2, r2, 1, out, outR); expect(out[0]).toBeCloseTo(2); expect(outR[1]).toBeCloseTo(r2[1], 5);
    blendParts(pos, rot, p2, r2, 0.5, out, outR); expect(out[0]).toBeCloseTo(1);
  });
  it('part masses add up to the body mass', () => {
    let m = 0; for (let p = 0; p < PART_COUNT; p++) m += partMass(cc, p);
    expect(m).toBeCloseTo(cc.mass, 5);
  });
});

describe('noise', () => {
  it('fades with distance and time, and the loudest event wins', () => {
    const f = new NoiseField(cfg.noise), out = { level: 0, x: 0, z: 0 };
    f.add('break', 0, 5);
    expect(f.sample(0, 5, out).level).toBeCloseTo(cfg.noise.amount.break);
    const near = f.sample(0, 6, out).level, far = f.sample(0, 8, out).level;
    expect(near).toBeGreaterThan(far);
    expect(f.sample(0, 5 + cfg.noise.radius + 0.1, out).level).toBe(0);
    f.step(cfg.noise.seconds / 2);
    expect(f.sample(0, 5, out).level).toBeCloseTo(cfg.noise.amount.break / 2);
    f.add('throw', 0, 4);
    f.sample(0, 4, out); expect(out.z).toBe(4); expect(out.level).toBeCloseTo(cfg.noise.amount.throw); // the louder one here
    f.step(cfg.noise.seconds);
    expect(f.sample(0, 5, out).level).toBe(0);
  });
  it('keeps a fixed number of events (the oldest are overwritten)', () => {
    const f = new NoiseField(cfg.noise), out = { level: 0, x: 0, z: 0 };
    f.add('knockOut', 0, 1);
    for (let i = 0; i < cfg.noise.capacity; i++) f.add('throw', 0, 9);
    expect(f.sample(0, 1, out).level).toBe(0);
  });
});

describe('passenger state machine', () => {
  it('every passenger starts calm in its seat; sleepers show a sleeping face', () => {
    const ns = fresh();
    expect(ns).toHaveLength(cfg.placements.length + cfg.pilots.length + cfg.staff.length);
    expect(ns.filter((n) => n.cockpit).map((n) => n.type.id).sort()).toEqual(['captain', 'copilot']);
    for (const n of ns) { expect(n.state).toBe('calm'); expect(n.seated).toBe(true); }
    const sleeper = ns.find((n) => n.type.sleeps)!;
    expect(faceOf(sleeper)).toBe('sleep');
  });
  it('a little noise surprises an ordinary passenger, who calms down again; a lot makes them panic and run', () => {
    const [n] = fresh().filter((x) => x.type.id === 'ordinary');
    updateNpc(n, 1 / 60, loud(n.type.surpriseAt + 0.01, n.z + 1), 0, geo, cfg);
    expect(n.state).toBe('surprised');
    run(() => updateNpc(n, 1 / 60, quiet, 0, geo, cfg), n.type.surprisedSeconds + 0.1);
    expect(n.state).toBe('calm'); expect(n.seated).toBe(true);
    updateNpc(n, 1 / 60, loud(n.type.panicAt + 0.01, n.z + 1), 0, geo, cfg);
    expect(n.state).toBe('panic');
    run(() => updateNpc(n, 1 / 60, quiet, 0, geo, cfg), 2);
    expect(n.seated).toBe(false);
    expect(Math.abs(n.x)).toBeLessThanOrEqual(geo.aisleHalf);   // out in the aisle
    expect(n.fleeZ).toBe(geo.frontZ);                            // away from the noise behind
  });
  it('a sleeper ignores what makes a coward panic', () => {
    const ns = fresh(), coward = ns.find((x) => x.type.id === 'coward')!, sleeper = ns.find((x) => x.type.sleeps)!;
    const noise = loud(coward.type.panicAt + 0.01, 0);
    updateNpc(coward, 1 / 60, noise, 0, geo, cfg); updateNpc(sleeper, 1 / 60, noise, 0, geo, cfg);
    expect(coward.state).toBe('panic'); expect(sleeper.state).toBe('calm');
  });
  it('after panicking they walk back and sit down in their own seat', () => {
    const [n] = fresh();
    updateNpc(n, 1 / 60, loud(5, n.z - 1), 0, geo, cfg);
    run(() => updateNpc(n, 1 / 60, quiet, 0, geo, cfg), n.type.panicSeconds + 12);
    expect(n.state).toBe('calm'); expect(n.seated).toBe(true);
    expect(n.x).toBeCloseTo(n.seatX); expect(n.z).toBeCloseTo(n.seatZ);
  });
  it('knocked out: nothing happens while the ragdoll moves or is held; once it lies still the knock-out runs out and they get up', () => {
    const [n] = fresh();
    knockOut(n);
    expect(n.state).toBe('out'); expect(faceOf(n)).toBe('out');
    run(() => updateNpc(n, 1 / 60, quiet, Infinity, geo, cfg), 20);
    expect(n.state).toBe('out');
    run(() => updateNpc(n, 1 / 60, quiet, 3, geo, cfg), 20);
    expect(n.state).toBe('out');
    let got = 0;
    run(() => { if (updateNpc(n, 1 / 60, quiet, 0, geo, cfg) === NPC_GET_UP) got++; }, cfg.rest.seconds + n.type.knockoutSeconds + 0.1);
    expect(got).toBe(1); expect(n.state).toBe('up');
    run(() => updateNpc(n, 1 / 60, quiet, 0, geo, cfg), cfg.getUpSeconds + 0.05);
    expect(n.state).toBe('panic');
  });
  it('a passenger that landed on the far side climbs back over the seats into the aisle and returns to its seat', () => {
    const [n] = fresh();
    n.seated = false; n.state = 'calm'; n.x = -geo.blockOuter + 0.2; n.z = cabin.rowZ[2] + 0.2; n.y = groundUnder(geo, n.x, n.z);
    expect(n.y).toBe(cabinConfig.seatHeight);
    run(() => updateNpc(n, 1 / 60, quiet, 0, geo, cfg), 20);
    expect(n.seated).toBe(true); expect(n.x).toBeCloseTo(n.seatX);
  });
  it('panic runs to the end away from the noise', () => {
    expect(fleeTarget(5, 7, geo)).toBe(geo.frontZ);
    expect(fleeTarget(5, 3, geo)).toBe(geo.rearZ);
  });
});

describe('knock-out rules', () => {
  const k = cfg.knockout;
  it('a pillow does not knock anyone out; a thrown bottle, backpack or person does', () => {
    expect(impactKnocksOut(12, 0.35, k)).toBe(false);
    expect(impactKnocksOut(9, 0.9, k)).toBe(true);
    expect(impactKnocksOut(9, 2.5, k)).toBe(true);
    expect(impactKnocksOut(1, 45, k)).toBe(false); // a slow lean is not a hit
    expect(impactKnocksOut(4, 45, k)).toBe(true);
  });
  it('knock velocities point the right way and are capped', () => {
    const v = { x: 0, y: 0, z: 0 };
    punchKnock(0, k, v); expect(v.z).toBeLessThan(0); expect(v.y).toBe(k.hitUp);
    impactKnock(0, 0, -100, k, v); expect(Math.hypot(v.x, v.z)).toBeCloseTo(k.maxSpeed); expect(v.z).toBeLessThan(0);
  });
  it('standing passengers block the player; seated ones do not matter', () => {
    const ns = fresh(); ns[0].seated = false; ns[0].x = 0; ns[0].z = 5;
    const p = { x: 0.05, z: 5 };
    pushOutOfNpcs(p, 0.26, ns, 0.24);
    expect(Math.hypot(p.x, p.z - 5)).toBeCloseTo(0.5);
  });
});
