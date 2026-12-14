import { describe, expect, it } from 'vitest';
import { Quat as PcQuat } from 'playcanvas';
import { breaks, hitDeltaV, hitImpulse, hitImpulseScale, holdPoint, impactDeltaV, pickTarget, swing, throwArc, throwPitch, throwVelocity } from '../../src/sim/interact';
import { burstVelocity, pieceScale, pieceSlot } from '../../src/sim/debris';
import { mulQuat, quatFromEulerDeg, rotateVec } from '../../src/sim/geom';
import { buildCabin } from '../../src/sim/cabin';
import { cabinConfig } from '../../src/data/cabin';
import { interactionConfig as cfg } from '../../src/data/interaction';
import { physicsConfig } from '../../src/data/physics';

const cabin = buildCabin(cabinConfig);
const v = () => ({ x: 0, y: 0, z: 0 });
const DEG = Math.PI / 180;

describe('target pick', () => {
  const pos = new Float32Array([0, 1, -1, /* ahead 1 m */ 0, 1, -0.5, /* ahead 0.5 m */ 1, 1, 0, /* right side */ 0, 1, 1 /* behind */]);
  it('takes the nearest thing in front; things behind or to the side are left out', () => {
    expect(pickTarget(0, 1, 0, 0, pos, new Uint8Array([1, 1, 1, 1]), 4, 2, 55, [])).toBe(1);
    expect(pickTarget(0, 1, 0, 0, pos, new Uint8Array([1, 0, 1, 1]), 4, 2, 55, [])).toBe(0);
    expect(pickTarget(0, 1, 0, 0, pos, new Uint8Array([0, 0, 1, 1]), 4, 2, 55, [])).toBe(-1);
  });
  it('follows the facing (yaw) and respects the reach', () => {
    expect(pickTarget(0, 1, 0, -Math.PI / 2, pos, new Uint8Array([1, 1, 1, 1]), 4, 2, 30, [])).toBe(2); // facing +x
    expect(pickTarget(0, 1, 0, 0, pos, new Uint8Array([1, 1, 1, 1]), 4, 0.4, 55, [])).toBe(-1);
  });
  it('skips a thing behind a seat back even when it is nearest', () => {
    // Player in the gap behind row 3's seat back, a thing on row 3's aisle-seat cushion (behind the back) and one in the aisle.
    const z = cabin.rowZ[3] + 0.72, p = new Float32Array([-0.7, 0.6, cabin.rowZ[3] + 0.24, 0, 0.2, cabin.rowZ[3] - 0.3]);
    expect(pickTarget(-0.7, 1.0, z, 0, p, new Uint8Array([1, 1]), 2, 1.4, 70, [])).toBe(0);
    expect(pickTarget(-0.7, 1.0, z, 0, p, new Uint8Array([1, 0]), 2, 1.4, 70, cabin.solids)).toBe(-1);
  });
  it('prefers a thing straight ahead over a slightly nearer one at the edge of the cone', () => {
    const p = new Float32Array([0.55, 1, -0.6, 0, 1, -0.85]);
    expect(pickTarget(0, 1, 0, 0, p, new Uint8Array([1, 1]), 2, 2, 55, [])).toBe(1);
  });
});

describe('throwing', () => {
  it('light things fly faster than normal ones, heavy ones slowest; the arc lifts the aim', () => {
    const l = throwVelocity(0, throwPitch(0, cfg), 'light', cfg, v()), h = throwVelocity(0, throwPitch(0, cfg), 'heavy', cfg, v());
    expect(Math.hypot(l.x, l.y, l.z)).toBeCloseTo(cfg.throw.speed.light);
    expect(Math.hypot(h.x, h.y, h.z)).toBeCloseTo(cfg.throw.speed.heavy);
    expect(l.z).toBeLessThan(0); expect(l.y).toBeGreaterThan(0);
    expect(throwPitch(-Math.PI / 2, cfg)).toBeCloseTo(cfg.throw.minPitchDeg * DEG);
    expect(throwPitch(Math.PI / 2, cfg)).toBeCloseTo(cfg.throw.maxPitchDeg * DEG);
  });
  it('the arc preview starts at the hand, falls under gravity and stops at the first thing it hits', () => {
    const out = new Float32Array(cfg.throw.arcPoints * 3);
    const vel = throwVelocity(0, throwPitch(0, cfg), 'normal', cfg, v());
    const n = throwArc(0, 1.2, cabin.length - 1.5, vel, physicsConfig.gravity, cabin.height, cabin.solids, cfg, out);
    expect(n).toBeGreaterThan(2);
    for (let i = 1; i < n; i++) expect(out[i * 3 + 2]).toBeLessThan(out[(i - 1) * 3 + 2]); // keeps going forward
    expect(out[(n - 1) * 3 + 1]).toBeGreaterThanOrEqual(-1e-6); // never below the floor
    // Thrown straight at the side wall: stops at the wall face.
    const side = throwVelocity(-Math.PI / 2, 0, 'light', cfg, v());
    const m = throwArc(0, 1.9, cabin.length - 1.5, side, physicsConfig.gravity, cabin.height, cabin.solids, cfg, out);
    expect(out[(m - 1) * 3]).toBeLessThanOrEqual(cabin.halfWidth + 1e-4);
  });
});

