// Passengers (pure). PRD 4.1 state machine, S2 part: calm → surprised → panic, knocked out → getting up → panic → calm.
// What moves them is noise (소란도): hits, breaks, knock-outs, throws and landings add noise events that fade with
// distance and time; each type has its own thresholds (data/npcs.json). Panicking passengers leave the seat and run up
// the aisle away from the noise; calm ones walk back to their seat and sit down. Knocked-out passengers are ragdolls
// (src/physics/passengers.ts); this module only times the knock-out and the getting up.
import type { CabinConfig, Cabin, Zone } from './cabin';
import type { HairStyle, Look } from './character';
import { approachAngle } from './geom';
import type { Weight } from './objects';
import type { Rng } from './rng';

export type NpcState = 'calm' | 'surprised' | 'panic' | 'out' | 'up';
export type NoiseKind = 'hit' | 'break' | 'knockOut' | 'throw' | 'land' | 'spill' | 'slip' | 'lurch' | 'breach';
export const NOISE_KINDS: readonly NoiseKind[] = ['hit', 'break', 'knockOut', 'throw', 'land', 'spill', 'slip', 'lurch', 'breach'];

export interface NpcType {
  id: string; name: string;
  /** Noise level that surprises / panics this type (0..). */
  surpriseAt: number; panicAt: number;
  surprisedSeconds: number; panicSeconds: number; knockoutSeconds: number;
  walkSpeed: number; fleeSpeed: number;
  /** Throw speed class when the player throws this passenger. */
  weight: Weight;
  /** Sleeps while calm (closed eyes). */
  sleeps: boolean;
  /** A calm passenger of this type gets up for a walk to an end of the aisle and back about this often (s; 0 never). */
  strollSeconds: number;
  /** Tags the rules see (e.g. person). */
  tags: string[];
  /** Waits standing at a post (crew, security) instead of sitting (S6). */
  stands: boolean;
  /** From this suppression gauge level (0..1) on, they come after the player at chaseSpeed (null: never; S6). */
  chaseFrom: number | null; chaseSpeed: number;
}
export interface NpcPlacement { type: string; look: number; row: number; side: 'left' | 'right'; seat: number }
export interface NoiseConfig { radius: number; seconds: number; capacity: number; amount: Record<NoiseKind, number> }
export interface KnockoutConfig {
  /** Only something launched in the last launchSeconds knocks a passenger out: thrown or punched by the player, a
   *  knocked-out passenger flying off, or anything those hit on the way (a chain). Things shoved by walking do not. */
  launchSeconds: number;
  /** An impact knocks an upright passenger out when the thing is at least this fast (on its own and relative to the
   *  passenger) and its speed × mass reaches `momentum`. */
  minSpeed: number; momentum: number;
  /** A punch sends a passenger flying at hitSpeed forward plus hitUp upward; an impact passes on impactShare of the
   *  impactor's speed (plus impactUp); nothing sends a passenger faster than maxSpeed. */
  hitSpeed: number; hitUp: number; impactShare: number; impactUp: number; maxSpeed: number;
}
export interface PilotPlacement { type: string; look: number; seat: number }
/** Crew and security posts (S6): a standing spot in a zone (x across, z from the zone's front), facing yawDeg. */
export interface StaffPlacement { type: string; look: number; zone: Zone; x: number; z: number; yawDeg: number }

export interface NpcConfig {
  types: Record<string, NpcType>; looks: Look[]; placements: NpcPlacement[];
  /** The cockpit crew (S5): pilot seat 0 left, 1 right. */
  pilots: PilotPlacement[];
  /** Crew and security at their posts (S6). */
  staff: StaffPlacement[];
  noise: NoiseConfig; knockout: KnockoutConfig;
  /** A ragdoll counts as lying still when its torso is slower than `speed` for `seconds`. */
  rest: { speed: number; seconds: number };
  getUpSeconds: number;
  /** Turn rate while walking (rad/s) and how close counts as arrived (m). */
  turnRate: number; arriveDistance: number;
  ragdoll: { linearDamping: number; angularDamping: number; friction: number; restitution: number };
  /** A ragdoll torso whose velocity changes this much in one step has landed hard (noise). */
  landSpeed: number;
}
export type { HairStyle };

