// Physics world (Rapier, ADR-002). The static cabin, one rigid body per placed object, a kinematic capsule that follows
// the player (it shoves loose things aside; the player's own walking stays the pure sim movement), and a fixed pool of
// debris pieces. Fixed-rate steps with an accumulator. No browser globals: unit tests run it in Node.
// Breaking (FR-06): a breakable whose velocity changes by its break speed in one step, apart from gravity, is swapped
// for its pre-split pieces. The decisions themselves are pure functions in src/sim/ (interact, debris).
import type { Rng } from '../sim/rng';
import RAPIER from '@dimforge/rapier3d-compat';
import { BIN_DOOR_HALF_M, type Cabin } from '../sim/cabin';
import { insideBin } from '../sim/bins';
import { burstVelocity, pieceScale, pieceSlot, type PhysicsConfig } from '../sim/debris';
import { mulQuat, quatFromEulerDeg, quatFromYaw, rotateVec, type Quat, type Vec3 } from '../sim/geom';
import { breaks, impactDeltaV } from '../sim/interact';
import { impactKnock, impactKnocksOut, type KnockoutConfig } from '../sim/npc';
import type { ObjectType, Part, PlacedObject } from '../sim/objects';
import { EV_BREAK, EV_GONE, EV_KNOCKOUT, NO_GROUPS, OBJECT_GROUPS, OBJECT_HELD, OBJECT_NO_PLAYER, OWNER_OBJECT, OWNER_PART, OWNER_UPRIGHT, owner, ownerIndex, ownerKind, PIECE_GROUPS, PLAYER_GROUPS, STATIC_GROUPS } from './groups';
import { Passengers, type PassengerSetup } from './passengers';
import { PART_COUNT } from '../sim/character';

let ready: Promise<void> | null = null;
/** Loads the physics engine (WebAssembly). Call once before creating a world. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}


/** Object states. */
/** Gravity changes smaller than this (m/s², summed over axes) do not wake sleeping things. Turbulence kicks are mostly
 *  up, this much of the speed sideways. Things being sucked toward a breach count as launched this long (s). */
const GRAVITY_EPS = 0.05, KICK_SIDE = 0.6, SUCK_LAUNCH = 0.5;
export const RESTING = 0, HELD = 1, BROKEN = 2;

export interface PlayerShape { radius: number; height: number }

/** Events the game turns into noise (src/sim/npc.ts NoiseField): a break, a knock-out by an impact, a hard landing of
 *  a ragdoll. Kept in a small ring; when it is full the oldest is overwritten (noise is approximate). */
export { EV_BREAK, EV_GONE, EV_KNOCKOUT, EV_LAND } from './groups';
const EVENT_RING = 32;
/** Chain depths stop counting here (they fit a byte). */
const MAX_CHAIN = 250;


/** Passengers in the world: their bodies plus the knock-out rules. */
export interface PeopleSetup extends PassengerSetup { knockout: KnockoutConfig }

function colliderFor(shape: Part['shape'], size: Vec3): RAPIER.ColliderDesc {
  switch (shape) {
    case 'box': return RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2);
    case 'cylinder': return RAPIER.ColliderDesc.cylinder(size.y / 2, size.x / 2);
    case 'cone': return RAPIER.ColliderDesc.cone(size.y / 2, size.x / 2);
    case 'sphere': return RAPIER.ColliderDesc.ball(size.x / 2);
  }
}
function shapeFor(shape: Part['shape'], size: Vec3): RAPIER.Shape {
  switch (shape) {
    case 'box': return new RAPIER.Cuboid(size.x / 2, size.y / 2, size.z / 2);
    case 'cylinder': return new RAPIER.Cylinder(size.y / 2, size.x / 2);
    case 'cone': return new RAPIER.Cone(size.y / 2, size.x / 2);
    case 'sphere': return new RAPIER.Ball(size.x / 2);
  }
}