describe('hitting and breaking', () => {
  it('the punch pushes along the facing with a little lift', () => {
    const j = hitImpulse(0, cfg, v());
    expect(j.z).toBeCloseTo(-cfg.hit.impulse); expect(j.y).toBeCloseTo(cfg.hit.impulse * cfg.hit.upFraction);
  });
  it('a punch breaks a light breakable but only nudges a heavy one; light unbroken things are not sent too fast', () => {
    expect(breaks(hitDeltaV(cfg, 0.9), 5)).toBe(true);
    expect(breaks(hitDeltaV(cfg, 7), 5)).toBe(false);
    const light = 0.35;
    expect(hitDeltaV(cfg, light) * hitImpulseScale(cfg, light)).toBeCloseTo(cfg.hit.maxSpeed);
    expect(hitImpulseScale(cfg, 7)).toBe(1);
  });
  it('free fall is not an impact; a sudden stop is', () => {
    const dt = 1 / 60, g = physicsConfig.gravity;
    expect(impactDeltaV(0, -3, 0, 0, -3 - g * dt, 0, g, dt)).toBeCloseTo(0);
    expect(impactDeltaV(0, -6, 0, 0, 0, 0, g, dt)).toBeGreaterThan(5);
  });
});

describe('holding', () => {
  it('3rd person: in front of the chest along the heading; pulled back from a wall', () => {
    const out = holdPoint(false, 0, 0, 5, 0, v(), 0, 0, cfg, cabin.solids, v());
    expect(out.z).toBeCloseTo(5 - cfg.hold.thirdForward); expect(out.y).toBeCloseTo(cfg.hold.thirdHeight);
    // Facing the side wall from right next to it.
    const near = holdPoint(false, cabin.halfWidth - 0.3, 0, cabin.length - 1.2, -Math.PI / 2, v(), 0, 0, cfg, cabin.solids, v());
    expect(near.x).toBeLessThan(cabin.halfWidth - cfg.hold.wallMargin + 1e-6);
  });
  it('1st person: in front of and below the eye along the view', () => {
    const eye = { x: 0, y: 1.5, z: 5 };
    const out = holdPoint(true, 0, 0, 5, 0, eye, 0, 0, cfg, [], v());
    expect(out.z).toBeCloseTo(5 - cfg.hold.firstForward); expect(out.y).toBeCloseTo(1.5 - cfg.hold.firstDown);
  });
  it('the arm swing goes 0 → 1 → 0', () => {
    expect(swing(0, 0.2)).toBe(0); expect(swing(0.1, 0.2)).toBeCloseTo(1); expect(swing(0.25, 0.2)).toBe(0); expect(swing(-1, 0.2)).toBe(0);
  });
});

describe('debris', () => {
  it('pieces keep full size, then shrink away at the end of their life', () => {
    expect(pieceScale(0, 5, 0.4)).toBe(1); expect(pieceScale(4.8, 5, 0.4)).toBeCloseTo(0.5); expect(pieceScale(5, 5, 0.4)).toBe(0);
  });
  it('a free slot first, otherwise the oldest; never past the quality limit', () => {
    expect(pieceSlot(new Uint8Array([1, 0, 1]), new Float32Array([1, 0, 2]), 3)).toBe(1);
    expect(pieceSlot(new Uint8Array([1, 1, 1]), new Float32Array([1, 3, 2]), 3)).toBe(1);
    expect(pieceSlot(new Uint8Array([1, 1, 0]), new Float32Array([1, 3, 0]), 2)).toBe(1);
  });
  it('pieces fly outward and up, carrying part of the velocity before the impact', () => {
    const out = burstVelocity({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: -10 }, physicsConfig, v());
    expect(out.x).toBeCloseTo(physicsConfig.burst.speed); expect(out.y).toBeCloseTo(physicsConfig.burst.up);
    expect(out.z).toBeCloseTo(-10 * physicsConfig.burst.inherit);
  });
});

describe('quaternions', () => {
  it('Euler angles match the engine (entity setEulerAngles)', () => {
    for (const [x, y, z] of [[90, 0, 0], [10, -30, 0], [-15, 45, 10], [0, 20, 15]]) {
      const ours = quatFromEulerDeg(x, y, z, { x: 0, y: 0, z: 0, w: 1 }), pc = new PcQuat().setFromEulerAngles(x, y, z);
      expect(ours.x).toBeCloseTo(pc.x); expect(ours.y).toBeCloseTo(pc.y); expect(ours.z).toBeCloseTo(pc.z); expect(ours.w).toBeCloseTo(pc.w);
    }
  });
  it('rotation and product agree with the engine', () => {
    const a = quatFromEulerDeg(0, 90, 0, { x: 0, y: 0, z: 0, w: 1 }), b = quatFromEulerDeg(90, 0, 0, { x: 0, y: 0, z: 0, w: 1 });
    const r = rotateVec(a, 0, 0, -1, v());
    expect(r.x).toBeCloseTo(-1); expect(r.z).toBeCloseTo(0); // yaw +90°: forward (-z) turns to -x
    const ab = mulQuat(a, b, { x: 0, y: 0, z: 0, w: 1 }), pc = new PcQuat().mul2(new PcQuat().setFromEulerAngles(0, 90, 0), new PcQuat().setFromEulerAngles(90, 0, 0));
    expect(ab.x).toBeCloseTo(pc.x); expect(ab.y).toBeCloseTo(pc.y); expect(ab.z).toBeCloseTo(pc.z); expect(ab.w).toBeCloseTo(pc.w);
  });
});