// ---- Noise field ----

export interface NoiseSample { level: number; x: number; z: number }

/** Recent noise events in a fixed ring (NFR-02: no allocation). The level heard at a point is the loudest event's
 *  amount × (1 - distance / radius) × (1 - age / seconds). */
export class NoiseField {
  private readonly x: Float32Array; private readonly z: Float32Array;
  private readonly amount: Float32Array; private readonly age: Float32Array;
  private next = 0;
  constructor(private readonly cfg: NoiseConfig) {
    const n = cfg.capacity;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.amount = new Float32Array(n); this.age = new Float32Array(n).fill(Infinity);
  }
  add(kind: NoiseKind, x: number, z: number, scale = 1): void {
    const i = this.next; this.next = (i + 1) % this.x.length;
    this.x[i] = x; this.z[i] = z; this.amount[i] = this.cfg.amount[kind] * scale; this.age[i] = 0;
  }
  step(dt: number): void { for (let i = 0; i < this.age.length; i++) this.age[i] += dt; }
  sample(x: number, z: number, out: NoiseSample): NoiseSample {
    out.level = 0; out.x = x; out.z = z;
    const r = this.cfg.radius, s = this.cfg.seconds;
    for (let i = 0; i < this.x.length; i++) {
      if (this.age[i] >= s) continue;
      const d = Math.hypot(this.x[i] - x, this.z[i] - z);
      if (d >= r) continue;
      const l = this.amount[i] * (1 - d / r) * (1 - this.age[i] / s);
      if (l > out.level) { out.level = l; out.x = this.x[i]; out.z = this.z[i]; }
    }
    return out;
  }
}

// ---- Cabin geometry for walking ----

/** What a walking passenger needs to know about the cabin. */
export interface NpcGeometry {
  aisleHalf: number; blockOuter: number; frontSpace: number; pitch: number; rows: number;
  seatDepth: number; seatHeight: number; legroom: number;
  /** Where panicking passengers run to: near the front and the rear bulkhead. */
  frontZ: number; rearZ: number; halfWidth: number;
}
export function npcGeometry(cabin: Cabin, c: CabinConfig, margin: number): NpcGeometry {
  return {
    aisleHalf: c.aisleWidth / 2, blockOuter: c.aisleWidth / 2 + c.seatsPerSide * c.seatWidth, frontSpace: c.frontSpace,
    pitch: c.seatPitch, rows: c.rows, seatDepth: c.seatDepth, seatHeight: c.seatHeight,
    legroom: c.seatPitch - c.seatDepth - c.backThickness,
    frontZ: margin, rearZ: cabin.length - margin, halfWidth: cabin.halfWidth,
  };
}

/** Floor height under (x, z): a seat cushion top inside a seat footprint, else the floor (passengers climb over seats). */
export function groundUnder(g: NpcGeometry, x: number, z: number): number {
  const ax = Math.abs(x);
  if (ax < g.aisleHalf || ax > g.blockOuter) return 0;
  const r = Math.floor((z - g.frontSpace) / g.pitch);
  if (r < 0 || r >= g.rows) return 0;
  const dz = z - g.frontSpace - r * g.pitch;
  return dz <= g.seatDepth ? g.seatHeight : 0;
}

// ---- Passenger ----