export class PhysicsWorld {
  readonly count: number;
  readonly types: ObjectType[];
  /** Per object: position xyz, rotation xyzw, state (RESTING / HELD / BROKEN). */
  readonly pos: Float32Array; readonly rot: Float32Array; readonly state: Uint8Array;
  /** Per piece slot: position, rotation, scale (0 = hidden), the part it shows, and a counter that changes when the
   *  slot is given a new part (the view rebuilds its mesh then). */
  readonly piecePos: Float32Array; readonly pieceRot: Float32Array; readonly pieceScale: Float32Array;
  readonly piecePart: (Part | null)[]; readonly pieceVersion: Uint32Array;
  /** Totals for the guide, HUD and checks. */
  broken = 0; thrown = 0;
  held = -1;

  private readonly world: RAPIER.World;
  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly prevVel: Float32Array;
  private readonly grace: Float32Array;
  private readonly ignorePlayer: Float32Array;
  /** Seconds left in which each object counts as launched (thrown, punched, or hit by something launched). */
  readonly launched: Float32Array;
  /** Chain depth each launched object passes on (1: the player threw or hit it; +1 per thing in between). */
  readonly chain: Uint8Array;
  private readonly player: RAPIER.RigidBody;
  private readonly playerHalf: number;
  private readonly pieceBodies: RAPIER.RigidBody[] = [];
  private readonly pieceColliders: RAPIER.Collider[] = [];
  private readonly pieceActive: Uint8Array;
  private readonly pieceAge: Float32Array;
  private readonly step: number;
  private acc = 0;
  private debrisSeconds: number;
  private debrisMax: number;
  private readonly hold = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly v = { x: 0, y: 0, z: 0 };
  private readonly base = { x: 0, y: 0, z: 0 };
  private readonly w = { x: 0, y: 0, z: 0 };
  private readonly q: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly q2: Quat = { x: 0, y: 0, z: 0, w: 1 };
  private readonly queue = new RAPIER.EventQueue(true);
  private readonly owners = new Map<number, number>();
  private readonly cabin: Cabin;
  private readonly knock: KnockoutConfig | null;
  /** Passenger bodies (null in a world without passengers). */
  readonly people: Passengers | null;
  /** Event ring for noise: read eventCount entries (oldest first) then call clearEvents. */
  readonly eventKind = new Uint8Array(EVENT_RING); readonly eventX = new Float32Array(EVENT_RING); readonly eventZ = new Float32Array(EVENT_RING);
  /** The object an event is about (a break: the broken object), else -1. */
  readonly eventObj = new Int16Array(EVENT_RING);
  /** Chain depth of an event (1: the player's own doing). */
  readonly eventDepth = new Uint8Array(EVENT_RING);
  /** Overhead-bin doors (cabin.binDoors order): closed doors are static walls; open ones are gone. */
  private readonly doorColliders: RAPIER.Collider[] = [];
  readonly doorOpen: Uint8Array;
  private readonly shelfY: number;
  eventCount = 0;
  private eventHead = 0;

