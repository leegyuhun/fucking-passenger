// Passenger bodies in the Rapier world (Node): a punch turns a seated passenger into a ragdoll that flies and lands,
// a thrown bottle or a thrown passenger knocks out someone upright, recovery returns them upright, a grabbed passenger
// dangles and flies when thrown, and quality caps how many ragdolls simulate.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld, EV_KNOCKOUT } from '../../src/physics/world';
import { RAGDOLL_HELD } from '../../src/physics/groups';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildCabin } from '../../src/sim/cabin';
import { newPose, PART_COUNT, poseParts, seatPose, standPose } from '../../src/sim/character';
import { placeNpcs, punchKnock } from '../../src/sim/npc';
import { throwPitch, throwVelocity } from '../../src/sim/interact';
import type { PlacedObject } from '../../src/sim/objects';
import { cabinConfig } from '../../src/data/cabin';
import { characterConfig as cc } from '../../src/data/character';
import { npcsConfig } from '../../src/data/npcs';
import { objectsConfig } from '../../src/data/objects';
import { interactionConfig as icfg } from '../../src/data/interaction';
import { physicsConfig as pcfg } from '../../src/data/physics';
import { movementConfig } from '../../src/data/movement';

const cabin = buildCabin(cabinConfig);
const npcs = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth);
const v = () => ({ x: 0, y: 0, z: 0 });
const run = (w: PhysicsWorld, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) w.advance(1 / 60); };
const setup = (count: number, ragdollMax = 8) => ({ shape: cc, count, ragdollMax, ragdoll: npcsConfig.ragdoll, restSpeed: npcsConfig.rest.speed, landSpeed: npcsConfig.landSpeed, knockout: npcsConfig.knockout });
const pos = (n: number) => new Float32Array(n * PART_COUNT * 3), rot = (n: number) => new Float32Array(n * PART_COUNT * 4);

/** A world with passengers seated as in the data (or standing at the given spots). */
function world(objs: PlacedObject[], spots: { x: number; z: number; seated: boolean }[], ragdollMax = 8) {
  const w = new PhysicsWorld(cabin, objs, movementConfig, pcfg, { seconds: 5, max: 40 }, setup(spots.length, ragdollMax));
  const p = pos(spots.length), r = rot(spots.length);
  spots.forEach((s, i) => {
    const pose = s.seated ? seatPose(cc, s.x, cabinConfig.seatHeight, s.z, 0, newPose()) : standPose(cc, s.x, 0, s.z, 0, 0, 0, newPose());
    poseParts(cc, pose, p, r, i * PART_COUNT);
    w.people!.placeUpright(i, p, r);
  });
  w.setPlayer(0, 0, cabin.length - 0.5);
  return w;
}
const torso = (w: PhysicsWorld, i: number) => w.people!.torso(i, v());
/** Passenger i's part colliders (private in the class; read here only to check their collision groups). */
const parts = (w: PhysicsWorld, i: number): RAPIER.Collider[] => (w.people as unknown as { colliders: RAPIER.Collider[] }).colliders.slice(i * PART_COUNT, (i + 1) * PART_COUNT);

beforeAll(async () => { await initPhysics(); });

