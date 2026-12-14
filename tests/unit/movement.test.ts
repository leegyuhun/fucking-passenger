import { describe, expect, it } from 'vitest';
import { groundAt, newBody, stepBody, wishFromInput } from '../../src/sim/movement';
import { buildCabin } from '../../src/sim/cabin';
import { movementConfig as cfg } from '../../src/data/movement';
import { cabinConfig } from '../../src/data/cabin';

const cabin = buildCabin(cabinConfig);
const wish = (ix: number, iy: number, yaw = 0) => wishFromInput(ix, iy, yaw, { x: 0, z: 0, magnitude: 0 });
const run = (b: ReturnType<typeof newBody>, ix: number, iy: number, seconds: number, yaw = 0, jumpAt = -1) => {
  for (let i = 0, n = Math.round(seconds / 0.016); i < n; i++) stepBody(b, wish(ix, iy, yaw), i === jumpAt, 0.016, cfg, cabin.solids, cabin.height);
};

describe('camera-relative input', () => {
  it('stick up moves toward where the camera looks; right moves to the camera right', () => {
    expect(wish(0, -1, 0)).toMatchObject({ x: 0, magnitude: 1 }); expect(wish(0, -1, 0).z).toBeCloseTo(-1);
    expect(wish(1, 0, 0).x).toBeCloseTo(1);
    const turned = wish(0, -1, Math.PI / 2); // camera turned left: forward is -x
    expect(turned.x).toBeCloseTo(-1); expect(turned.z).toBeCloseTo(0);
  });
  it('diagonals are not faster; no input is no movement; NaN is ignored', () => {
    expect(wish(1, -1).magnitude).toBe(1);
    expect(wish(0, 0).magnitude).toBe(0);
    expect(wish(Number.NaN, 0).magnitude).toBe(0);
  });
});

describe('walking the cabin', () => {
  it('walks up the aisle at run speed with a full stick, slower with a half stick', () => {
    const a = newBody(0, cabin.length - 1, 0), b = newBody(0, cabin.length - 1, 0);
    run(a, 0, -1, 1); run(b, 0, -0.4, 1);
    expect(cabin.length - 1 - a.z).toBeCloseTo(cfg.runSpeed, 0);
    expect(cabin.length - 1 - b.z).toBeLessThan(cfg.runSpeed / 2);
    expect(a.x).toBeCloseTo(0);
  });
  it('seats and walls stop the player; the aisle stays open', () => {
    const b = newBody(0, cabin.rowZ[3] - 0.15, 0);
    run(b, 1, 0, 2);
    expect(b.x).toBeLessThan(cabinConfig.aisleWidth / 2); // the seat row blocks the side step
    // The doors between zones are open: walking back ends at the cargo hold's rear bulkhead, walking forward at the
    // cockpit console.
    const end = newBody(0, cabin.length - 1, 0);
    run(end, 0, 1, 20);
    expect(end.z).toBeGreaterThan(cabin.zones.cargo[0]);
    expect(end.z).toBeLessThanOrEqual(cabin.zMax - cfg.radius + 1e-6);
    const front = newBody(0, 1, 0);
    run(front, 0, -1, 20);
    expect(front.z).toBeLessThan(cabin.zones.cockpit[1]);
    expect(front.z).toBeGreaterThanOrEqual(cabin.zMin + cabinConfig.consoleDepth + cfg.radius - 1e-6);
  });
  it('turns to face the way it walks', () => {
    const b = newBody(0, cabin.length - 1, 0);
    run(b, -1, 0, 0.5);
    expect(b.heading).toBeCloseTo(Math.PI / 2, 1);
  });
  it('a long frame is bounded (no tunnelling through a seat after a pause)', () => {
    const b = newBody(0, cabin.rowZ[3] - 0.15, 0);
    stepBody(b, wish(1, 0), false, 5, cfg, cabin.solids, cabin.height);
    expect(b.x).toBeLessThan(cabinConfig.aisleWidth / 2);
  });
});

describe('jumping', () => {
  it('jumps and lands back on the floor', () => {
    const b = newBody(0, cabin.length - 1, 0);
    stepBody(b, wish(0, 0), true, 0.016, cfg, cabin.solids, cabin.height);
    expect(b.vy).toBeGreaterThan(0); expect(b.grounded).toBe(false);
    run(b, 0, 0, 2);
    expect(b.y).toBe(0); expect(b.grounded).toBe(true);
  });
  it('a jump in the air does nothing', () => {
    const b = newBody(0, cabin.length - 1, 0);
    stepBody(b, wish(0, 0), true, 0.016, cfg, cabin.solids, cabin.height);
    const vy = b.vy;
    stepBody(b, wish(0, 0), true, 0.016, cfg, cabin.solids, cabin.height);
    expect(b.vy).toBeLessThan(vy);
  });
  it('can jump onto the seat cushions and stand there (PRD: running over the seats)', () => {
    const row = cabin.rowZ[2], b = newBody(0, row + cabinConfig.seatDepth / 2, 0);
    run(b, 1, 0, 0.6, 0, 0);
    expect(b.x).toBeGreaterThan(cabinConfig.aisleWidth / 2);
    expect(b.y).toBeCloseTo(cabinConfig.seatHeight);
    expect(groundAt(b, cfg, cabin.solids)).toBeCloseTo(cabinConfig.seatHeight);
  });
  it('the head stops at the ceiling', () => {
    const b = newBody(0, cabin.length - 1, 0); b.y = cabin.height - cfg.height - 0.01; b.grounded = true;
    stepBody(b, wish(0, 0), true, 0.016, cfg, cabin.solids, cabin.height);
    expect(b.y + cfg.height).toBeLessThanOrEqual(cabin.height + 1e-9);
  });
});
