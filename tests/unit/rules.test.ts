// S3 pure rules: the rules engine (verb/event + tag → effects), puddles and slipping, the situation pick, strolling
// passengers, the player sliding on a puddle, bin geometry and the seeded RNG.
import { describe, expect, it } from 'vitest';
import { RuleBook, situationLabel } from '../../src/sim/rules';
import { Puddles, slips, slipSpin, slipVelocity } from '../../src/sim/liquid';
import { pickSituation } from '../../src/sim/situation';
import { Rng } from '../../src/sim/rng';
import { buildCabin } from '../../src/sim/cabin';
import { doorAngle, doorCentre, insideBin } from '../../src/sim/bins';
import { newBody, stepBody } from '../../src/sim/movement';
import { npcGeometry, placeNpcs, updateNpc, type NoiseSample } from '../../src/sim/npc';
import { placeObjects } from '../../src/sim/objects';
import { rulesConfig } from '../../src/data/rules';
import { liquidsConfig as lc } from '../../src/data/liquids';
import { binsConfig } from '../../src/data/bins';
import { cabinConfig } from '../../src/data/cabin';
import { objectsConfig } from '../../src/data/objects';
import { npcsConfig } from '../../src/data/npcs';
import { characterConfig as cc } from '../../src/data/character';
import { movementConfig as mc } from '../../src/data/movement';

const book = new RuleBook(rulesConfig), cabin = buildCabin(cabinConfig);
const effects = (trigger: string, tags: readonly string[]) => { const out: string[] = []; book.apply(trigger, tags, (r) => out.push(...r.effects)); return out; };

describe('rules engine', () => {
  it('verb + tag → effects, from the data: spilling or breaking a liquid makes a puddle; opening a bin tips it out', () => {
    expect(effects('spill', objectsConfig.types.coffeePot.tags)).toEqual(['puddle', 'empty']);
    expect(effects('break', objectsConfig.types.coffeePot.tags)).toEqual(['puddle', 'empty']);
    expect(effects('break', objectsConfig.types.bottle.tags)).toEqual([]);
    expect(effects('open', binsConfig.tags)).toEqual(['open', 'dropContents']);
    expect(effects('slip', npcsConfig.types.ordinary.tags)).toEqual(['knockOut']);
    expect(effects('hit', npcsConfig.types.coward.tags)).toEqual(['knockOut']);
  });
  it('a new thing gets behaviour from its tags alone: anything tagged liquid can be spilled', () => {
    expect(book.applies('spill', ['loose', 'liquid'])).toBe(true);
    expect(book.applies('spill', ['loose'])).toBe(false);
    expect(book.situationVerb(['loose', 'liquid'])?.id).toBe('spill');
    expect(book.situationVerb(['container'])?.id).toBe('open');
    expect(book.situationVerb(['loose', 'heavy'])).toBeNull();
    expect(situationLabel(book.situationVerb(['liquid'])!, '커피포트')).toBe('커피포트 쏟기');
  });
  it('an empty container is no longer spillable (its tags without liquid)', () => {
    const empty = objectsConfig.types.coffeePot.tags.filter((t) => t !== 'liquid');
    expect(book.situationVerb(empty)).toBeNull();
  });
});

describe('puddles and slipping', () => {
  it('a puddle spreads to its size, is slippery, then dries up', () => {
    const p = new Puddles(lc);
    p.add(0, 5, 1);
    expect(p.radius(0)).toBe(0);
    p.step(lc.spreadSeconds);
    expect(p.radius(0)).toBeCloseTo(lc.radius);
    expect(p.slipperyAt(0.2, 5.2)).toBe(true);
    expect(p.slipperyAt(lc.radius + 0.05, 5)).toBe(false);
    p.step(lc.lifeSeconds - lc.drySeconds / 2 - lc.spreadSeconds);
    expect(p.radius(0)).toBeCloseTo(lc.radius / 2, 1);
    p.step(lc.drySeconds);
    expect(p.active[0]).toBe(0);
    expect(p.slipperyAt(0, 5)).toBe(false);
  });
  it('a smaller amount makes a smaller puddle; the pool reuses the oldest when full', () => {
    const p = new Puddles(lc);
    p.add(0, 1, 0.25); p.step(lc.spreadSeconds);
    expect(p.radius(0)).toBeCloseTo(lc.radius / 2);
    for (let i = 1; i < lc.pool; i++) { p.add(0, i, 1); p.step(0.01); }
    const slot = p.add(0, 99, 1);
    expect(slot).toBe(0);
    expect(p.made).toBe(lc.pool + 1);
  });
  it('walkers slip only when fast enough and not just up; they fly feet first along their way and tumble back', () => {
    const p = new Puddles(lc); p.add(0, 0, 1); p.step(lc.spreadSeconds);
    expect(slips(p, 0, 0, lc.slip.minSpeed, 0, lc)).toBe(true);
    expect(slips(p, 0, 0, lc.slip.minSpeed * 0.5, 0, lc)).toBe(false);
    expect(slips(p, 0, 0, 3, 0.5, lc)).toBe(false);
    expect(slips(p, 3, 3, 3, 0, lc)).toBe(false);
    const v = slipVelocity(0, 2, lc, { x: 0, y: 0, z: 0 });
    expect(v.z).toBeLessThan(0); expect(v.y).toBe(lc.slip.up); expect(Math.abs(v.x)).toBeLessThan(1e-9);
    // Spin about the right axis: the head (up) moves backward (+z when facing -z).
    const w = slipSpin(0, lc, { x: 0, y: 0, z: 0 }), headVz = w.x * 1 - w.y * 0;
    expect(headVz).toBeGreaterThan(0);
  });
  it('the player slides on a puddle: letting go of the stick does not stop them at once', () => {
    const run = (grip: number) => {
      const b = newBody(0, 5, 0);
      for (let i = 0; i < 30; i++) stepBody(b, { x: 0, z: -1, magnitude: 1 }, false, 1 / 60, mc, cabin.solids, cabin.height, grip);
      const z = b.z;
      for (let i = 0; i < 30; i++) stepBody(b, { x: 0, z: 0, magnitude: 0 }, false, 1 / 60, mc, cabin.solids, cabin.height, grip);
      return z - b.z;
    };
    expect(run(Infinity)).toBe(0);
    expect(run(lc.playerGrip)).toBeGreaterThan(0.3);
  });
  it('on a puddle, being pushed out of a seat block never turns into sliding speed', () => {
    const seat = cabin.solids.find((p) => p.kind === 'seat')!.box;
    const b = newBody(seat.x0 - mc.radius + 0.05, (seat.z0 + seat.z1) / 2, 0);
    stepBody(b, { x: 0, z: 0, magnitude: 0 }, false, 1 / 60, mc, cabin.solids, cabin.height, lc.playerGrip);
    expect(b.vx).toBe(0); expect(b.vz).toBe(0);
  });
});

