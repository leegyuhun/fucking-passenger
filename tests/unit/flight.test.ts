// S5: the plane's systems (pure) — autopilot and drift, pilots levelling it, yanking the yoke, turbulence, gravity in
// the cabin frame, breaches; their rules from the data; and in Rapier: a tilt slides loose things, a breach sucks
// them out (EV_GONE).
import { beforeAll, describe, expect, it } from 'vitest';
import { Breaches, Flight } from '../../src/sim/flight';
import { Rng } from '../../src/sim/rng';
import { RuleBook } from '../../src/sim/rules';
import { buildCabin } from '../../src/sim/cabin';
import { flightConfig as cfg } from '../../src/data/flight';
import { fixturesConfig } from '../../src/data/fixtures';
import { rulesConfig } from '../../src/data/rules';
import { cabinConfig } from '../../src/data/cabin';
import { objectsConfig } from '../../src/data/objects';
import { physicsConfig as pcfg } from '../../src/data/physics';
import { movementConfig } from '../../src/data/movement';
import { initPhysics, PhysicsWorld, EV_GONE, BROKEN } from '../../src/physics/world';
import type { PlacedObject } from '../../src/sim/objects';

const run = (f: Flight, seconds: number, pilots: number, rng: Rng) => { let kicks = 0; for (let t = 0; t < seconds; t += 1 / 60) kicks += f.step(1 / 60, pilots, rng); return kicks; };
const cabin = buildCabin(cabinConfig);

describe('autopilot and tilt', () => {
  it('holds level; with nobody flying after it lets go, the plane drifts into a bank past the launch angle', () => {
    const f = new Flight(cfg), rng = new Rng(3);
    run(f, 5, 0, rng);
    expect(f.roll).toBe(0); expect(f.autopilot).toBe(true);
    expect(f.disengage(2, rng)).toBe(true); expect(f.disengage(5, rng)).toBe(false);
    expect(f.chain).toBe(5);   // a later cause (a second pilot down) counts from then on
    run(f, cfg.drift.rollDegMax / cfg.drift.degPerSecond + 1, 0, rng);
    expect(Math.abs(f.roll)).toBeGreaterThanOrEqual(cfg.drift.rollDegMin);
    expect(f.tilt()).toBeGreaterThan(cfg.launchDeg);
  });
  it('a pilot back at the controls levels the plane and the autopilot comes back on', () => {
    const f = new Flight(cfg), rng = new Rng(4);
    f.disengage(1, rng); run(f, 3, 0, rng);
    const t = cfg.autopilot.pilotReactSeconds + cfg.drift.rollDegMax / cfg.recoverDegPerSecond + cfg.autopilot.reengageSeconds + 1;
    run(f, t, 1, rng);
    expect(f.roll).toBe(0); expect(f.pitch).toBe(0); expect(f.autopilot).toBe(true);
  });
  it('yanking the yoke banks hard to that side with turbulence', () => {
    const f = new Flight(cfg), rng = new Rng(5);
    f.yank(-1, 1, rng);
    expect(f.autopilot).toBe(false); expect(f.turbulence).toBeGreaterThan(0);
    run(f, 1.5, 2, rng);
    expect(f.roll).toBeLessThan(-cfg.launchDeg);
  });
  it('gravity follows the tilt: level is straight down; right wing down slides things to +x, nose down to -z', () => {
    const f = new Flight(cfg), g = { x: 0, y: 0, z: 0 };
    f.gravity(10, g); expect(g.x).toBeCloseTo(0); expect(g.y).toBeCloseTo(-10); expect(g.z).toBeCloseTo(0);
    f.roll = 30; f.pitch = -6; f.gravity(10, g);
    expect(g.x).toBeCloseTo(10 * 0.5 * cfg.slideBoost); expect(g.z).toBeLessThan(0); expect(g.y).toBeLessThan(0);
  });
  it('turbulence comes by itself, kicks at its rate while it lasts, then calms down', () => {
    const f = new Flight(cfg), rng = new Rng(6);
    run(f, cfg.turbulence.firstSeconds - 0.5, 1, rng);
    expect(f.turbulence).toBe(0);
    const kicks = run(f, 1.5, 1, rng);
    expect(f.turbulence).toBe(cfg.turbulence.strength);
    expect(kicks).toBeGreaterThanOrEqual(Math.floor(cfg.turbulence.kickHz * 0.9));
    run(f, cfg.turbulence.seconds, 1, rng);
    expect(f.turbulence).toBe(0);
  });
});

