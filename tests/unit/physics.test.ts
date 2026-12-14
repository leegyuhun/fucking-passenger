// The physics world runs in Node (Rapier WebAssembly): objects rest where they are placed, a throw flies and lands,
// a hard hit or impact breaks a breakable into its pre-split pieces, the player shoves loose things aside.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld, BROKEN, HELD, RESTING } from '../../src/physics/world';
import { buildCabin } from '../../src/sim/cabin';
import { placeObjects, reachRadius, type PlacedObject } from '../../src/sim/objects';
import { hitDeltaV, hitImpulse, hitImpulseScale, holdPoint, throwArc, throwPitch, throwVelocity } from '../../src/sim/interact';
import { cabinConfig } from '../../src/data/cabin';
import { objectsConfig } from '../../src/data/objects';
import { interactionConfig as icfg } from '../../src/data/interaction';
import { physicsConfig as pcfg } from '../../src/data/physics';
import { movementConfig } from '../../src/data/movement';
import { cameraConfig } from '../../src/data/camera';

const cabin = buildCabin(cabinConfig);
const placed = placeObjects(cabin, cabinConfig, objectsConfig);
const debris = { seconds: 5, max: 40 };
const v = () => ({ x: 0, y: 0, z: 0 });
const run = (w: PhysicsWorld, seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) w.advance(1 / 60); };
const one = (type: string, x: number, y: number, z: number): PlacedObject[] => [{ id: 0, type: objectsConfig.types[type], x, y, z, yaw: 0 }];
const world = (objs: PlacedObject[]) => { const w = new PhysicsWorld(cabin, objs, movementConfig, pcfg, debris); w.setPlayer(0, 0, 0.5); return w; };

// The arc preview stops at closed bin doors too (src/game/run.ts).
const arcSolids = [...cabin.solids, ...cabin.binDoors];
beforeAll(async () => { await initPhysics(); });

