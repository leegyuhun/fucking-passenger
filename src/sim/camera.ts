// 1st / 3rd person camera (pure). PRD 6.1: one button switches at once; the first start picks the view from the screen
// orientation (portrait → 3rd person, landscape → 1st person) and later starts use the player's saved choice.
// 3rd person: the camera is pulled in front of walls/ceiling/floor, and seats/bins hiding the player turn see-through.
import { clamp, forward, approachAngle, pointInBox, segmentBox, type Vec3 } from './geom';
import type { Body } from './movement';
import type { CabinPart } from './cabin';

export type ViewMode = 'first' | 'third';
export type Orientation = 'portrait' | 'landscape';

/** distance and pitchDeg place the camera on its orbit around the pivot; lookLiftDeg tilts the view up from there so
 *  the player stands in the lower part of the screen with the way ahead visible; shoulder moves the pivot to the
 *  camera's right (over the shoulder) so the player's big head does not hide what is right in front of them. */
export interface ThirdPersonShape { distance: number; pitchDeg: number; lookLiftDeg: number; shoulder: number }
export interface CameraConfig {
  defaults: Record<Orientation, ViewMode>;
  look: { pitchMinDeg: number; pitchMaxDeg: number };
  firstPerson: { eyeHeight: number; eyeForward: number; fovOptions: number[]; fovDefault: number };
  thirdPerson: {
    portrait: ThirdPersonShape; landscape: ThirdPersonShape; fovDeg: number; pivotHeight: number;
    /** nearFade (S9): anything this close to the camera fades (m), so the camera never sits inside a seat, a bin or a
     *  passenger and fills the screen with one colour. */
    /** peopleNearFade (S9): a passenger this close to the camera fades (m): a seated head right under the camera
     *  would otherwise fill the bottom of the view. */
    /** peopleClearance (S9): a passenger closer than this (m, past its own size) to the line from the camera to the
     *  player also fades; the narrow portrait view makes a head beside that line look huge. */
    wallMargin: number; nearFade: number; peopleNearFade: number; peopleClearance: number; minDistance: number; fadeOpacity: number; fadeSeconds: number;
    avatarFadeStart: number; avatarFadeEnd: number; followRate: number; followDelaySeconds: number;
  };
}

export const orientationOf = (width: number, height: number): Orientation => (width > height ? 'landscape' : 'portrait');
export const toggleView = (m: ViewMode): ViewMode => (m === 'first' ? 'third' : 'first');

/** The view for this start: the saved choice, or (first start only) the orientation default, which is then saved. */
export function initialView(saved: ViewMode | null, o: Orientation, cfg: CameraConfig): { mode: ViewMode; persist: boolean } {
  return saved === null ? { mode: cfg.defaults[o], persist: true } : { mode: saved, persist: false };
}

const RAD = Math.PI / 180;

/** Player look: yaw (0 = toward the nose, -z) and an added pitch in radians. */
export interface Look { yaw: number; pitch: number; idle: number }
export const newLook = (yaw: number): Look => ({ yaw, pitch: 0, idle: 0 });

/** Applies a drag (CSS px) to the look. Dragging right turns right; dragging up looks up. */
export function dragLook(look: Look, dxPx: number, dyPx: number, degPerPx: number, cfg: CameraConfig): void {
  if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx)) return;
  look.yaw -= dxPx * degPerPx * RAD;
  look.pitch = clamp(look.pitch - dyPx * degPerPx * RAD, cfg.look.pitchMinDeg * RAD, cfg.look.pitchMaxDeg * RAD);
  if (dxPx !== 0 || dyPx !== 0) look.idle = 0;
}

/** 3rd person auto follow: after `followDelaySeconds` without a manual look, while moving, the camera swings behind
 *  the player's heading. */
export function followHeading(look: Look, heading: number, moving: boolean, dt: number, cfg: CameraConfig): void {
  look.idle += dt;
  if (!moving || look.idle < cfg.thirdPerson.followDelaySeconds) return;
  look.yaw = approachAngle(look.yaw, heading, cfg.thirdPerson.followRate * dt);
}

export interface CameraPose { x: number; y: number; z: number; yaw: number; pitch: number; fovDeg: number; distance: number; pulled: boolean }
export const newPose = (): CameraPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fovDeg: 70, distance: 0, pulled: false });

const dir: Vec3 = { x: 0, y: 0, z: 0 };

export function firstPersonPose(b: Body, look: Look, fovDeg: number, cfg: CameraConfig, out: CameraPose): CameraPose {
  const f = cfg.firstPerson;
  out.x = b.x - Math.sin(look.yaw) * f.eyeForward; out.y = b.y + f.eyeHeight; out.z = b.z - Math.cos(look.yaw) * f.eyeForward;
  out.yaw = look.yaw; out.pitch = look.pitch; out.fovDeg = fovDeg; out.distance = 0; out.pulled = false;
  return out;
}

