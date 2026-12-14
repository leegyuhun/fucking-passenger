import { describe, expect, it } from 'vitest';
import { avatarOpacity, dragLook, fadeToward, firstPersonPose, followHeading, initialView, markOccluders, newLook, newPose, orientationOf, thirdPersonPose, toggleView } from '../../src/sim/camera';
import { buildCabin } from '../../src/sim/cabin';
import { newBody } from '../../src/sim/movement';
import { cameraConfig as cfg } from '../../src/data/camera';
import { cabinConfig } from '../../src/data/cabin';

const cabin = buildCabin(cabinConfig);
const mid = cabin.rowZ[4] - 0.2; // in the aisle between two rows

describe('view mode (PRD 6.1)', () => {
  it('orientation follows the screen shape', () => {
    expect(orientationOf(390, 844)).toBe('portrait');
    expect(orientationOf(844, 390)).toBe('landscape');
    expect(orientationOf(500, 500)).toBe('portrait');
  });
  it('first start: portrait → 3rd person, landscape → 1st person, and that choice is saved', () => {
    expect(initialView(null, 'portrait', cfg)).toEqual({ mode: 'third', persist: true });
    expect(initialView(null, 'landscape', cfg)).toEqual({ mode: 'first', persist: true });
  });
  it('later starts use the saved choice whatever the orientation', () => {
    expect(initialView('first', 'portrait', cfg)).toEqual({ mode: 'first', persist: false });
    expect(initialView('third', 'landscape', cfg)).toEqual({ mode: 'third', persist: false });
  });
  it('one switch toggles at once', () => {
    expect(toggleView('first')).toBe('third');
    expect(toggleView(toggleView('first'))).toBe('first');
  });
});

describe('look', () => {
  it('drag right turns right (yaw decreases), drag up looks up; pitch is clamped', () => {
    const l = newLook(0);
    dragLook(l, 100, 0, 0.2, cfg);
    expect(l.yaw).toBeCloseTo(-20 * Math.PI / 180);
    dragLook(l, 0, -50, 0.2, cfg);
    expect(l.pitch).toBeCloseTo(10 * Math.PI / 180);
    dragLook(l, 0, -100000, 0.2, cfg);
    expect(l.pitch).toBeCloseTo(cfg.look.pitchMaxDeg * Math.PI / 180);
    dragLook(l, Number.NaN, 0, 0.2, cfg);
    expect(Number.isFinite(l.yaw)).toBe(true);
  });
  it('3rd person follows the heading only while moving and after the manual-look delay', () => {
    const l = newLook(0);
    followHeading(l, 1, true, 0.1, cfg);
    expect(l.yaw).toBe(0); // manual look just happened (idle starts at 0)
    l.idle = cfg.thirdPerson.followDelaySeconds;
    followHeading(l, 1, false, 0.1, cfg);
    expect(l.yaw).toBe(0); // standing still
    followHeading(l, 1, true, 0.1, cfg);
    expect(l.yaw).toBeGreaterThan(0);
    expect(l.yaw).toBeLessThanOrEqual(1);
  });
});

