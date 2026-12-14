import { describe, expect, it } from 'vitest';
import { buildCabin } from '../../src/sim/cabin';
import { cabinConfig as cfg } from '../../src/data/cabin';
import { circleOverlapsXZ } from '../../src/sim/geom';
import { movementConfig } from '../../src/data/movement';
import { cameraConfig } from '../../src/data/camera';

const cabin = buildCabin(cfg);

describe('S0 economy cabin', () => {
  it('has the configured rows of seats on both sides of one aisle, with bins and a window per row', () => {
    const count = (k: string) => cabin.parts.filter((p) => p.kind === k).length;
    // Plus the two pilot seats and the windshield (S5).
    expect(count('seat')).toBe(cfg.rows * cfg.seatsPerSide * 2 + 2);
    expect(count('seatBack')).toBe(cfg.rows * cfg.seatsPerSide * 2 + 2);
    expect(count('window')).toBe(cfg.rows * 2 + 1);
    // Each side: a shelf and two end caps; one door per row per side.
    expect(count('bin')).toBe(6);
    expect(cabin.binDoors.length).toBe(cfg.rows * 2);
    expect(cabin.parts.every((p, i) => p.id === i)).toBe(true);
  });
  it('the aisle is open from the rear to the front for the player body', () => {
    for (let z = movementConfig.radius; z < cabin.length - movementConfig.radius; z += 0.1)
      for (const s of cabin.solids) if (s.box.y0 < movementConfig.height && s.box.y1 > movementConfig.stepUp) expect(circleOverlapsXZ(0, z, movementConfig.radius, s.box), `${s.kind} at z=${z.toFixed(1)}`).toBe(false);
  });
  it('the spawn point is in the aisle among the rear rows, facing the nose, with room for the 3rd-person camera behind', () => {
    expect(cabin.spawn.x).toBe(0); expect(cabin.spawn.heading).toBe(0);
    expect(cabin.spawn.z).toBeGreaterThan(cabin.rowZ[0]); expect(cabin.spawn.z).toBeLessThan(cabin.length - cfg.rearSpace);
    const t = cameraConfig.thirdPerson, behind = Math.max(t.portrait.distance, t.landscape.distance) * Math.cos(t.landscape.pitchDeg * Math.PI / 180);
    expect(cabin.spawn.z + behind + t.wallMargin).toBeLessThan(cabin.length);
  });
  it('walls, floor and ceiling block the camera; seats and bins fade instead', () => {
    for (const p of cabin.parts) {
      if (['wall', 'bulkhead', 'floor', 'ceiling'].includes(p.kind)) { expect(p.blocksCamera).toBe(true); expect(p.fades).toBe(false); }
      if (['seat', 'seatBack', 'bin'].includes(p.kind)) { expect(p.blocksCamera).toBe(false); expect(p.fades).toBe(true); }
    }
  });
  it('the cabin is tall enough for the player and the 3rd-person camera', () => {
    expect(cabin.height).toBeGreaterThan(movementConfig.height + 0.5);
  });
});

describe('S5 whole plane', () => {
  it('zones follow each other nose to tail with economy at 0..length', () => {
    const z = cabin.zones;
    expect(z.cockpit[0]).toBe(cabin.zMin); expect(z.cockpit[1]).toBe(z.galley[0]); expect(z.galley[1]).toBe(0);
    expect(z.economy).toEqual([0, cabin.length]); expect(z.toilets[0]).toBe(cabin.length); expect(z.toilets[1]).toBe(z.cargo[0]); expect(z.cargo[1]).toBe(cabin.zMax);
  });
  it('a walker fits through every door down the middle, from the cockpit seats to the back of the hold', () => {
    const r = movementConfig.radius;
    for (let z = cabin.zMin + cfg.consoleDepth + r + 0.01; z < cabin.zMax - r - 0.01; z += 0.05)
      for (const s of cabin.solids) if (s.box.y0 < movementConfig.height && s.box.y1 > movementConfig.stepUp && s.kind !== 'seat' && s.kind !== 'seatBack')
        expect(circleOverlapsXZ(0, z, r, s.box), `${s.kind} at z=${z.toFixed(2)}`).toBe(false);
  });
  it('fixtures: two yokes and the autopilot in the cockpit, one window fixture per cabin window', () => {
    const kinds = (k: string) => cabin.fixtures.filter((f) => f.kind === k);
    expect(kinds('yoke')).toHaveLength(2); expect(kinds('autopilot')).toHaveLength(1);
    expect(kinds('window')).toHaveLength(cfg.rows * 2);
    for (const f of [...kinds('yoke'), ...kinds('autopilot')]) { expect(f.z).toBeGreaterThan(cabin.zones.cockpit[0]); expect(f.z).toBeLessThan(cabin.zones.cockpit[1]); }
    for (const f of kinds('window')) expect(cabin.parts[f.part].kind).toBe('window');
    expect(cabin.pilotSeats).toHaveLength(2);
  });
});