export interface Npc {
  id: number; type: NpcType; look: number;
  /** The seat: hip point when seated (x, z), its cushion top, and the legroom line in front of it. */
  seatX: number; seatZ: number; cushion: number; legroomZ: number;
  /** Feet position and facing while upright (from the ragdoll torso while knocked out). */
  x: number; y: number; z: number; yaw: number;
  /** Distance walked (drives the walk cycle) and how much it is walking now (0..1). */
  stride: number; moving: number;
  state: NpcState; timer: number; seated: boolean;
  /** Where the panic run goes (z in the aisle). */
  fleeZ: number;
  /** Seconds the ragdoll has been lying still. */
  restT: number;
  /** Total knock-outs (checks, score later). */
  knockouts: number;
  /** Seconds until the next stroll (NaN: not planned yet); on a stroll (walking to fleeZ, then back to the seat). */
  strollT: number; strolling: boolean;
  /** Cockpit crew: walks in the cockpit (cockpitGeometry), not in economy. */
  cockpit: boolean;
  /** Crew and security: walk the whole plane (planeGeometry) and wait standing at their post (S6). */
  staff: boolean;
  /** Facing when back in the seat or at the post. */
  homeYaw: number;
  /** Coming after the player (S6): where they head (set by the game each frame), and the seconds they wait after a
   *  catch. */
  chasing: boolean; targetX: number; targetZ: number; holdT: number;
}

/** Facing the nose (seats face -z). */
export const SEAT_YAW = 0;

/** The cockpit for its crew (S5): open floor between the console and the cockpit partition, no seat rows. */
export function cockpitGeometry(cabin: Cabin, c: CabinConfig, margin: number): NpcGeometry {
  const [z0, z1] = cabin.zones.cockpit;
  return {
    aisleHalf: cabin.halfWidth, blockOuter: cabin.halfWidth, frontSpace: 0, pitch: c.seatPitch, rows: 0, seatDepth: c.seatDepth, seatHeight: c.seatHeight,
    legroom: 0, frontZ: z0 + c.consoleDepth + margin, rearZ: z1 - margin, halfWidth: cabin.halfWidth,
  };
}

/** The whole plane for those who walk all of it (crew, security, chasers; S6): economy's seat rows, from behind the
 *  cockpit console to the back of the hold. */
export function planeGeometry(cabin: Cabin, c: CabinConfig, margin: number): NpcGeometry {
  return { ...npcGeometry(cabin, c, margin), frontZ: cabin.zMin + c.consoleDepth + margin, rearZ: cabin.zMax - margin };
}

/** Gap between a seated back and the seat back (m). */
const BACK_GAP = 0.02;

export function placeNpcs(cabin: Cabin, c: CabinConfig, cfg: NpcConfig, torsoDepth: number): Npc[] {
  const crew = cfg.pilots.map((p, k): Npc => {
    const s = cabin.pilotSeats[p.seat], seatZ = s.z - torsoDepth / 2 - BACK_GAP;
    return {
      id: cfg.placements.length + k, type: cfg.types[p.type], look: p.look, seatX: s.x, seatZ, cushion: s.cushion, legroomZ: s.frontZ,
      x: s.x, y: s.cushion, z: seatZ, yaw: SEAT_YAW, stride: 0, moving: 0,
      state: 'calm', timer: 0, seated: true, fleeZ: 0, restT: 0, knockouts: 0, strollT: NaN, strolling: false, cockpit: true,
      staff: false, homeYaw: SEAT_YAW, chasing: false, targetX: 0, targetZ: 0, holdT: 0,
    };
  });
  const staff = cfg.staff.map((p, k): Npc => {
    const x = p.x, z = cabin.zones[p.zone][0] + p.z, yaw = p.yawDeg * Math.PI / 180;
    return {
      id: cfg.placements.length + cfg.pilots.length + k, type: cfg.types[p.type], look: p.look, seatX: x, seatZ: z, cushion: 0, legroomZ: z,
      x, y: 0, z, yaw, stride: 0, moving: 0,
      state: 'calm', timer: 0, seated: true, fleeZ: 0, restT: 0, knockouts: 0, strollT: NaN, strolling: false, cockpit: false,
      staff: true, homeYaw: yaw, chasing: false, targetX: 0, targetZ: 0, holdT: 0,
    };
  });
  return cfg.placements.map((p, id): Npc => {
    const s = p.side === 'left' ? -1 : 1, seatX = s * (c.aisleWidth / 2 + (p.seat + 0.5) * c.seatWidth);
    const seatZ = cabin.rowZ[p.row] + c.seatDepth - torsoDepth / 2 - BACK_GAP;
    const legroomZ = cabin.rowZ[p.row] - (c.seatPitch - c.seatDepth - c.backThickness) / 2;
    return {
      id, type: cfg.types[p.type], look: p.look, seatX, seatZ, cushion: c.seatHeight, legroomZ,
      x: seatX, y: c.seatHeight, z: seatZ, yaw: SEAT_YAW, stride: 0, moving: 0,
      state: 'calm', timer: 0, seated: true, fleeZ: 0, restT: 0, knockouts: 0, strollT: NaN, strolling: false, cockpit: false,
      staff: false, homeYaw: SEAT_YAW, chasing: false, targetX: 0, targetZ: 0, holdT: 0,
    };
  }).concat(crew, staff);
}