describe('poses', () => {
  it('1st person sits at the eyes, looks where the player looks and uses the chosen FOV', () => {
    const b = newBody(0, mid, 0), l = newLook(0.3); l.pitch = 0.2;
    const p = firstPersonPose(b, l, 90, cfg, newPose());
    expect(p.y).toBeCloseTo(cfg.firstPerson.eyeHeight);
    expect(p.yaw).toBe(0.3); expect(p.pitch).toBe(0.2); expect(p.fovDeg).toBe(90); expect(p.distance).toBe(0);
  });
  it('3rd person in the open aisle: full distance, behind and above the player', () => {
    const b = newBody(0, mid, 0), p = thirdPersonPose(b, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(p.pulled).toBe(false);
    expect(p.distance).toBeCloseTo(cfg.thirdPerson.portrait.distance);
    expect(p.z).toBeGreaterThan(b.z); // behind (the player faces -z)
    expect(p.y).toBeGreaterThan(b.y + cfg.thirdPerson.pivotHeight);
    expect(p.y).toBeLessThan(cabin.height);
  });
  it('over the shoulder: the camera sits to the right of the player; a wall on that side shortens the offset', () => {
    const b = newBody(0, mid, 0), p = thirdPersonPose(b, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(p.x).toBeCloseTo(cfg.thirdPerson.portrait.shoulder); // facing -z, right is +x
    const nearWall = newBody(cabin.halfWidth - 0.3, mid, 0), q = thirdPersonPose(nearWall, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(q.x).toBeLessThanOrEqual(cabin.halfWidth - cfg.thirdPerson.wallMargin + 1e-6);
  });
  it('portrait looks down more than landscape', () => {
    const b = newBody(0, mid, 0);
    const port = thirdPersonPose(b, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    const land = thirdPersonPose(b, newLook(0), 'landscape', cfg, cabin.cameraBlockers, newPose());
    expect(port.pitch).toBeLessThan(land.pitch);
  });
  it('3rd person against the rear bulkhead: the camera is pulled in front of the wall, never through it', () => {
    const b = newBody(0, cabin.length - 0.4, 0), p = thirdPersonPose(b, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(p.pulled).toBe(true);
    expect(p.distance).toBeLessThan(cfg.thirdPerson.portrait.distance);
    expect(p.z).toBeLessThan(cabin.length); // still inside the cabin
    const room = newBody(0, cabin.length - 1.2, 0), q = thirdPersonPose(room, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(q.pulled).toBe(true);
    expect(q.z).toBeLessThanOrEqual(cabin.length - cfg.thirdPerson.wallMargin + 1e-6); // with room: the margin is kept
  });
  it('3rd person turned toward the side wall: pulled in, inside the cabin', () => {
    const b = newBody(0, mid, 0), l = newLook(Math.PI / 2); // camera swings to +x side (looking toward -x)
    const p = thirdPersonPose(b, l, 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(p.x).toBeLessThan(cabin.halfWidth);
    expect(Math.abs(p.x)).toBeLessThan(cabin.halfWidth - cfg.thirdPerson.wallMargin + 1e-6);
  });
  it('looking up hard: the ceiling pulls the camera in, never above it', () => {
    const b = newBody(0, mid, 0), l = newLook(0); l.pitch = -1.2;
    const p = thirdPersonPose(b, l, 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(p.y).toBeLessThanOrEqual(cabin.height - cfg.thirdPerson.wallMargin + 1e-6);
  });
  it('never closer than minDistance', () => {
    const b = newBody(0, cabin.length - 0.27, 0), p = thirdPersonPose(b, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    expect(p.distance).toBeGreaterThanOrEqual(cfg.thirdPerson.minDistance);
  });
});

describe('see-through (PRD 6.1: parts hiding the player turn translucent)', () => {
  it('a seat row between the camera and the player is marked; parts elsewhere are not', () => {
    // Player stands on the seat cushions of a row; the camera looks from across the aisle at seat height.
    const row = cabin.rowZ[3], b = newBody(1.2, row + 0.2, 0);
    const cam = { ...newPose(), x: 1.2, y: 1.0, z: row + 2.2 };
    const out = new Uint8Array(cabin.parts.length);
    markOccluders(cam, b, cfg, cabin.faders, out);
    const marked = cabin.parts.filter((p) => out[p.id] === 1);
    expect(marked.length).toBeGreaterThan(0);
    expect(marked.every((p) => p.fades)).toBe(true);
    expect(marked.some((p) => p.kind === 'seatBack')).toBe(true);
    expect(marked.every((p) => p.box.z0 > row - 0.1)).toBe(true); // nothing in front of the player
  });
  it('a clear line marks nothing', () => {
    const b = newBody(0, mid, 0), p = thirdPersonPose(b, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    const out = new Uint8Array(cabin.parts.length).fill(1);
    markOccluders(p, b, cfg, cabin.faders, out);
    expect(out.every((v) => v === 0)).toBe(true);
  });
  it('a seat back hiding the grab target is marked too', () => {
    // Player in the aisle behind row 4, target on the aisle seat cushion of row 3: row 3's seat back is in the way.
    const b = newBody(0, cabin.rowZ[4] + 0.3, 0), p = thirdPersonPose(b, newLook(0), 'portrait', cfg, cabin.cameraBlockers, newPose());
    const focus = { x: -0.7, y: 0.6, z: cabin.rowZ[3] + 0.24 };
    const without = new Uint8Array(cabin.parts.length), withFocus = new Uint8Array(cabin.parts.length);
    markOccluders(p, b, cfg, cabin.faders, without);
    markOccluders(p, b, cfg, cabin.faders, withFocus, focus);
    const added = cabin.parts.filter((q) => withFocus[q.id] === 1 && without[q.id] === 0);
    expect(added.some((q) => q.kind === 'seatBack')).toBe(true);
  });
  it('fading moves toward the target over fadeSeconds and stops there', () => {
    let a = 1;
    for (let i = 0; i < 100; i++) a = fadeToward(a, true, 0.01, cfg);
    expect(a).toBeCloseTo(cfg.thirdPerson.fadeOpacity);
    const half = fadeToward(1, true, cfg.thirdPerson.fadeSeconds / 2, cfg);
    expect(half).toBeLessThan(1); expect(half).toBeGreaterThan(cfg.thirdPerson.fadeOpacity);
    for (let i = 0; i < 100; i++) a = fadeToward(a, false, 0.01, cfg);
    expect(a).toBe(1);
  });
  it('the player model fades when the pulled camera comes too close', () => {
    expect(avatarOpacity(5, cfg)).toBe(1);
    expect(avatarOpacity(cfg.thirdPerson.avatarFadeEnd, cfg)).toBe(0);
    const m = (cfg.thirdPerson.avatarFadeStart + cfg.thirdPerson.avatarFadeEnd) / 2;
    expect(avatarOpacity(m, cfg)).toBeCloseTo(0.5);
  });
});