describe('passenger bodies', () => {
  it('upright passengers stay put; nothing is knocked out on its own', () => {
    const w = world([], npcs.map((n) => ({ x: n.seatX, z: n.seatZ, seated: true })));
    run(w, 2);
    expect(w.people!.activeRagdolls()).toBe(0);
    for (let i = 0; i < npcs.length; i++) expect(w.people!.out[i]).toBe(0);
    w.dispose();
  });
  it('a punch knocks a seated passenger out of the seat: the ragdoll flies, lands on the floor or seats and comes to rest', () => {
    const n = npcs[0], w = world([], [{ x: n.seatX, z: n.seatZ, seated: true }]);
    run(w, 0.1);
    const before = torso(w, 0);
    // Punch from the aisle toward the window side the passenger sits on.
    const yaw = n.seatX < 0 ? Math.PI / 2 : -Math.PI / 2;
    w.people!.knockOut(0, punchKnock(yaw, npcsConfig.knockout, v()));
    expect(w.people!.out[0]).toBe(1);
    run(w, 0.25);
    const mid = torso(w, 0);
    expect(Math.hypot(mid.x - before.x, mid.y - before.y, mid.z - before.z)).toBeGreaterThan(0.3);
    run(w, 4);
    const after = torso(w, 0);
    expect(after.y).toBeGreaterThan(0); expect(after.y).toBeLessThan(cabinConfig.backHeight + 0.3);
    expect(Math.abs(after.x)).toBeLessThan(cabin.halfWidth);
    expect(w.people!.torsoSpeed[0]).toBeLessThan(npcsConfig.rest.speed);
    w.dispose();
  });
  it('a bottle thrown at a standing passenger knocks them out; a pillow does not', () => {
    for (const [type, expectOut] of [['bottle', 1], ['pillow', 0]] as const) {
      const z = 5, w = world([{ id: 0, type: objectsConfig.types[type], x: 0, y: 1.2, z: z + 1.5, yaw: 0 }], [{ x: 0, z, seated: false }]);
      run(w, 0.05);
      w.grab(0); w.setHold(0, 1.25, z + 1.5, 0); run(w, 0.05);
      w.throwHeld({ x: 0, y: 0.5, z: -9 }, 0, 0, npcsConfig.knockout.launchSeconds);
      run(w, 0.6);
      expect(w.people!.out[0], type).toBe(expectOut);
      if (expectOut) {
        let ko = 0; for (let e = 0; e < w.eventCount; e++) if (w.eventKind[w.eventAt(e)] === EV_KNOCKOUT) ko++;
        expect(ko).toBe(1);
      }
      w.dispose();
    }
  });
  it('a grabbed passenger dangles from the hand and, thrown, flies up the aisle and knocks out someone standing there', () => {
    const w = world([], [{ x: 0, z: 8, seated: false }, { x: 0, z: 5, seated: false }]);
    run(w, 0.1);
    expect(w.people!.grab(0)).toBe(true);
    expect(w.holding()).toBe(true);
    w.people!.setHold(0, 1.1, 7.4, 0);
    run(w, 0.5);
    const t = torso(w, 0);
    expect(t.y).toBeCloseTo(1.1, 1); expect(t.z).toBeCloseTo(7.4, 1);
    expect(w.people!.out[1]).toBe(0); // carried passengers touch nothing
    const vel = throwVelocity(0, throwPitch(0, icfg), 'normal', icfg, v());
    expect(w.people!.throwHeld(vel, icfg.throw.spin * 0.5, icfg.throw.ignorePlayerSeconds, npcsConfig.knockout.launchSeconds)).toBe(0);
    expect(w.people!.thrown).toBe(1); expect(w.holding()).toBe(false);
    run(w, 1.5);
    expect(w.people!.out[1]).toBe(1);
    expect(torso(w, 0).z).toBeLessThan(6.5);
    w.dispose();
  });
  it('a passenger running into a suitcase shoves it and is not knocked out by it (only a flying thing, fast relative to them, knocks out)', () => {
    const w = world([{ id: 0, type: objectsConfig.types.suitcase, x: 0, y: 0.26, z: 4, yaw: 0 }], [{ x: 0, z: 5.2, seated: false }]);
    run(w, 0.3);
    const p = pos(1), r = rot(1), pose = newPose();
    for (let t = 0, z = 5.2; t < 1.5; t += 1 / 60) {
      z -= npcsConfig.types.coward.fleeSpeed / 60;
      poseParts(cc, standPose(cc, 0, 0, z, 0, t, 1, pose), p, r);
      w.people!.setPose(0, p, r); w.advance(1 / 60);
    }
    expect(w.pos[2]).toBeLessThan(3.5);     // shoved ahead
    expect(w.people!.out[0]).toBe(0);       // still upright
    w.dispose();
  });
  it('only launched things knock out: the same bottle shoved at the same speed without being thrown does not', () => {
    const z = 5, w = world([{ id: 0, type: objectsConfig.types.bottle, x: 0, y: 1.2, z: z + 1.5, yaw: 0 }], [{ x: 0, z, seated: false }]);
    run(w, 0.05);
    w.grab(0); w.setHold(0, 1.25, z + 1.5, 0); run(w, 0.05);
    w.throwHeld({ x: 0, y: 0.5, z: -9 }, 0, 0, 0);
    run(w, 0.6);
    expect(w.people!.out[0]).toBe(0);
    w.dispose();
  });
  it('a chain: a thrown suitcase launches a backpack into a passenger, who is knocked out', () => {
    const t = objectsConfig.types, z = 5;
    const w = world([{ id: 0, type: t.suitcase, x: 0, y: 0.8, z: z + 2.4, yaw: 0 }, { id: 1, type: t.backpack, x: 0, y: 0.21, z: z + 1.2, yaw: 0 }], [{ x: 0, z, seated: false }]);
    run(w, 0.2);
    w.grab(0); w.setHold(0, 0.3, z + 2.4, 0); run(w, 0.05);
    w.throwHeld({ x: 0, y: 0, z: -8 }, 0, 0, npcsConfig.knockout.launchSeconds);
    let backpackLaunched = 0;
    for (let t = 0; t < 1; t += 1 / 60) { w.advance(1 / 60); backpackLaunched = Math.max(backpackLaunched, w.launched[1]); }
    expect(backpackLaunched).toBeGreaterThan(0);   // the suitcase passed its launch on to the backpack
    expect(w.people!.out[0]).toBe(1);
    // Scoring depth: the thrown suitcase is step 1 (it hits directly at depth 1, or through the backpack at depth 2);
    // the knocked-out passenger passes on one deeper, and things their ragdoll then bumps one deeper again.
    const ev = Array.from({ length: w.eventCount }, (_, e) => w.eventAt(e)).find((j) => w.eventKind[j] === EV_KNOCKOUT)!;
    expect([1, 2]).toContain(w.eventDepth[ev]);
    expect(w.people!.chain[0]).toBe(w.eventDepth[ev] + 1);
    expect(w.chain[1]).toBeGreaterThanOrEqual(2);
    w.dispose();
  });
  it('recovery turns the ragdoll off and the upright body back on where the game puts it', () => {
    const w = world([], [{ x: 0, z: 5, seated: false }]);
    w.people!.knockOut(0, { x: 0, y: 0, z: -3 });
    run(w, 2);
    const t = torso(w, 0);
    w.people!.recover(0);
    expect(w.people!.out[0]).toBe(0);
    const p = pos(1), r = rot(1);
    poseParts(cc, standPose(cc, t.x, 0, t.z, 0, 0, 0, newPose()), p, r);
    w.people!.placeUpright(0, p, r);
    run(w, 0.5);
    expect(torso(w, 0).y).toBeCloseTo(p[1], 3);
    expect(w.people!.activeRagdolls()).toBe(0);
    w.dispose();
  });
  it('a passenger grabbed again right after a throw stays held: the throw grace ending does not give them collisions back', () => {
    const w = world([], [{ x: 0, z: 5, seated: false }]);
    run(w, 0.1);
    w.people!.grab(0); w.people!.setHold(0, 1.2, 5, 0); run(w, 0.1);
    w.people!.throwHeld({ x: 0, y: 0.5, z: -1 }, 0, 0.35, npcsConfig.knockout.launchSeconds);
    run(w, 0.1);
    expect(w.people!.grab(0)).toBe(true);
    run(w, 0.6);
    for (const c of parts(w, 0)) expect(c.collisionGroups()).toBe(RAGDOLL_HELD);
    w.dispose();
  });
  it('the ragdoll cap never freezes a flying ragdoll: it waits until they lie still', () => {
    const w = world([], [{ x: 0, z: 3, seated: false }, { x: 0, z: 6, seated: false }], 1);
    w.people!.knockOut(0, { x: 0, y: 4, z: -2 }); w.people!.knockOut(1, { x: 0, y: 4, z: 2 });
    run(w, 0.1);
    expect(w.people!.activeRagdolls()).toBe(2);
    run(w, 4);
    expect(w.people!.activeRagdolls()).toBe(1);
    w.dispose();
  });
  it('parts of one passenger never touch each other; parts of two passengers do', () => {
    const w = world([], [{ x: 0, z: 3, seated: false }, { x: 0, z: 6, seated: false }]);
    const a = parts(w, 0), b = parts(w, 1), h = w.people!.hooks;
    expect(h.filterContactPair(a[2].handle, a[4].handle, 0, 0)).toBeNull();
    expect(h.filterContactPair(a[1].handle, a[3].handle, 0, 0)).toBeNull();
    expect(h.filterContactPair(a[2].handle, b[2].handle, 0, 0)).toBe(RAPIER.SolverFlags.COMPUTE_IMPULSE);
    w.dispose();
  });
  it('only ragdollMax ragdolls simulate; extra knock-outs freeze the oldest still one in place', () => {
    const spots = [0, 1, 2, 3].map((k) => ({ x: 0, z: 2 + k * 1.5, seated: false }));
    const w = world([], spots, 2);
    for (let i = 0; i < 4; i++) { w.people!.knockOut(i, { x: 0, y: 0, z: 0 }); run(w, 1.5); }
    expect(w.people!.activeRagdolls()).toBe(2);
    for (let i = 0; i < 4; i++) expect(w.people!.out[i]).toBe(1);
    const frozen = torso(w, 0);
    run(w, 1);
    expect(torso(w, 0)).toEqual(frozen);
    w.dispose();
  });
});