/** A pilot at the controls: in their seat and not knocked out, surprised or panicking. */
/** In a seat block (not on their feet): seated, and of a type that sits (crew and security stand at their posts). */
export const inSeat = (n: Npc): boolean => n.seated && !n.type.stands;
export const flying = (n: Npc): boolean => n.cockpit && n.seated && n.state === 'calm';

/** Knocked out (punch, impact, grabbed): the ragdoll takes over until it has lain still and the knock-out time is up. */
export function knockOut(n: Npc): void {
  n.state = 'out'; n.timer = n.type.knockoutSeconds; n.restT = 0; n.seated = false; n.moving = 0; n.knockouts++; n.strolling = false;
}

/** Result of an update: nothing, or the passenger starts getting up (the caller switches the ragdoll off). */
export const NPC_NONE = 0, NPC_GET_UP = 1;

/** One frame for one passenger. heard: the loudest noise here; ragdollSpeed: the torso speed while knocked out
 *  (Infinity while held, so a carried passenger does not recover); rng: plans strolls (none without it). */
export function updateNpc(n: Npc, dt: number, heard: NoiseSample, ragdollSpeed: number, g: NpcGeometry, cfg: NpcConfig, rng: Rng | null = null): number {
  const t = n.type;
  switch (n.state) {
    case 'calm':
      if (heard.level >= t.surpriseAt) { n.state = 'surprised'; n.timer = t.surprisedSeconds; n.fleeZ = fleeTarget(n.z, heard.z, g); n.strolling = false; }
      else if (n.chasing) chase(n, dt, g, cfg);
      else if (n.strolling) stroll(n, dt, g, cfg);
      else if (!n.seated) walkToSeat(n, dt, t.walkSpeed, g, cfg);
      else { n.moving = 0; planStroll(n, dt, g, rng); }
      if (heard.level >= t.panicAt) { startPanic(n, heard, g); n.strolling = false; }
      return NPC_NONE;
    case 'surprised':
      n.moving = 0;
      if (heard.level >= t.panicAt) { startPanic(n, heard, g); return NPC_NONE; }
      n.timer -= dt;
      if (n.timer <= 0) n.state = 'calm';
      return NPC_NONE;
    case 'panic':
      if (heard.level >= t.surpriseAt) { n.timer = Math.max(n.timer, t.panicSeconds); n.fleeZ = fleeTarget(n.z, heard.z, g); }
      n.timer -= dt;
      flee(n, dt, t.fleeSpeed, g, cfg);
      if (n.timer <= 0) n.state = 'calm';
      return NPC_NONE;
    case 'out':
      if (ragdollSpeed < cfg.rest.speed) n.restT += dt; else n.restT = 0;
      if (n.restT >= cfg.rest.seconds) n.timer -= dt;
      if (n.timer <= 0) { n.state = 'up'; n.timer = cfg.getUpSeconds; return NPC_GET_UP; }
      return NPC_NONE;
    case 'up':
      n.timer -= dt;
      if (n.timer <= 0) { n.state = 'panic'; n.timer = t.panicSeconds; n.fleeZ = fleeTarget(n.z, n.z, g); }
      return NPC_NONE;
  }
}