describe('physics world', () => {
  it('every placed object settles where it was put and nothing breaks on its own', () => {
    const w = new PhysicsWorld(cabin, placed, movementConfig, pcfg, debris);
    w.setPlayer(0, 0, cabin.spawn.z);
    run(w, 2);
    expect(w.broken).toBe(0);
    for (const o of placed) {
      const k = o.id * 3;
      expect(Math.hypot(w.pos[k] - o.x, w.pos[k + 2] - o.z), `${o.type.id} #${o.id}`).toBeLessThan(0.25);
      expect(w.pos[k + 1]).toBeGreaterThan(0);
    }
    w.dispose();
  });
  it('grab holds the object at the hold point; a throw flies forward and lands on the floor', () => {
    const z = cabin.length - 2, w = world(one('pillow', 0, 0.1, z));
    run(w, 0.3);
    expect(w.grab(0)).toBe(true); expect(w.state[0]).toBe(HELD);
    w.setHold(0, 1.1, z - 0.5, 0); run(w, 0.2);
    expect(w.pos[1]).toBeCloseTo(1.1, 1);
    w.setPlayer(0, 0, z);
    const vel = throwVelocity(0, throwPitch(0, icfg), 'light', icfg, v());
    expect(w.throwHeld(vel, icfg.throw.spin, icfg.throw.ignorePlayerSeconds)).toBe(0);
    expect(w.state[0]).toBe(RESTING); expect(w.thrown).toBe(1);
    run(w, 3);
    expect(z - w.pos[2]).toBeGreaterThan(3); // flew up the aisle
    expect(w.pos[1]).toBeLessThan(0.3);     // and came down
    w.dispose();
  });
  it('grabbing touches nothing on the way to the hand: a plane model right beside the pillow does not break', () => {
    const t = objectsConfig.types, z = 5;
    const objs: PlacedObject[] = [{ id: 0, type: t.pillow, x: 0.2, y: 0.07, z, yaw: 0 }, { id: 1, type: t.planeModel, x: 0.2, y: 0.5, z: z - 0.3, yaw: 0 }];
    const w = world(objs);
    run(w, 0.3);
    w.grab(0); w.setHold(0.2, 1.1, z - 0.3, 0); w.advance(1 / 60);
    run(w, 0.5);
    expect(w.state[1]).toBe(RESTING); expect(w.broken).toBe(0);
    w.dispose();
  });
  it('a punch breaks a bottle into its pieces, which fly and then disappear after the debris time', () => {
    const w = world(one('bottle', 0, 0.2, 4));
    run(w, 0.3);
    const m = w.mass(0), dv = hitDeltaV(icfg, m);
    expect(w.hit(0, hitImpulse(0, icfg, v()), dv, hitImpulseScale(icfg, m))).toBe(true);
    expect(w.state[0]).toBe(BROKEN); expect(w.broken).toBe(1);
    const pieces = objectsConfig.types.bottle.break!.pieces.length;
    w.advance(1 / 60);
    expect(w.activePieces()).toBe(pieces);
    expect([...w.pieceScale].filter((s) => s > 0)).toHaveLength(pieces);
    run(w, debris.seconds + 0.2);
    expect(w.activePieces()).toBe(0);
    w.dispose();
  });
  it('a punch only nudges a suitcase; it does not break and moves a little', () => {
    const w = world(one('suitcase', 0, 0.26, 4));
    run(w, 0.3);
    const m = w.mass(0);
    expect(w.hit(0, hitImpulse(0, icfg, v()), hitDeltaV(icfg, m), hitImpulseScale(icfg, m))).toBe(false);
    run(w, 1);
    expect(4 - w.pos[2]).toBeGreaterThan(0.01); expect(4 - w.pos[2]).toBeLessThan(0.5);
    w.dispose();
  });
  it('a bottle thrown hard into the front bulkhead breaks on impact', () => {
    const w = world(one('bottle', 0, 1.2, 1.5));
    run(w, 0.05);
    w.grab(0); w.setHold(0, 1.2, 1.5, 0); run(w, 0.05);
    w.throwHeld({ x: 0, y: 0, z: -10 }, 0, 0);
    run(w, 0.5);
    expect(w.state[0]).toBe(BROKEN);
    w.dispose();
  });
  it('a bottle falling off a seat does not break', () => {
    const w = world(one('bottle', 0, cabinConfig.seatHeight + 0.2, 4));
    run(w, 1.5);
    expect(w.state[0]).toBe(RESTING);
    w.dispose();
  });
  it('walking into a loose object shoves it aside', () => {
    const w = world(one('backpack', 0, 0.21, 5));
    run(w, 0.3);
    for (let z = 6; z > 4.4; z -= 0.03) { w.setPlayer(0, 0, z); w.advance(1 / 60); }
    run(w, 0.5);
    expect(Math.hypot(w.pos[0], w.pos[2] - 5)).toBeGreaterThan(0.2);
    w.dispose();
  });
  it('the piece pool never shows more than the quality limit', () => {
    const objs = [0, 1, 2, 3, 4].map((i) => ({ id: i, type: objectsConfig.types.bottle, x: -0.3 + i * 0.15, y: 0.2, z: 4, yaw: 0 }));
    const w = new PhysicsWorld(cabin, objs, movementConfig, pcfg, { seconds: 5, max: 10 });
    run(w, 0.3);
    for (let i = 0; i < 5; i++) w.hit(i, hitImpulse(0, icfg, v()), 100, 1);
    w.advance(1 / 60);
    expect(w.broken).toBe(5); expect(w.activePieces()).toBeLessThanOrEqual(10);
    w.dispose();
  });
  it('a throw follows the arc shown while holding, until the arc ends (every type, both views, many directions)', () => {
    // Play check 2026-12-14: "궤적대로 안날아가고 엄한데로 날아가네" — the arc was a point; the thing clipped seat backs.
    const off: string[] = [];
    for (const type of Object.values(objectsConfig.types)) for (const first of [false, true]) for (const yawDeg of [0, 30, 60, 90, -45]) for (const pitch of [-0.2, 0, 0.3]) {
      const bz = 6.9, yaw = yawDeg * Math.PI / 180, w = world([{ id: 0, type, x: 0, y: 0.3, z: bz - 0.5, yaw: 0 }]);
      w.setPlayer(0, 0, bz); run(w, 0.15); w.grab(0);
      const hold = holdPoint(first, 0, 0, bz, yaw, { x: 0, y: cameraConfig.firstPerson.eyeHeight, z: bz }, yaw, pitch, icfg, arcSolids, v());
      for (let i = 0; i < 20; i++) { w.setPlayer(0, 0, bz); w.setHold(hold.x, hold.y, hold.z, yaw); w.advance(1 / 60); }
      const vel = throwVelocity(yaw, throwPitch(pitch, icfg), type.weight, icfg, v()), arc = new Float32Array(icfg.throw.arcPoints * 3);
      const n = throwArc(hold.x, hold.y, hold.z, vel, pcfg.gravity, cabin.height, arcSolids, icfg, arc, reachRadius(type));
      w.throwHeld(vel, icfg.throw.spin, icfg.throw.ignorePlayerSeconds);
      for (let k = 0; k < n - 1; k++) {
        w.advance(icfg.throw.arcStepSeconds);
        const d = Math.hypot(w.pos[0] - arc[k * 3], w.pos[1] - arc[k * 3 + 1], w.pos[2] - arc[k * 3 + 2]);
        if (d > 0.3) { off.push(`${type.id} ${first ? '1p' : '3p'} ${yawDeg}° pitch ${pitch}: ${d.toFixed(2)} m at point ${k}`); break; }
      }
      w.dispose();
    }
    expect(off).toEqual([]);
  });
});