describe('breaches', () => {
  it('pull toward the hole, harder closer, and let through what reaches it; they close after their time', () => {
    const b = new Breaches(cfg.breach), out = { x: 0, y: 0, z: 0 };
    expect(b.pull(0, 1, 5, out)).toBe(-1); expect(out.x).toBe(0);
    b.open(2, 1, 5, 1);
    b.pull(0, 1, 5, out); const far = out.x;
    b.pull(1, 1, 5, out); const near = out.x;
    expect(far).toBeGreaterThan(0); expect(near).toBeGreaterThan(far);
    expect(b.pull(2 - cfg.breach.exitRadius / 2, 1, 5, out)).toBe(0);
    expect(b.pull(2 - cfg.breach.radius - 0.1, 1, 5, out)).toBe(-1); expect(out.x).toBe(0);
    for (let t = 0; t <= cfg.breach.seconds; t += 0.5) b.step(0.5);
    expect(b.active()).toBe(0); expect(b.opened).toBe(1);
  });
});

describe('S5 rules from the data', () => {
  it('a knocked-out pilot lets the autopilot go; the yoke banks; the autopilot switches off; a window breaks open', () => {
    const r = new RuleBook(rulesConfig), fx = (k: keyof typeof fixturesConfig) => fixturesConfig[k].tags;
    const effects = (trigger: string, tags: readonly string[]) => { const e: string[] = []; r.apply(trigger, tags, (x) => e.push(...x.effects)); return e; };
    expect(effects('knockedOut', ['person', 'pilot'])).toContain('autopilotOff');
    expect(effects('knockedOut', ['person'])).toEqual([]);
    expect(effects('yank', fx('yoke'))).toEqual(['bank']);
    expect(effects('switchOff', fx('autopilot'))).toEqual(['autopilotOff']);
    expect(effects('smash', fx('window'))).toEqual(['breach']);
    expect(effects('suction', ['loose'])).toEqual(['pull']);
    expect(r.situationVerb(fx('yoke'))!.id).toBe('yank');
  });
});

describe('S5 physics', () => {
  beforeAll(async () => { await initPhysics(); });
  const one = (type: string, x: number, z: number): PlacedObject[] => [{ id: 0, type: objectsConfig.types[type], x, y: 0.3, z, yaw: 0 }];
  it('a hard tilt slides a suitcase on the floor toward the low side', () => {
    const z = cabin.zones.cargo[0] + 2, w = new PhysicsWorld(cabin, one('suitcase', 0, z), movementConfig, pcfg, { seconds: 2, max: 8 });
    w.setPlayer(0, 0, cabin.spawn.z);
    for (let t = 0; t < 1; t += 1 / 60) w.advance(1 / 60);
    const f = new Flight(cfg), g = { x: 0, y: 0, z: 0 };
    f.roll = cfg.drift.rollDegMax; f.gravity(pcfg.gravity, g); w.setGravity(g.x, g.y, g.z);
    for (let t = 0; t < 1.5; t += 1 / 60) w.advance(1 / 60);
    expect(w.pos[0]).toBeGreaterThan(0.5);
    w.dispose();
  });
  it('a breach drags a loose thing to it and out of the plane', () => {
    const z = cabin.zones.cargo[0] + 2, w = new PhysicsWorld(cabin, one('backpack', 0, z), movementConfig, pcfg, { seconds: 2, max: 8 });
    w.setPlayer(0, 0, cabin.spawn.z);
    const b = new Breaches(cfg.breach), pull = new Uint8Array([1]);
    b.open(cabin.halfWidth, 1.1, z, 1);
    let gone = 0;
    for (let t = 0; t < 4 && !gone; t += 1 / 60) { gone += w.suck(1 / 60, pull, 2, (x, y, zz, out) => b.pull(x, y, zz, out)); w.advance(1 / 60); }
    expect(gone).toBe(1); expect(w.state[0]).toBe(BROKEN);
    const ev = Array.from({ length: w.eventCount }, (_, e) => w.eventAt(e)).find((j) => w.eventKind[j] === EV_GONE)!;
    expect(w.eventObj[ev]).toBe(0); expect(w.eventDepth[ev]).toBe(2);
    w.dispose();
  });
});
