// Physics world (Rapier, ADR-002). The static cabin, one rigid body per placed object, a kinematic capsule that follows
// the player (it shoves loose things aside; the player's own walking stays the pure sim movement), and a fixed pool of
// debris pieces. Fixed-rate steps with an accumulator. No browser globals: unit tests run it in Node.
// Breaking (FR-06): a breakable whose velocity changes by its break speed in one step, apart from gravity, is swapped
// for its pre-split pieces. The decisions themselves are pure functions in src/sim/ (interact, debris).
import RAPIER from '@dimforge/rapier3d-compat';
import type { Cabin } from '../sim/cabin';
import { burstVelocity, pieceScale, pieceSlot, type PhysicsConfig } from '../sim/debris';
import { mulQuat, quatFromEulerDeg, quatFromYaw, rotateVec, type Quat, type Vec3 } from '../sim/geom';
import { breaks, impactDeltaV } from '../sim/interact';
import type { ObjectType, Part, PlacedObject } from '../sim/objects';

let ready: Promise<void> | null = null;
/** Loads the physics engine (WebAssembly). Call once before creating a world. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

// Collision groups: membership in the high 16 bits, the groups it collides with in the low 16 bits.
const STATIC = 1, OBJECT = 2, PLAYER = 4, PIECE = 8;
const groups = (member: number, filter: number) => (member << 16) | filter;
const OBJECT_GROUPS = groups(OBJECT, STATIC | OBJECT | PLAYER | PIECE);
const OBJECT_NO_PLAYER = groups(OBJECT, STATIC | OBJECT | PIECE);
// A held object touches nothing: it is carried kinematically and may jump to the hold point (grab, view switch, fast
// turn), which would otherwise hit its neighbours at a huge speed and break them.
const OBJECT_HELD = groups(OBJECT, 0);

/** Object states. */
export const RESTING = 0, HELD = 1, BROKEN = 2;

export interface PlayerShape { radius: number; height: number }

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

  constructor(cabin: Cabin, objects: readonly PlacedObject[], player: PlayerShape, private readonly cfg: PhysicsConfig, debris: { seconds: number; max: number }) {
    this.world = new RAPIER.World({ x: 0, y: -cfg.gravity, z: 0 });
    this.step = 1 / cfg.stepHz;
    this.world.timestep = this.step;
    for (const p of cabin.parts) {
      if (p.kind === 'window') continue;
      const b = p.box;
      this.world.createCollider(RAPIER.ColliderDesc.cuboid((b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, (b.z1 - b.z0) / 2)
        .setTranslation((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)
        .setFriction(cfg.friction).setCollisionGroups(groups(STATIC, OBJECT | PIECE)));
    }
    this.count = objects.length;
    this.types = objects.map((o) => o.type);
    this.pos = new Float32Array(this.count * 3); this.rot = new Float32Array(this.count * 4); this.state = new Uint8Array(this.count);
    this.prevVel = new Float32Array(this.count * 3); this.grace = new Float32Array(this.count).fill(cfg.breakGraceSeconds);
    this.ignorePlayer = new Float32Array(this.count);
    for (const o of objects) {
      quatFromYaw(o.yaw, this.q);
      const desc = o.type.loose ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.fixed();
      const body = this.world.createRigidBody(desc.setTranslation(o.x, o.y, o.z).setRotation(this.q)
        .setLinearDamping(cfg.linearDamping).setAngularDamping(cfg.angularDamping).setCcdEnabled(true));
      const col = this.world.createCollider(colliderFor(o.type.collider.shape, o.type.collider.size).setMass(o.type.mass)
        .setFriction(cfg.friction).setRestitution(cfg.restitution).setCollisionGroups(OBJECT_GROUPS), body);
      this.bodies.push(body); this.colliders.push(col);
      this.pos.set([o.x, o.y, o.z], o.id * 3); this.rot.set([this.q.x, this.q.y, this.q.z, this.q.w], o.id * 4);
    }
    this.playerHalf = player.height / 2;
    this.player = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, this.playerHalf, 0));
    this.world.createCollider(RAPIER.ColliderDesc.capsule(Math.max(0.01, this.playerHalf - player.radius), player.radius)
      .setCollisionGroups(groups(PLAYER, OBJECT | PIECE)), this.player);

    const n = cfg.piecePool;
    this.piecePos = new Float32Array(n * 3); this.pieceRot = new Float32Array(n * 4); this.pieceScale = new Float32Array(n);
    this.piecePart = new Array<Part | null>(n).fill(null); this.pieceVersion = new Uint32Array(n);
    this.pieceActive = new Uint8Array(n); this.pieceAge = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setEnabled(false)
        .setLinearDamping(cfg.linearDamping).setAngularDamping(cfg.angularDamping));
      this.pieceColliders.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(0.05, 0.05, 0.05).setFriction(cfg.friction)
        .setRestitution(cfg.restitution).setCollisionGroups(groups(PIECE, STATIC | OBJECT | PLAYER | PIECE)), body));
      this.pieceBodies.push(body);
    }
    this.debrisSeconds = debris.seconds; this.debrisMax = debris.max;
  }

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
  throwHeld(v: Vec3, spin: number, ignorePlayerSeconds: number): number {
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
    this.ignorePlayer[i] = ignorePlayerSeconds;
    this.colliders[i].setCollisionGroups(OBJECT_NO_PLAYER);
    this.state[i] = RESTING; this.held = -1; this.thrown++;
    return i;
  }

  /** Punch: breaks object i when `deltaV` (the change of velocity the punch gives it) reaches its break speed,
   *  otherwise pushes it with `impulse` scaled by `scale`. Returns true when it broke. */
  hit(i: number, impulse: Vec3, deltaV: number, scale: number): boolean {
    if (this.state[i] !== RESTING) return false;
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
      this.world.step();
      this.afterStep();
    }
    this.readBack();
  }

  private afterStep(): void {
    const h = this.step, g = this.cfg.gravity;
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== RESTING || !this.types[i].loose) continue;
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
    this.state[i] = BROKEN; this.broken++;
    const pieceMass = t.mass / brk.pieces.length;
    for (const part of brk.pieces) {
      const s = pieceSlot(this.pieceActive, this.pieceAge, this.debrisMax);
      const off = rotateVec(oq, part.at.x, part.at.y, part.at.z, this.w);
      const body = this.pieceBodies[s], col = this.pieceColliders[s];
      col.setShape(shapeFor(part.shape, part.size));
      col.setMass(pieceMass);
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