/** Seated and calm: count down to the next stroll (a random share of strollSeconds), then get up for it. */
function planStroll(n: Npc, dt: number, g: NpcGeometry, rng: Rng | null): void {
  const every = n.type.strollSeconds;
  if (!rng || every <= 0 || n.type.sleeps) return;
  if (Number.isNaN(n.strollT)) n.strollT = every * (STROLL_MIN_SHARE + rng.next());
  n.strollT -= dt;
  if (n.strollT > 0) return;
  n.strollT = NaN; n.strolling = true;
  n.fleeZ = rng.next() < 0.5 ? g.frontZ : g.rearZ;
}
/** Strolls start between this share and 1 + this share of strollSeconds after sitting down. */
const STROLL_MIN_SHARE = 0.5;

/** A stroll: out to the aisle and along it to fleeZ at walking pace; once there, back to the seat. */
function stroll(n: Npc, dt: number, g: NpcGeometry, cfg: NpcConfig): void {
  flee(n, dt, n.type.walkSpeed, g, cfg);
  if (inAisle(n, g) && Math.abs(n.z - n.fleeZ) <= cfg.arriveDistance) n.strolling = false;
}

function startPanic(n: Npc, heard: NoiseSample, g: NpcGeometry): void {
  n.state = 'panic'; n.timer = n.type.panicSeconds; n.fleeZ = fleeTarget(n.z, heard.z, g);
}

/** Run to the end of the aisle away from the noise (to the farther end when the noise is right here). */
export function fleeTarget(z: number, noiseZ: number, g: NpcGeometry): number {
  if (noiseZ < z - 1e-3) return g.rearZ;
  if (noiseZ > z + 1e-3) return g.frontZ;
  return z - g.frontZ > g.rearZ - z ? g.frontZ : g.rearZ;
}

/** Where the passenger stands up after a knock-out: feet on whatever is under the torso. */
export function standUpAt(n: Npc, x: number, z: number, yaw: number, g: NpcGeometry): void {
  n.x = clampX(x, g); n.z = Math.min(g.rearZ, Math.max(g.frontZ, z)); n.y = groundUnder(g, n.x, n.z); n.yaw = yaw; n.seated = false;
}

/** Standing up keeps this far from the side walls (m). */
const WALL_KEEP = 0.25;
const clampX = (x: number, g: NpcGeometry) => Math.max(-g.halfWidth + WALL_KEEP, Math.min(g.halfWidth - WALL_KEEP, x));

/** Moves toward (tx, tz) at `speed`, turning to face the way. True when there. */
function walk(n: Npc, tx: number, tz: number, speed: number, dt: number, g: NpcGeometry, cfg: NpcConfig): boolean {
  const dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
  if (d <= cfg.arriveDistance) { n.x = tx; n.z = tz; n.y = groundUnder(g, n.x, n.z); return true; }
  const step = Math.min(d, speed * dt);
  n.x += dx / d * step; n.z += dz / d * step; n.stride += step; n.moving = 1;
  n.y = groundUnder(g, n.x, n.z);
  n.yaw = approachAngle(n.yaw, Math.atan2(-dx, -dz), cfg.turnRate * dt);
  return false;
}

const inAisle = (n: Npc, g: NpcGeometry) => Math.abs(n.x) <= g.aisleHalf;

/** Back to the seat: out of the seat block into the aisle, along the aisle to the seat's row, sideways along the
 *  legroom, then sit. */
export function walkToSeat(n: Npc, dt: number, speed: number, g: NpcGeometry, cfg: NpcConfig): void {
  const e = cfg.arriveDistance;
  if (Math.abs(n.x - n.seatX) <= e && n.z >= n.legroomZ - e && n.z <= n.seatZ + e) {
    if (walk(n, n.seatX, n.seatZ, speed, dt, g, cfg)) { n.seated = true; n.moving = 0; n.yaw = n.homeYaw; n.y = n.cushion; }
    return;
  }
  const onRowLine = Math.abs(n.z - n.legroomZ) <= cfg.arriveDistance && (inAisle(n, g) || Math.sign(n.x) === Math.sign(n.seatX));
  if (!onRowLine && !inAisle(n, g)) { walk(n, 0, n.z, speed, dt, g, cfg); return; }
  if (!onRowLine) { walk(n, 0, n.legroomZ, speed, dt, g, cfg); return; }
  walk(n, n.seatX, n.legroomZ, speed, dt, g, cfg);
}