describe('situation button', () => {
  const xs = new Float32Array(3), zs = new Float32Array(3), interest = new Float32Array(3), cfg = { reach: 2, coneDeg: 100 };
  it('picks what is in front over what is beside or behind, and the more interesting at a similar spot', () => {
    xs.set([0, 1, 0]); zs.set([-1, 0, 1]); interest.set([1, 1, 1]);
    expect(pickSituation(0, 0, 0, xs, zs, interest, 3, cfg)).toBe(0);
    interest.set([1, 3, 0]); xs.set([0, 0.2, 0]); zs.set([-1, -1, 0]);
    expect(pickSituation(0, 0, 0, xs, zs, interest, 3, cfg)).toBe(1);
  });
  it('nothing out of reach, behind the cone, or without a verb', () => {
    xs.set([0, 0, 3]); zs.set([3, 1.5, 0]); interest.set([5, 5, 0]);
    expect(pickSituation(0, 0, 0, xs, zs, interest, 3, cfg)).toBe(-1);
  });
});

describe('overhead bins', () => {
  it('one door per row and side; luggage placed in a bin is inside it, above the shelf', () => {
    const placed = placeObjects(cabin, cabinConfig, objectsConfig);
    const inBins = objectsConfig.placements.map((p, i) => ({ p, o: placed[i] })).filter(({ p }) => p.spot === 'bin');
    expect(inBins.length).toBeGreaterThan(0);
    for (const { p, o } of inBins) {
      const d = cabin.binDoors.find((x) => x.row === p.row && x.side === (p.side === 'left' ? -1 : 1))!;
      expect(insideBin(d, cabin.binShelfY, o.x, o.y, o.z), `${o.type.id} row ${p.row}`).toBe(true);
      expect(o.y + o.type.collider.size.y / 2).toBeLessThan(cabin.height);
    }
    const d = cabin.binDoors[0], c = doorCentre(d, { x: 0, y: 0, z: 0 });
    expect(Math.abs(c.x)).toBeLessThan(cabin.halfWidth);
    expect(doorAngle(0, binsConfig)).toBe(0);
    expect(doorAngle(binsConfig.openSeconds * 2, binsConfig)).toBeCloseTo(binsConfig.openDeg * Math.PI / 180);
  });
});

describe('strolling passengers', () => {
  it('a calm passenger gets up some time, walks to an end of the aisle, comes back and sits; sleepers never do', () => {
    const geo = npcGeometry(cabin, cabinConfig, 0.9), quiet: NoiseSample = { level: 0, x: 0, z: 0 }, rng = new Rng(7);
    const npcs = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth);
    const n = npcs.find((x) => x.type.strollSeconds > 0)!, s = npcs.find((x) => x.type.sleeps)!;
    let left = false, sat = false, reachedEnd = false;
    for (let t = 0; t < n.type.strollSeconds * 2 + 40; t += 1 / 30) {
      updateNpc(n, 1 / 30, quiet, 0, geo, npcsConfig, rng); updateNpc(s, 1 / 30, quiet, 0, geo, npcsConfig, rng);
      if (!n.seated) left = true;
      if (Math.abs(n.z - geo.frontZ) < 0.1 || Math.abs(n.z - geo.rearZ) < 0.1) reachedEnd = true;
      if (left && reachedEnd && n.seated) { sat = true; break; }
    }
    expect(left).toBe(true); expect(reachedEnd).toBe(true); expect(sat).toBe(true);
    expect(n.x).toBeCloseTo(n.seatX); expect(n.z).toBeCloseTo(n.seatZ);
    expect(s.seated).toBe(true);
  });
  it('without an rng nobody strolls (old callers keep their behaviour); the rng is deterministic', () => {
    const geo = npcGeometry(cabin, cabinConfig, 0.9), quiet: NoiseSample = { level: 0, x: 0, z: 0 };
    const n = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth)[0];
    for (let t = 0; t < 120; t += 0.1) updateNpc(n, 0.1, quiet, 0, geo, npcsConfig);
    expect(n.seated).toBe(true);
    const a = new Rng(42), b = new Rng(42);
    for (let i = 0; i < 5; i++) expect(a.next()).toBe(b.next());
    expect(a.next()).toBeGreaterThanOrEqual(0); expect(a.next()).toBeLessThan(1);
  });
});
