// S3 physics: closed bin doors hold the luggage in; opening one tips it out toward the aisle, onto whoever sits below
// (knocked out: tipped-out luggage counts as launched); a broken liquid container reports which object broke.
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld, EV_BREAK, BROKEN } from '../../src/physics/world';
import { buildCabin } from '../../src/sim/cabin';
import { insideBin } from '../../src/sim/bins';
import { newPose, PART_COUNT, poseParts, seatPose } from '../../src/sim/character';
import { placeNpcs } from '../../src/sim/npc';
import { placeObjects } from '../../src/sim/objects';
import { cabinConfig } from '../../src/data/cabin';
import { objectsConfig } from '../../src/data/objects';
import { npcsConfig } from '../../src/data/npcs';
import { binsConfig } from '../../src/data/bins';
import { characterConfig as cc } from '../../src/data/character';
import { physicsConfig as pcfg } from '../../src/data/physics';
import { movementConfig } from '../../src/data/movement';

const cabin = buildCabin(cabinConfig), placed = placeObjects(cabin, cabinConfig, objectsConfig);
const npcs = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth);
const run = (w: PhysicsWorld, s: number) => { for (let t = 0; t < s; t += 1 / 60) w.advance(1 / 60); };
const launch = npcsConfig.knockout.launchSeconds;
const people = () => ({ shape: cc, count: npcs.length, ragdollMax: 12, ragdoll: npcsConfig.ragdoll, restSpeed: npcsConfig.rest.speed, landSpeed: npcsConfig.landSpeed, knockout: npcsConfig.knockout });

function world() {
  const w = new PhysicsWorld(cabin, placed, movementConfig, pcfg, { seconds: 5, max: 40 }, people());
  const p = new Float32Array(npcs.length * PART_COUNT * 3), r = new Float32Array(npcs.length * PART_COUNT * 4);
  for (const n of npcs) { poseParts(cc, seatPose(cc, n.seatX, n.cushion, n.seatZ, 0, newPose()), p, r, n.id * PART_COUNT); w.people!.placeUpright(n.id, p, r); }
  w.setPlayer(0, 0, cabin.length - 0.5);
  return w;
}
const binItems = objectsConfig.placements.map((p, i) => ({ p, i })).filter(({ p }) => p.spot === 'bin');
const doorOf = (row: number, side: string) => cabin.binDoors.findIndex((d) => d.row === row && d.side === (side === 'left' ? -1 : 1));

beforeAll(async () => { await initPhysics(); });

describe('overhead bins in the physics world', () => {
  it('closed doors keep the luggage in its bin', () => {
    const w = world();
    run(w, 2);
    for (const { p, i } of binItems) {
      const d = cabin.binDoors[doorOf(p.row, p.side)];
      expect(insideBin(d, cabin.binShelfY - 0.05, w.pos[i * 3], w.pos[i * 3 + 1], w.pos[i * 3 + 2]), objectsConfig.placements[i].type).toBe(true);
    }
    w.dispose();
  });
  it('opening a bin tips its luggage out into the aisle side; it falls and knocks out the passenger sitting below', () => {
    const w = world();
    run(w, 0.5);
    // Row 5 right: a backpack in the bin, an ordinary passenger in the aisle seat below.
    const { p, i } = binItems.find(({ p }) => p.row === 5 && p.side === 'right')!;
    const k = doorOf(p.row, p.side), below = npcs.find((n) => n.seatX > 0 && Math.abs(n.seatZ - (cabin.rowZ[5] + 0.3)) < 0.4 && n.seatX < 1)!;
    expect(below).toBeTruthy();
    expect(w.openDoor(k)).toBe(true);
    expect(w.openDoor(k)).toBe(false);
    expect(w.tipOut(k, binsConfig.outSpeed, binsConfig.outUp, launch)).toBeGreaterThan(0);
    run(w, 1.5);
    expect(w.pos[i * 3 + 1]).toBeLessThan(cabin.binShelfY - 0.3);
    expect(w.people!.out[below.id]).toBe(1);
    w.dispose();
  });
  it('a coffee pot breaking reports itself in the event ring (the rules then make the puddle)', () => {
    const w = world();
    const i = placed.findIndex((o) => o.type.id === 'coffeePot');
    run(w, 0.3); w.clearEvents();
    w.hit(i, { x: 0, y: 0, z: -12 }, 30, 1, launch);
    run(w, 0.2);
    expect(w.state[i]).toBe(BROKEN);
    let found = false;
    for (let e = 0; e < w.eventCount; e++) { const j = w.eventAt(e); if (w.eventKind[j] === EV_BREAK && w.eventObj[j] === i) found = true; }
    expect(found).toBe(true);
    w.dispose();
  });
});