/** Coming after the player (S6): out of the seat block into the aisle, along it to the player's z, then straight at
 *  them. Waits while holdT runs (just caught them). */
const CHASE_ROW_SLACK = 0.6;
export function chase(n: Npc, dt: number, g: NpcGeometry, cfg: NpcConfig): void {
  n.seated = false;
  if (n.holdT > 0) { n.holdT -= dt; n.moving = 0; return; }
  const speed = n.type.chaseSpeed, far = Math.abs(n.z - n.targetZ) > CHASE_ROW_SLACK;
  if (far && !inAisle(n, g)) walk(n, 0, n.z, speed, dt, g, cfg);
  else if (far) walk(n, 0, n.targetZ, speed, dt, g, cfg);
  else walk(n, n.targetX, n.targetZ, speed, dt, g, cfg);
}

/** Panic run: out into the aisle, then along it to fleeZ; at the end, stand there. */
export function flee(n: Npc, dt: number, speed: number, g: NpcGeometry, cfg: NpcConfig): void {
  n.seated = false;
  if (!inAisle(n, g)) {
    // Leave the seat block along the legroom line when sitting, else straight across.
    const leaveZ = Math.abs(n.x - n.seatX) <= cfg.arriveDistance && Math.abs(n.z - n.seatZ) <= cfg.arriveDistance ? n.legroomZ : n.z;
    if (Math.abs(n.z - leaveZ) > cfg.arriveDistance) walk(n, n.x, leaveZ, speed, dt, g, cfg);
    else walk(n, 0, n.z, speed, dt, g, cfg);
    return;
  }
  if (walk(n, 0, n.fleeZ, speed, dt, g, cfg)) n.moving = 0;
}

/** Face shown on the head. */
export type Face = 'calm' | 'sleep' | 'surprised' | 'panic' | 'out';
export function faceOf(n: Npc): Face {
  switch (n.state) {
    case 'calm': return n.type.sleeps && n.seated ? 'sleep' : 'calm';
    case 'surprised': return 'surprised';
    case 'panic': return 'panic';
    default: return 'out';
  }
}

// ---- Knock-out rules ----

/** True when an impact by a thing of this speed and mass knocks an upright passenger out. */
export const impactKnocksOut = (speed: number, mass: number, k: KnockoutConfig): boolean => speed >= k.minSpeed && speed * mass >= k.momentum;

/** Velocity a knocked-out passenger flies off with after an impact with velocity v. */
export function impactKnock(vx: number, vy: number, vz: number, k: KnockoutConfig, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const s = Math.hypot(vx, vy, vz), share = s > 1e-6 ? Math.min(k.maxSpeed, s * k.impactShare) / s : 0;
  out.x = vx * share; out.y = vy * share + k.impactUp; out.z = vz * share;
  return out;
}

/** Velocity a punch facing `yaw` gives a passenger. */
export function punchKnock(yaw: number, k: KnockoutConfig, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  out.x = -Math.sin(yaw) * k.hitSpeed; out.y = k.hitUp; out.z = -Math.cos(yaw) * k.hitSpeed;
  return out;
}

/** Pushes the player's circle out of upright, standing passengers (seated ones are inside the seat block). */
export function pushOutOfNpcs(p: { x: number; z: number }, r: number, npcs: readonly Npc[], npcRadius: number): void {
  for (const n of npcs) {
    if (inSeat(n) || n.state === 'out') continue;
    const dx = p.x - n.x, dz = p.z - n.z, d = Math.hypot(dx, dz), min = r + npcRadius;
    if (d >= min || d < 1e-6) continue;
    p.x += dx / d * (min - d); p.z += dz / d * (min - d);
  }
}