  constructor(cabin: Cabin, objects: readonly PlacedObject[], player: PlayerShape, private readonly cfg: PhysicsConfig, debris: { seconds: number; max: number }, people: PeopleSetup | null = null) {
    this.world = new RAPIER.World({ x: 0, y: -cfg.gravity, z: 0 });
    this.step = 1 / cfg.stepHz;
    this.world.timestep = this.step;
    for (const p of cabin.parts) {
      if (p.kind === 'window') continue;
      const b = p.box;
      this.world.createCollider(RAPIER.ColliderDesc.cuboid((b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, (b.z1 - b.z0) / 2)
        .setTranslation((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)
        .setFriction(cfg.friction).setCollisionGroups(STATIC_GROUPS));
    }
    for (const d of cabin.binDoors) {
      this.doorColliders.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(BIN_DOOR_HALF_M, (d.y1 - d.y0) / 2, (d.z1 - d.z0) / 2)
        .setTranslation(d.x, (d.y0 + d.y1) / 2, (d.z0 + d.z1) / 2).setFriction(cfg.friction).setCollisionGroups(STATIC_GROUPS)));
    }
    this.doorOpen = new Uint8Array(cabin.binDoors.length);
    this.shelfY = cabin.binShelfY;
    this.cabin = cabin;
    this.count = objects.length;
    this.types = objects.map((o) => o.type);
    this.pos = new Float32Array(this.count * 3); this.rot = new Float32Array(this.count * 4); this.state = new Uint8Array(this.count);
    this.prevVel = new Float32Array(this.count * 3); this.grace = new Float32Array(this.count).fill(cfg.breakGraceSeconds);
    this.ignorePlayer = new Float32Array(this.count); this.launched = new Float32Array(this.count); this.chain = new Uint8Array(this.count).fill(1);
    for (const o of objects) {
      quatFromYaw(o.yaw, this.q);
      const desc = o.type.loose ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed();
      const body = this.world.createRigidBody(desc.setTranslation(o.x, o.y, o.z).setRotation(this.q)
        .setLinearDamping(cfg.linearDamping).setAngularDamping(cfg.angularDamping).setCcdEnabled(true));
      const col = this.world.createCollider(colliderFor(o.type.collider.shape, o.type.collider.size).setMass(o.type.mass)
        .setFriction(cfg.friction).setRestitution(cfg.restitution).setCollisionGroups(OBJECT_GROUPS)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body);
      this.bodies.push(body); this.colliders.push(col);
      this.owners.set(col.handle, owner(OWNER_OBJECT, o.id));
      this.pos.set([o.x, o.y, o.z], o.id * 3); this.rot.set([this.q.x, this.q.y, this.q.z, this.q.w], o.id * 4);
    }
    this.playerHalf = player.height / 2;
    this.player = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, this.playerHalf, 0));
    this.world.createCollider(RAPIER.ColliderDesc.capsule(Math.max(0.01, this.playerHalf - player.radius), player.radius)
      .setCollisionGroups(PLAYER_GROUPS), this.player);

    const n = cfg.piecePool;
    this.piecePos = new Float32Array(n * 3); this.pieceRot = new Float32Array(n * 4); this.pieceScale = new Float32Array(n);
    this.piecePart = new Array<Part | null>(n).fill(null); this.pieceVersion = new Uint32Array(n);
    this.pieceActive = new Uint8Array(n); this.pieceAge = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setEnabled(false)
        .setLinearDamping(cfg.linearDamping).setAngularDamping(cfg.angularDamping));
      this.pieceColliders.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(0.05, 0.05, 0.05).setFriction(cfg.friction)
        .setRestitution(cfg.restitution).setCollisionGroups(NO_GROUPS), body));
      this.pieceBodies.push(body);
    }
    this.debrisSeconds = debris.seconds; this.debrisMax = debris.max;
    this.knock = people?.knockout ?? null;
    this.people = people ? new Passengers(this.world, people, (h, c) => this.owners.set(h, c), (kind, x, z) => this.emit(kind, x, z), cfg.gravity) : null;
  }

  /** Opens bin door k (its wall is gone). False when it was open already. */
  openDoor(k: number): boolean {
    if (this.doorOpen[k]) return false;
    this.doorOpen[k] = 1;
    this.doorColliders[k].setCollisionGroups(NO_GROUPS);
    return true;
  }
  /** Every resting thing inside bin k tips out toward the aisle at outSpeed (plus up), counting as launched for `launch`
   *  seconds. Returns how many. */
  tipOut(k: number, outSpeed: number, up: number, launch: number, chain = 1): number {
    const d = this.cabin.binDoors[k];
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== RESTING || !insideBin(d, this.shelfY, this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2])) continue;
      this.v.x = -d.side * outSpeed; this.v.y = up; this.v.z = 0;
      this.bodies[i].setLinvel(this.v, true);
      this.prevVel[i * 3] = this.v.x; this.prevVel[i * 3 + 1] = this.v.y; this.prevVel[i * 3 + 2] = 0;
      this.launched[i] = Math.max(this.launched[i], launch); this.chain[i] = chain;
      n++;
    }
    return n;
  }

  /** Records a noise event. */
  emit(kind: number, x: number, z: number, object = -1, depth = 1): void {
    const i = (this.eventHead + this.eventCount) % EVENT_RING;
    this.eventKind[i] = kind; this.eventX[i] = x; this.eventZ[i] = z; this.eventObj[i] = object; this.eventDepth[i] = depth;
    if (this.eventCount < EVENT_RING) this.eventCount++; else this.eventHead = (this.eventHead + 1) % EVENT_RING;
  }
  /** Index into the event arrays of the n-th unread event (0 = oldest). */
  eventAt(n: number): number { return (this.eventHead + n) % EVENT_RING; }
  clearEvents(): void { this.eventHead = (this.eventHead + this.eventCount) % EVENT_RING; this.eventCount = 0; }

  /** True while an object or a passenger is in the hand. */
  holding(): boolean { return this.held >= 0 || (this.people !== null && this.people.held >= 0); }

  /** Quality level change: how long pieces stay and how many show at once. */
  setDebris(seconds: number, max: number): void { this.debrisSeconds = seconds; this.debrisMax = Math.min(max, this.cfg.piecePool); }

  /** Where the player stands (feet). Applied at the next step. */
  setPlayer(x: number, y: number, z: number): void { this.player.setNextKinematicTranslation({ x, y: y + this.playerHalf, z }); }

  usable(i: number): boolean { return this.state[i] === RESTING && this.types[i].loose; }

  /** Picks up object i: it follows the hold point until thrown. */
  grab(i: number): boolean {
    if (this.held >= 0 || !this.usable(i)) return false;
    const b = this.bodies[i];
    b.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    const p = b.translation();
    this.hold.x = p.x; this.hold.y = p.y; this.hold.z = p.z;
    this.colliders[i].setCollisionGroups(OBJECT_HELD);
    this.state[i] = HELD; this.held = i;
    return true;
  }

  /** The hold point for the held object (called every frame while holding). */
  setHold(x: number, y: number, z: number, yaw: number): void { this.hold.x = x; this.hold.y = y; this.hold.z = z; this.hold.yaw = yaw; }

  /** Throws the held object with velocity v and a forward tumble. Returns its index, or -1 when nothing is held. */
  throwHeld(v: Vec3, spin: number, ignorePlayerSeconds: number, launch = 0, chain = 1): number {
    const i = this.held;
    if (i < 0) return -1;
    const b = this.bodies[i];
    b.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    b.setTranslation({ x: this.hold.x, y: this.hold.y, z: this.hold.z }, true);
    b.setLinvel(v, true);
    const h = Math.hypot(v.x, v.z) || 1;
    // Tumble end over end around the axis across the throw.
    b.setAngvel({ x: -v.z / h * spin, y: 0, z: v.x / h * spin }, true);
    this.prevVel[i * 3] = v.x; this.prevVel[i * 3 + 1] = v.y; this.prevVel[i * 3 + 2] = v.z;
    this.grace[i] = this.cfg.breakGraceSeconds;
    this.ignorePlayer[i] = ignorePlayerSeconds; this.launched[i] = launch; this.chain[i] = chain;
    this.colliders[i].setCollisionGroups(OBJECT_NO_PLAYER);
    this.state[i] = RESTING; this.held = -1; this.thrown++;
    return i;
  }

  /** Punch: breaks object i when `deltaV` (the change of velocity the punch gives it) reaches its break speed,
   *  otherwise pushes it with `impulse` scaled by `scale`. Returns true when it broke. */
  hit(i: number, impulse: Vec3, deltaV: number, scale: number, launch = 0, chain = 1): boolean {
    if (this.state[i] !== RESTING) return false;
    if (launch > 0) this.chain[i] = chain;
    this.launched[i] = Math.max(this.launched[i], launch);
    const t = this.types[i], b = this.bodies[i];
    if (t.break && breaks(deltaV, t.break.speed)) {
      const lv = b.linvel(), m = b.mass() || t.mass;
      this.v.x = lv.x + impulse.x / m; this.v.y = lv.y + impulse.y / m; this.v.z = lv.z + impulse.z / m;
      this.shatter(i, this.v);
      return true;
    }
    if (t.loose) b.applyImpulse({ x: impulse.x * scale, y: impulse.y * scale, z: impulse.z * scale }, true);
    return false;
  }

  /** Gravity in the cabin's frame (S5: the plane tilts). Things lying still wake when it turns. */
  setGravity(x: number, y: number, z: number): void {
    const g = this.world.gravity;
    if (Math.abs(g.x - x) + Math.abs(g.y - y) + Math.abs(g.z - z) < GRAVITY_EPS) return;
    this.world.gravity = { x, y, z };
    for (let i = 0; i < this.count; i++) if (this.state[i] === RESTING && this.types[i].loose) this.bodies[i].wakeUp();
    this.people?.wakeAll();
  }

  /** Every loose thing at rest counts as launched for `seconds` at chain depth `chain` (a hard tilt sets them going). */
  launchLoose(seconds: number, chain: number): void {
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== RESTING || !this.types[i].loose || this.launched[i] >= seconds) continue;
      this.launched[i] = seconds; this.chain[i] = Math.min(MAX_CHAIN, chain);
    }
  }

  /** Turbulence: `n` random loose things jump (up to `speed` m/s, mostly up). */
  kick(n: number, speed: number, rng: Rng): void {
    for (let k = 0; k < n; k++) {
      const i = Math.floor(rng.next() * this.count);
      if (this.state[i] !== RESTING || !this.types[i].loose) continue;
      const b = this.bodies[i], v = b.linvel(), s = speed * (0.5 + rng.next() / 2);
      b.setLinvel({ x: v.x + (rng.next() - 0.5) * s * KICK_SIDE, y: v.y + s, z: v.z + (rng.next() - 0.5) * s * KICK_SIDE }, true);
    }
  }

  /** Suction toward breaches: `field` gives the pull (m/s²) at a point and the breach a thing is close enough to
   *  leave through (-1: none). Things that can be pulled (`pullable`) speed up toward it; those at a breach leave the
   *  plane (an EV_GONE event at chain depth `depth`). Returns how many left. */
  suck(dt: number, pullable: Uint8Array, depth: number, field: (x: number, y: number, z: number, out: Vec3) => number): number {
    let gone = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== RESTING || !pullable[i]) continue;
      const k = i * 3, exit = field(this.pos[k], this.pos[k + 1], this.pos[k + 2], this.v);
      if (exit >= 0) { this.remove(i, depth); gone++; continue; }
      if (this.v.x === 0 && this.v.y === 0 && this.v.z === 0) continue;
      const b = this.bodies[i], lv = b.linvel();
      b.setLinvel({ x: lv.x + this.v.x * dt, y: lv.y + this.v.y * dt, z: lv.z + this.v.z * dt }, true);
      if (this.launched[i] < SUCK_LAUNCH) { this.launched[i] = SUCK_LAUNCH; this.chain[i] = Math.min(MAX_CHAIN, depth); }
    }
    return gone;
  }

  /** Object i waits out of the world (an animal still in its cage, S7): no body, not drawn, not counted broken. */
  park(i: number): void {
    this.bodies[i].setEnabled(false);
    this.colliders[i].setCollisionGroups(NO_GROUPS);
    this.state[i] = BROKEN;
  }
  /** A parked object comes in at (x, y, z) moving at v (launched for `launch` s at chain depth `chain`). */
  unpark(i: number, x: number, y: number, z: number, v: Vec3, launch: number, chain: number): void {
    const b = this.bodies[i];
    b.setTranslation({ x, y, z }, true); b.setEnabled(true); b.setLinvel(v, true);
    this.colliders[i].setCollisionGroups(OBJECT_GROUPS);
    this.state[i] = RESTING; this.grace[i] = this.cfg.breakGraceSeconds;
    this.launched[i] = launch; this.chain[i] = Math.min(MAX_CHAIN, chain);
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
  }
  /** A running animal (S7): its horizontal speed becomes (vx, vz), keeping what it falls; it counts as launched. */
  run(i: number, vx: number, vz: number, launch: number, chain: number): void {
    if (this.state[i] !== RESTING) return;
    const b = this.bodies[i], lv = b.linvel();
    b.setLinvel({ x: vx, y: lv.y, z: vz }, true);
    if (this.launched[i] < launch) { this.launched[i] = launch; this.chain[i] = Math.min(MAX_CHAIN, chain); }
  }

  /** Object i leaves the plane (through a breach): gone without pieces. */
  private remove(i: number, depth: number): void {
    const p = this.bodies[i].translation();
    this.bodies[i].setEnabled(false);
    this.colliders[i].setCollisionGroups(NO_GROUPS);
    this.state[i] = BROKEN; this.broken++;
    if (this.held === i) this.held = -1;
    this.emit(EV_GONE, p.x, p.z, i, depth);
  }

  /** Advances by dt (fixed steps; leftover time carries over, at most maxSubSteps per call). */
  advance(dt: number): void {
    if (!(dt > 0)) return;
    this.acc = Math.min(this.acc + dt, this.step * this.cfg.maxSubSteps);
    while (this.acc >= this.step) {
      this.acc -= this.step;
      if (this.held >= 0) {
        const b = this.bodies[this.held];
        b.setNextKinematicTranslation(this.hold);
        b.setNextKinematicRotation(quatFromYaw(this.hold.yaw, this.q));
      }
      this.people?.beforeStep();
      this.world.step(this.queue, this.people?.hooks);
      this.queue.drainCollisionEvents(this.onContact);
      this.afterStep();
      this.people?.afterStep(this.step);
    }
    this.readBack();
    this.people?.readBack();
  }

  /** A contact started: an upright passenger hit by an object or a flying ragdoll that is fast (relative to them) and
   *  heavy enough is knocked out. */
  private readonly onContact = (h1: number, h2: number, started: boolean): void => {
    if (!started || !this.people || !this.knock) return;
    const a = this.owners.get(h1), b = this.owners.get(h2);
    if (a === undefined || b === undefined) return;
    if (ownerKind(a) === OWNER_UPRIGHT) this.uprightHit(ownerIndex(a), b);
    else if (ownerKind(b) === OWNER_UPRIGHT) this.uprightHit(ownerIndex(b), a);
    else { this.spread(a, b); this.spread(b, a); }
  };

  /** Seconds `code` (an object or a ragdoll part) still counts as launched. */
  private launchLeft(code: number): number {
    const kind = ownerKind(code), idx = ownerIndex(code);
    if (kind === OWNER_OBJECT) return this.launched[idx];
    if (kind === OWNER_PART) return this.people!.launched[Math.floor(idx / PART_COUNT)];
    return 0;
  }
  /** Chain depth `code` (an object or a ragdoll part) passes on. */
  private chainOf(code: number): number {
    const kind = ownerKind(code), idx = ownerIndex(code);
    if (kind === OWNER_OBJECT) return this.chain[idx];
    if (kind === OWNER_PART) return this.people!.chain[Math.floor(idx / PART_COUNT)];
    return 1;
  }
  /** A launched thing that hits a loose object launches it too, one step further down the chain (a chain of hits can
   *  reach a passenger). A flying passenger's chain is already one past their own knock-out, so it passes on as is. */
  private spread(from: number, to: number): void {
    if (ownerKind(to) !== OWNER_OBJECT) return;
    const left = this.launchLeft(from), i = ownerIndex(to);
    if (left > this.launched[i] && this.state[i] === RESTING) { this.launched[i] = left; this.chain[i] = Math.min(MAX_CHAIN, this.chainOf(from) + (ownerKind(from) === OWNER_PART ? 0 : 1)); }
  }

  private uprightHit(j: number, other: number): void {
    const people = this.people!, k = this.knock!, kind = ownerKind(other), idx = ownerIndex(other);
    if (people.out[j] || this.launchLeft(other) <= 0) return;
    let vx: number, vy: number, vz: number, mass: number;
    if (kind === OWNER_OBJECT) {
      if (this.state[idx] !== RESTING || !this.types[idx].loose) return;
      vx = this.prevVel[idx * 3]; vy = this.prevVel[idx * 3 + 1]; vz = this.prevVel[idx * 3 + 2]; mass = this.types[idx].mass;
    } else if (kind === OWNER_PART) {
      if (Math.floor(idx / PART_COUNT) === j) return;
      vx = people.prevVel[idx * 3]; vy = people.prevVel[idx * 3 + 1]; vz = people.prevVel[idx * 3 + 2]; mass = people.mass();
    } else return;
    // The thing must be flying (a runner bumping into a suitcase on the floor is not hit by it) and fast relative to
    // the passenger (a runner shoving a suitcase ahead is not hit by it either).
    if (!impactKnocksOut(Math.hypot(vx, vy, vz), mass, k)) return;
    people.uprightVelocity(j, this.w);
    vx -= this.w.x; vy -= this.w.y; vz -= this.w.z;
    if (!impactKnocksOut(Math.hypot(vx, vy, vz), mass, k)) return;
    const depth = this.chainOf(other);
    people.knockOut(j, impactKnock(vx, vy, vz, k, this.v), k.launchSeconds, Math.min(MAX_CHAIN, depth + 1));
    people.torso(j, this.w);
    this.emit(EV_KNOCKOUT, this.w.x, this.w.z, -1, depth);
  }

  private afterStep(): void {
    const h = this.step, g = this.cfg.gravity;
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== RESTING || !this.types[i].loose) continue;
      if (this.launched[i] > 0) this.launched[i] -= h;
      if (this.ignorePlayer[i] > 0) { this.ignorePlayer[i] -= h; if (this.ignorePlayer[i] <= 0) this.colliders[i].setCollisionGroups(OBJECT_GROUPS); }
      const b = this.bodies[i];
      if (b.isSleeping()) continue;
      const v = b.linvel(), k = i * 3, brk = this.types[i].break;
      if (brk && this.grace[i] <= 0) {
        const dv = impactDeltaV(this.prevVel[k], this.prevVel[k + 1], this.prevVel[k + 2], v.x, v.y, v.z, g, h);
        if (breaks(dv, brk.speed)) {
          this.v.x = this.prevVel[k]; this.v.y = this.prevVel[k + 1]; this.v.z = this.prevVel[k + 2];
          this.shatter(i, this.v);
          continue;
        }
      }
      if (this.grace[i] > 0) this.grace[i] -= h;
      this.prevVel[k] = v.x; this.prevVel[k + 1] = v.y; this.prevVel[k + 2] = v.z;
    }
    for (let s = 0; s < this.pieceActive.length; s++) {
      if (this.pieceActive[s] === 0) continue;
      this.pieceAge[s] += h;
      if (this.pieceAge[s] >= this.debrisSeconds) this.freePiece(s);
    }
  }

  private freePiece(s: number): void {
    this.pieceActive[s] = 0; this.pieceScale[s] = 0;
    this.pieceBodies[s].setEnabled(false);
    // Disabled bodies' colliders can still be met (Rapier 0.19): they also leave every group.
    this.pieceColliders[s].setCollisionGroups(NO_GROUPS);
  }

  /** Swaps object i for its pieces, flying out from where it was with `vel` (its velocity before the impact). */
  private shatter(i: number, vel: Vec3): void {
    const t = this.types[i], b = this.bodies[i], brk = t.break;
    if (!brk) return;
    // Callers may pass this.v, which the loop below reuses as its output.
    this.base.x = vel.x; this.base.y = vel.y; this.base.z = vel.z;
    const p = b.translation(), r = b.rotation();
    const oq: Quat = { x: r.x, y: r.y, z: r.z, w: r.w };
    b.setEnabled(false);
    this.colliders[i].setCollisionGroups(NO_GROUPS);
    this.state[i] = BROKEN; this.broken++;
    this.emit(EV_BREAK, p.x, p.z, i, this.launched[i] > 0 ? this.chain[i] : 1);
    const pieceMass = t.mass / brk.pieces.length;
    for (const part of brk.pieces) {
      const s = pieceSlot(this.pieceActive, this.pieceAge, this.debrisMax);
      const off = rotateVec(oq, part.at.x, part.at.y, part.at.z, this.w);
      const body = this.pieceBodies[s], col = this.pieceColliders[s];
      col.setShape(shapeFor(part.shape, part.size));
      col.setMass(pieceMass);
      col.setCollisionGroups(PIECE_GROUPS);
      mulQuat(oq, quatFromEulerDeg(part.rotDeg.x, part.rotDeg.y, part.rotDeg.z, this.q2), this.q);
      body.setEnabled(true);
      body.setTranslation({ x: p.x + off.x, y: p.y + off.y, z: p.z + off.z }, true);
      body.setRotation(this.q, true);
      burstVelocity(off, this.base, this.cfg, this.v);
      body.setLinvel(this.v, true);
      const d = Math.hypot(off.x, off.z) || 1, spin = this.cfg.burst.spin;
      body.setAngvel({ x: -off.z / d * spin, y: spin * 0.5, z: off.x / d * spin }, true);
      this.pieceActive[s] = 1; this.pieceAge[s] = 0; this.pieceScale[s] = 1;
      this.piecePart[s] = part; this.pieceVersion[s]++;
    }
    if (this.held === i) this.held = -1;
  }

  /** Copies body poses into the arrays the view reads. Sleeping bodies are skipped (they have not moved). */
  private readBack(): void {
    for (let i = 0; i < this.count; i++) {
      const b = this.bodies[i];
      if (this.state[i] === BROKEN || (b.isSleeping() && this.state[i] !== HELD)) continue;
      const p = b.translation(), r = b.rotation(), k = i * 3, j = i * 4;
      this.pos[k] = p.x; this.pos[k + 1] = p.y; this.pos[k + 2] = p.z;
      this.rot[j] = r.x; this.rot[j + 1] = r.y; this.rot[j + 2] = r.z; this.rot[j + 3] = r.w;
    }
    for (let s = 0; s < this.pieceActive.length; s++) {
      if (this.pieceActive[s] === 0) continue;
      const b = this.pieceBodies[s];
      this.pieceScale[s] = pieceScale(this.pieceAge[s], this.debrisSeconds, this.cfg.pieceShrinkSeconds);
      if (b.isSleeping()) continue;
      const p = b.translation(), r = b.rotation(), k = s * 3, j = s * 4;
      this.piecePos[k] = p.x; this.piecePos[k + 1] = p.y; this.piecePos[k + 2] = p.z;
      this.pieceRot[j] = r.x; this.pieceRot[j + 1] = r.y; this.pieceRot[j + 2] = r.z; this.pieceRot[j + 3] = r.w;
    }
  }

  /** Mass of object i (kg). */
  mass(i: number): number { return this.types[i].mass; }

  /** Number of pieces showing. */
  activePieces(): number { let n = 0; for (let s = 0; s < this.pieceActive.length; s++) n += this.pieceActive[s]; return n; }

  /** Frees the engine memory. */
  dispose(): void { this.world.free(); }
}
