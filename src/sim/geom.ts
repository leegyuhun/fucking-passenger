// Geometry helpers shared by movement and camera (pure: no engine, no browser globals, no allocation in the hot calls).
// World axes: x across the cabin (aisle centre x = 0), y up, z along the cabin (the nose is toward -z).

export interface Box { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
export interface Vec3 { x: number; y: number; z: number }

export const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({ x0, y0, z0, x1, y1, z1 });
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Wraps an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  const t = Math.PI * 2;
  a = ((a + Math.PI) % t + t) % t - Math.PI;
  return a === -Math.PI ? Math.PI : a;
}

/** Moves angle `a` toward `b` along the shorter way by at most `maxStep` radians. */
export function approachAngle(a: number, b: number, maxStep: number): number {
  const d = wrapAngle(b - a);
  if (Math.abs(d) <= maxStep) return wrapAngle(b);
  return wrapAngle(a + Math.sign(d) * maxStep);
}

/** Forward unit vector for a yaw (radians, 0 = toward -z, positive turns toward -x) and a pitch (positive looks up).
 *  Same convention as an engine camera rotated by Euler (pitch, yaw, 0). */
export function forward(yaw: number, pitch: number, out: Vec3): Vec3 {
  const c = Math.cos(pitch);
  out.x = -Math.sin(yaw) * c; out.y = Math.sin(pitch); out.z = -Math.cos(yaw) * c;
  return out;
}

let t0 = 0, t1 = 1;
function slab(o: number, d: number, lo: number, hi: number): boolean {
  if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
  let ta = (lo - o) / d, tb = (hi - o) / d;
  if (ta > tb) { const s = ta; ta = tb; tb = s; }
  if (ta > t0) t0 = ta;
  if (tb < t1) t1 = tb;
  return t0 <= t1;
}

/** Where the segment a→b first touches the box grown by `margin`: t in [0, 1] (0 when a is inside), or -1 for no hit. */
export function segmentBox(ax: number, ay: number, az: number, bx: number, by: number, bz: number, b: Box, margin = 0): number {
  t0 = 0; t1 = 1;
  if (!slab(ax, bx - ax, b.x0 - margin, b.x1 + margin)) return -1;
  if (!slab(ay, by - ay, b.y0 - margin, b.y1 + margin)) return -1;
  if (!slab(az, bz - az, b.z0 - margin, b.z1 + margin)) return -1;
  return t0;
}

export const pointInBox = (x: number, y: number, z: number, b: Box, margin = 0): boolean =>
  x >= b.x0 - margin && x <= b.x1 + margin && y >= b.y0 - margin && y <= b.y1 + margin && z >= b.z0 - margin && z <= b.z1 + margin;

/** True when a circle (x, z, r) overlaps the box's footprint. */
export function circleOverlapsXZ(x: number, z: number, r: number, b: Box): boolean {
  const dx = x - clamp(x, b.x0, b.x1), dz = z - clamp(z, b.z0, b.z1);
  return dx * dx + dz * dz < r * r;
}

/** Pushes a circle in the XZ plane out of the box's footprint. Returns true when it moved. */
export function pushCircleOut(p: { x: number; z: number }, r: number, b: Box): boolean {
  const cx = clamp(p.x, b.x0, b.x1), cz = clamp(p.z, b.z0, b.z1);
  const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-12) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; return true; }
  // Centre inside the footprint: leave along the shallowest side.
  const left = p.x - b.x0, right = b.x1 - p.x, front = p.z - b.z0, back = b.z1 - p.z, m = Math.min(left, right, front, back);
  if (m === left) p.x = b.x0 - r; else if (m === right) p.x = b.x1 + r; else if (m === front) p.z = b.z0 - r; else p.z = b.z1 + r;
  return true;
}

/** Unit quaternion (x, y, z, w). */
export interface Quat { x: number; y: number; z: number; w: number }

/** Rotates (vx, vy, vz) by q. */
export function rotateVec(q: Quat, vx: number, vy: number, vz: number, out: Vec3): Vec3 {
  // t = 2 * cross(q.xyz, v); v' = v + w * t + cross(q.xyz, t)
  const tx = 2 * (q.y * vz - q.z * vy), ty = 2 * (q.z * vx - q.x * vz), tz = 2 * (q.x * vy - q.y * vx);
  out.x = vx + q.w * tx + (q.y * tz - q.z * ty);
  out.y = vy + q.w * ty + (q.z * tx - q.x * tz);
  out.z = vz + q.w * tz + (q.x * ty - q.y * tx);
  return out;
}

/** a * b (apply b, then a). */
export function mulQuat(a: Quat, b: Quat, out: Quat): Quat {
  const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
  const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
  const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
  const w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
  out.x = x; out.y = y; out.z = z; out.w = w;
  return out;
}

/** Quaternion from Euler angles in degrees, same order as an engine entity's setEulerAngles (x, then y, then z). */
export function quatFromEulerDeg(xd: number, yd: number, zd: number, out: Quat): Quat {
  const h = Math.PI / 360, ex = xd * h, ey = yd * h, ez = zd * h;
  const sx = Math.sin(ex), cx = Math.cos(ex), sy = Math.sin(ey), cy = Math.cos(ey), sz = Math.sin(ez), cz = Math.cos(ez);
  out.x = sx * cy * cz - cx * sy * sz;
  out.y = cx * sy * cz + sx * cy * sz;
  out.z = cx * cy * sz - sx * sy * cz;
  out.w = cx * cy * cz + sx * sy * sz;
  return out;
}

/** Rotation about the vertical axis by yaw radians (same convention as `forward`). */
export function quatFromYaw(yaw: number, out: Quat): Quat {
  out.x = 0; out.y = Math.sin(yaw / 2); out.z = 0; out.w = Math.cos(yaw / 2);
  return out;
}
