// Player body movement (pure). Input is camera-relative: stick/keys right = camera right, up = camera forward.
// The body is a vertical cylinder: it slides along solid boxes, can jump, lands on top of low boxes (seat cushions)
// and walks off them again. Numbers come from data/movement.json.
import { approachAngle, circleOverlapsXZ, pushCircleOut, type Box } from './geom';

export interface MovementConfig {
  walkSpeed: number; runSpeed: number; runThreshold: number; turnRate: number;
  radius: number; height: number; stepUp: number; jumpSpeed: number; gravity: number; maxDeltaSeconds: number;
}

/** vx, vz: the horizontal velocity of the last step (it carries over only while sliding, see stepBody's grip). */
export interface Body { x: number; y: number; z: number; vx: number; vy: number; vz: number; heading: number; grounded: boolean }
export const newBody = (x: number, z: number, heading: number): Body => ({ x, y: 0, z, vx: 0, vy: 0, vz: 0, heading, grounded: true });

export interface Wish { x: number; z: number; magnitude: number }

/** Camera-relative wish direction. (ix, iy): screen right and screen down in -1..1 (stick or keys). */
export function wishFromInput(ix: number, iy: number, yaw: number, out: Wish): Wish {
  let m = Math.hypot(ix, iy);
  if (!Number.isFinite(m) || m < 1e-6) { out.x = 0; out.z = 0; out.magnitude = 0; return out; }
  if (m > 1) { ix /= m; iy /= m; m = 1; }
  const s = Math.sin(yaw), c = Math.cos(yaw);
  // right = (cos, 0, -sin), forward = (-sin, 0, -cos); forward amount is -iy.
  out.x = c * ix + s * iy; out.z = -s * ix + c * iy; out.magnitude = m;
  return out;
}

/** Ground height under the body: the highest solid top it overlaps that is no higher than a step above its feet. */
export function groundAt(b: Body, cfg: MovementConfig, solids: readonly { box: Box }[]): number {
  let g = 0;
  for (const s of solids) {
    const top = s.box.y1;
    if (top > g && top <= b.y + cfg.stepUp && circleOverlapsXZ(b.x, b.z, cfg.radius * 0.7, s.box)) g = top;
  }
  return g;
}

/** One movement step. `jump`: a jump press waiting to be used (ignored in the air). `ceiling`: the head stops there.
 *  `grip` (1/s): how fast the velocity turns to the wished one; Infinity (normal floor) = at once, low = sliding on a
 *  puddle (the body keeps going and the stick only slowly steers it). */
export function stepBody(b: Body, wish: Wish, jump: boolean, dt: number, cfg: MovementConfig, solids: readonly { box: Box }[], ceiling: number, grip = Infinity): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  dt = Math.min(dt, cfg.maxDeltaSeconds);
  let wx = 0, wz = 0;
  if (wish.magnitude > 0) {
    const speed = wish.magnitude >= cfg.runThreshold ? cfg.runSpeed : cfg.walkSpeed * (wish.magnitude / cfg.runThreshold);
    wx = wish.x / wish.magnitude * speed; wz = wish.z / wish.magnitude * speed;
    b.heading = approachAngle(b.heading, Math.atan2(-wish.x, -wish.z), cfg.turnRate * dt);
  }
  const k = Math.min(1, grip * dt);
  b.vx += (wx - b.vx) * k; b.vz += (wz - b.vz) * k;
  const sx = b.x, sz = b.z;
  b.x += b.vx * dt; b.z += b.vz * dt;
  if (jump && b.grounded) { b.vy = cfg.jumpSpeed; b.grounded = false; }
  b.vy -= cfg.gravity * dt;
  b.y += b.vy * dt;
  if (b.y + cfg.height > ceiling) { b.y = ceiling - cfg.height; if (b.vy > 0) b.vy = 0; }
  // Two passes so a corner between two boxes settles.
  for (let pass = 0; pass < 2; pass++) for (const s of solids) {
    const bx = s.box;
    if (bx.y1 > b.y + cfg.stepUp && bx.y0 < b.y + cfg.height) pushCircleOut(b, cfg.radius, bx);
  }
  // What a wall took away is lost (no sliding on through it); a push out of a wall never adds speed.
  const ax = (b.x - sx) / dt, az = (b.z - sz) / dt;
  b.vx = Math.max(Math.min(0, b.vx), Math.min(Math.max(0, b.vx), ax));
  b.vz = Math.max(Math.min(0, b.vz), Math.min(Math.max(0, b.vz), az));
  const g = groundAt(b, cfg, solids);
  if (b.y <= g) { b.y = g; if (b.vy < 0) b.vy = 0; b.grounded = true; }
  else b.grounded = b.y - g < 1e-4;
}