/** Behind and above the pivot (body + pivotHeight, moved `shoulder` to the camera's right), looking past it. The first
 *  camera blocker on the way out pulls the camera in (never closer than minDistance); a wall beside the player
 *  shortens the shoulder offset. */
export function thirdPersonPose(b: Body, look: Look, o: Orientation, cfg: CameraConfig, blockers: readonly CabinPart[], out: CameraPose): CameraPose {
  const t = cfg.thirdPerson, shape = t[o];
  const pitch = clamp(shape.pitchDeg * RAD + look.pitch, cfg.look.pitchMinDeg * RAD, cfg.look.pitchMaxDeg * RAD);
  forward(look.yaw, pitch, dir);
  const py = b.y + t.pivotHeight;
  // Shoulder offset along the camera's right (cos yaw, 0, -sin yaw), shortened by a wall on that side.
  const rx = Math.cos(look.yaw), rz = -Math.sin(look.yaw);
  let side = 1;
  for (const p of blockers) {
    if (pointInBox(b.x, py, b.z, p.box, t.wallMargin)) continue;
    const h = segmentBox(b.x, py, b.z, b.x + rx * shape.shoulder, py, b.z + rz * shape.shoulder, p.box, t.wallMargin);
    if (h >= 0 && h < side) side = h;
  }
  const px = b.x + rx * shape.shoulder * side, pz = b.z + rz * shape.shoulder * side;
  const ex = px - dir.x * shape.distance, ey = py - dir.y * shape.distance, ez = pz - dir.z * shape.distance;
  let hit = 1;
  for (const p of blockers) {
    if (pointInBox(px, py, pz, p.box, t.wallMargin)) continue; // the pivot itself is inside the margin: ignore that box
    const h = segmentBox(px, py, pz, ex, ey, ez, p.box, t.wallMargin);
    if (h >= 0 && h < hit) hit = h;
  }
  const d = Math.max(t.minDistance, hit * shape.distance);
  out.x = px - dir.x * d; out.y = py - dir.y * d; out.z = pz - dir.z * d;
  out.yaw = look.yaw; out.pitch = pitch + shape.lookLiftDeg * RAD; out.fovDeg = t.fovDeg; out.distance = d; out.pulled = hit < 1;
  return out;
}

/** Marks (1) every fading part that hides the player from the camera: crossed by the line from the camera to the
 *  player's head or chest, or within nearFade of the camera. With a `focus` (the thing the player can grab or is holding),
 *  parts hiding it are marked too. `out` is indexed by part id. */
export function markOccluders(cam: CameraPose, b: Body, cfg: CameraConfig, faders: readonly Pick<CabinPart, 'id' | 'box'>[], out: Uint8Array, focus: Vec3 | null = null): void {
  out.fill(0);
  const headY = b.y + cfg.thirdPerson.pivotHeight, chestY = b.y + cfg.thirdPerson.pivotHeight * 0.6;
  for (const p of faders) {
    if (pointInBox(cam.x, cam.y, cam.z, p.box, cfg.thirdPerson.nearFade)
      || segmentBox(cam.x, cam.y, cam.z, b.x, headY, b.z, p.box) >= 0
      || segmentBox(cam.x, cam.y, cam.z, b.x, chestY, b.z, p.box) >= 0
      || (focus !== null && segmentBox(cam.x, cam.y, cam.z, focus.x, focus.y, focus.z, p.box) >= 0)) out[p.id] = 1;
  }
}

/** Opacity of a fading part moving toward its target (1 shown, fadeOpacity hidden) over fadeSeconds. */
export function fadeToward(current: number, occluding: boolean, dt: number, cfg: CameraConfig): number {
  const target = occluding ? cfg.thirdPerson.fadeOpacity : 1, step = dt / Math.max(1e-3, cfg.thirdPerson.fadeSeconds) * (1 - cfg.thirdPerson.fadeOpacity);
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}

/** The player's own model fades out when the pulled-in camera gets too close (inside avatarFadeEnd it is hidden). */
export function avatarOpacity(distance: number, cfg: CameraConfig): number {
  const { avatarFadeStart: a, avatarFadeEnd: e } = cfg.thirdPerson;
  return clamp((distance - e) / Math.max(1e-3, a - e), 0, 1);
}

/** True when a sphere (x, y, z, r) sits between the camera and a point it looks at (the player's pivot or focus):
 *  a passenger's head or body in the way, which then turns see-through like a seat. */
export function sphereBlocks(cam: Vec3, tx: number, ty: number, tz: number, x: number, y: number, z: number, r: number): boolean {
  const dx = tx - cam.x, dy = ty - cam.y, dz = tz - cam.z, len2 = dx * dx + dy * dy + dz * dz;
  if (len2 < 1e-9) return false;
  const t = ((x - cam.x) * dx + (y - cam.y) * dy + (z - cam.z) * dz) / len2;
  if (t <= 0 || t >= 1) return false;
  const px = cam.x + dx * t - x, py = cam.y + dy * t - y, pz = cam.z + dz * t - z;
  return px * px + py * py + pz * pz < r * r;
}
