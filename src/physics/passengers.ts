// Passenger bodies (Rapier, S2). Each passenger has an upright body — a kinematic torso + head that follows the pose
// the game draws (seated, walking, flailing) — and a ragdoll of six dynamic parts joined by ball joints, disabled
// while upright. Knock-out turns the upright body off and starts the ragdoll from the drawn part transforms with a
// velocity; recovery turns it back. A grabbed passenger is a ragdoll whose torso is carried (limbs dangle); a throw
// lets go of it. Quality caps how many ragdolls simulate at once: past the cap the oldest one lying still freezes.
// The state machine (when to get up) is pure, in src/sim/npc.ts; this class only owns bodies.
import RAPIER from '@dimforge/rapier3d-compat';
import { joints, partMass, partSize, PART_COUNT, PART_SHAPE, HEAD, TORSO, type CharacterConfig } from '../sim/character';
import { quatFromYaw, type Quat, type Vec3 } from '../sim/geom';
import { impactDeltaV } from '../sim/interact';
import { EV_LAND, NO_GROUPS, OWNER_PART, OWNER_UPRIGHT, owner, RAGDOLL_GROUPS, RAGDOLL_HELD, RAGDOLL_NO_PLAYER, UPRIGHT_GROUPS } from './groups';

export interface PassengerSetup {
  shape: CharacterConfig; count: number; ragdollMax: number;
  ragdoll: { linearDamping: number; angularDamping: number; friction: number; restitution: number };
  /** Torso speed below which a ragdoll counts as lying still (for the freeze choice). */
  restSpeed: number;
  /** A ragdoll torso whose velocity changes this much in one step (apart from gravity) has landed hard: noise. */
  landSpeed: number;
}

const scratch = { x: 0, y: 0, z: 0 };

export class Passengers {
  readonly count: number;
  /** Per passenger × part: centre xyz and rotation xyzw as last drawn or simulated. */
  readonly partPos: Float32Array; readonly partRot: Float32Array;
  /** 1 while the passenger is a ragdoll (knocked out, held or flying). */
  readonly out: Uint8Array;
  /** Torso speed of each ragdoll (0 when frozen or upright). */
  readonly torsoSpeed: Float32Array;
  /** Velocity of every ragdoll part before the last step (impact checks). */
  readonly prevVel: Float32Array;
  /** Seconds left in which this ragdoll counts as launched (it can knock others out). */
  readonly launched: Float32Array;
  /** Chain depth a launched ragdoll passes on: what it knocks over happens at this depth (scoring, PRD 5). */
  readonly chain: Uint8Array;
  /** Ragdoll part collider handle → passenger index (parts of one passenger never touch each other). */
  private readonly partOf = new Map<number, number>();
  /** Contact filter for the world step: no contacts between parts of the same passenger (the joints hold them). */
  readonly hooks: RAPIER.PhysicsHooks = {
    filterContactPair: (c1, c2) => {
      const a = this.partOf.get(c1);
      return a !== undefined && a === this.partOf.get(c2) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE;
    },
    filterIntersectionPair: () => true,
  };
  held = -1; thrown = 0;

  private readonly bodies: RAPIER.RigidBody[] = [];
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly upright: RAPIER.RigidBody[] = [];
  private readonly uprightColliders: RAPIER.Collider[] = [];
  private readonly frozen: Uint8Array;
  private readonly order: Float64Array;
  private readonly ignorePlayer: Float32Array;
  private orderNext = 1;
  private ragdollMax: number;
  private readonly hold = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly q: Quat = { x: 0, y: 0, z: 0, w: 1 };

  constructor(world: RAPIER.World, private readonly s: PassengerSetup, register: (handle: number, code: number) => void,
    private readonly emit: (kind: number, x: number, z: number) => void, private readonly gravity: number) {
    const n = this.count = s.count, c = s.shape;
    this.partPos = new Float32Array(n * PART_COUNT * 3); this.partRot = new Float32Array(n * PART_COUNT * 4);
    for (let k = 3; k < this.partRot.length; k += 4) this.partRot[k] = 1;
    this.out = new Uint8Array(n); this.torsoSpeed = new Float32Array(n); this.prevVel = new Float32Array(n * PART_COUNT * 3);
    this.frozen = new Uint8Array(n); this.order = new Float64Array(n); this.ignorePlayer = new Float32Array(n); this.launched = new Float32Array(n); this.chain = new Uint8Array(n).fill(1);
    this.ragdollMax = s.ragdollMax;
    const size = { x: 0, y: 0, z: 0 }, js = joints(c), h = c.torso.height / 2;
    for (let i = 0; i < n; i++) {
      const up = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
      const torso = world.createCollider(RAPIER.ColliderDesc.cuboid(c.torso.width / 2, h, c.torso.depth / 2).setCollisionGroups(UPRIGHT_GROUPS)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), up);
      const head = world.createCollider(RAPIER.ColliderDesc.ball(c.headRadius).setTranslation(0, h + c.neckGap + c.headRadius, 0)
        .setCollisionGroups(UPRIGHT_GROUPS).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), up);
      register(torso.handle, owner(OWNER_UPRIGHT, i)); register(head.handle, owner(OWNER_UPRIGHT, i));
      this.uprightColliders.push(torso, head);
      this.upright.push(up);
      for (let p = 0; p < PART_COUNT; p++) {
        partSize(c, p, size);
        const desc = PART_SHAPE[p] === 'box' ? RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
          : PART_SHAPE[p] === 'sphere' ? RAPIER.ColliderDesc.ball(size.x / 2)
          : RAPIER.ColliderDesc.capsule(Math.max(0.01, size.y / 2 - size.x / 2), size.x / 2);
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setEnabled(false).setCcdEnabled(true)
          .setLinearDamping(s.ragdoll.linearDamping).setAngularDamping(s.ragdoll.angularDamping));
        const col = world.createCollider(desc.setMass(partMass(c, p)).setFriction(s.ragdoll.friction).setRestitution(s.ragdoll.restitution).setCollisionGroups(NO_GROUPS)
          .setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS), body);
        this.partOf.set(col.handle, i);
        register(col.handle, owner(OWNER_PART, i * PART_COUNT + p));
        this.bodies.push(body); this.colliders.push(col);
      }
      for (const j of js) {
        const joint = world.createImpulseJoint(RAPIER.JointData.spherical(j.a, j.b), this.bodies[i * PART_COUNT + j.parent], this.bodies[i * PART_COUNT + j.child], false);
        joint.setContactsEnabled(false);
      }
    }
  }

  setRagdollMax(max: number): void { this.ragdollMax = max; this.enforceCap(-1); }

  /** Upright passenger i is drawn with these part transforms (slot i of the arrays given): the upright body follows
   *  the torso, and a knock-out starts from them. */
  setPose(i: number, pos: Float32Array, rot: Float32Array): void {
    if (this.out[i]) return;
    const b = i * PART_COUNT;
    for (let n = b * 3; n < (b + PART_COUNT) * 3; n++) this.partPos[n] = pos[n];
    for (let n = b * 4; n < (b + PART_COUNT) * 4; n++) this.partRot[n] = rot[n];
    const k = b * 3, j = b * 4;
    scratch.x = pos[k]; scratch.y = pos[k + 1]; scratch.z = pos[k + 2];
    this.upright[i].setNextKinematicTranslation(scratch);
    this.q.x = rot[j]; this.q.y = rot[j + 1]; this.q.z = rot[j + 2]; this.q.w = rot[j + 3];
    this.upright[i].setNextKinematicRotation(this.q);
  }

  /** Puts passenger i straight onto pose transforms (no sweep from the previous pose): spawn, standing up. */
  placeUpright(i: number, pos: Float32Array, rot: Float32Array): void {
    this.setPose(i, pos, rot);
    const k = i * PART_COUNT * 3, j = i * PART_COUNT * 4;
    this.upright[i].setTranslation({ x: pos[k], y: pos[k + 1], z: pos[k + 2] }, true);
    this.upright[i].setRotation({ x: rot[j], y: rot[j + 1], z: rot[j + 2], w: rot[j + 3] }, true);
  }

  /** Knock-out: the ragdoll takes over from the last pose with velocity v (all parts). Already out: v is added. The
   *  body counts as launched for `launch` seconds. */
  knockOut(i: number, v: Vec3, launch = 0, chain = 1): void {
    // A fresh knock-out sets the chain (what they set off happens at this depth); a push on someone down keeps it
    // unless it launches them again.
    if (launch > 0 || !this.out[i]) this.chain[i] = chain;
    this.launched[i] = Math.max(this.launched[i], launch);
    if (this.out[i]) { this.push(i, v); return; }
    this.out[i] = 1; this.order[i] = this.orderNext++; this.frozen[i] = 0;
    this.torsoSpeed[i] = Infinity;   // not lying still until a step measures it (the cap only freezes still ones)
    // A disabled body's colliders still met the ragdoll in tests (Rapier 0.19), so they also leave every group.
    this.upright[i].setEnabled(false);
    this.uprightColliders[i * 2].setCollisionGroups(NO_GROUPS); this.uprightColliders[i * 2 + 1].setCollisionGroups(NO_GROUPS);
    const b = i * PART_COUNT;
    for (let p = 0; p < PART_COUNT; p++) {
      const body = this.bodies[b + p], k = (b + p) * 3, j = (b + p) * 4;
      body.setEnabled(true);
      this.colliders[b + p].setCollisionGroups(RAGDOLL_GROUPS);
      body.setTranslation({ x: this.partPos[k], y: this.partPos[k + 1], z: this.partPos[k + 2] }, true);
      body.setRotation({ x: this.partRot[j], y: this.partRot[j + 1], z: this.partRot[j + 2], w: this.partRot[j + 3] }, true);
      body.setLinvel(v, true); body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.prevVel[k] = v.x; this.prevVel[k + 1] = v.y; this.prevVel[k + 2] = v.z;
    }
    this.enforceCap(i);
  }

  /** Sets the torso's spin of a knocked-out passenger (a slip tumbles them back). */
  spin(i: number, w: Vec3): void {
    if (!this.out[i] || this.frozen[i] || this.held === i) return;
    this.bodies[i * PART_COUNT + TORSO].setAngvel(w, true);
  }

  /** Wakes every ragdoll that is not frozen (gravity turned: the plane tilts). */
  wakeAll(): void {
    for (let i = 0; i < this.count; i++) {
      if (!this.out[i] || this.frozen[i]) continue;
      for (let p = 0; p < PART_COUNT; p++) this.bodies[i * PART_COUNT + p].wakeUp();
    }
  }

  /** Adds velocity to a ragdoll (a punch on someone already down). */
  push(i: number, v: Vec3): void {
    if (!this.out[i] || this.held === i) return;
    if (this.frozen[i]) this.unfreeze(i);
    const b = i * PART_COUNT;
    for (let p = 0; p < PART_COUNT; p++) {
      const body = this.bodies[b + p], lv = body.linvel();
      body.setLinvel({ x: lv.x + v.x, y: lv.y + v.y, z: lv.z + v.z }, true);
    }
  }

  /** Picks passenger i up by the torso (knocks them out first if upright). */
  grab(i: number): boolean {
    if (this.held >= 0) return false;
    // Grabbed by the player: their own doing (step 1), so what the body sets off is step 2.
    if (!this.out[i]) this.knockOut(i, { x: 0, y: 0, z: 0 }, 0, 2);
    if (this.frozen[i]) this.unfreeze(i);
    const b = i * PART_COUNT, torso = this.bodies[b + TORSO], p = torso.translation();
    this.hold.x = p.x; this.hold.y = p.y; this.hold.z = p.z;
    torso.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    for (let k = 0; k < PART_COUNT; k++) this.colliders[b + k].setCollisionGroups(RAGDOLL_HELD);
    this.ignorePlayer[i] = 0;
    this.held = i;
    return true;
  }

  setHold(x: number, y: number, z: number, yaw: number): void { this.hold.x = x; this.hold.y = y; this.hold.z = z; this.hold.yaw = yaw; }

  /** Throws the held passenger with velocity v and a tumble. Returns their index, or -1. */
  throwHeld(v: Vec3, spin: number, ignorePlayerSeconds: number, launch: number, chain = 1): number {
    const i = this.held;
    if (i < 0) return -1;
    const b = i * PART_COUNT, torso = this.bodies[b + TORSO];
    torso.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    torso.setTranslation({ x: this.hold.x, y: this.hold.y, z: this.hold.z }, true);
    const h = Math.hypot(v.x, v.z) || 1;
    for (let p = 0; p < PART_COUNT; p++) {
      const body = this.bodies[b + p], k = (b + p) * 3;
      body.setLinvel(v, true);
      this.colliders[b + p].setCollisionGroups(RAGDOLL_NO_PLAYER);
      this.prevVel[k] = v.x; this.prevVel[k + 1] = v.y; this.prevVel[k + 2] = v.z;
    }
    torso.setAngvel({ x: -v.z / h * spin, y: 0, z: v.x / h * spin }, true);
    this.ignorePlayer[i] = ignorePlayerSeconds; this.launched[i] = launch; this.chain[i] = chain;
    this.held = -1; this.thrown++;
    this.order[i] = this.orderNext++;
    return i;
  }

  /** Ragdoll off, upright body on (the caller then draws the standing pose with setPose / placeUpright). */
  recover(i: number): void {
    if (!this.out[i] || this.held === i) return;
    this.out[i] = 0; this.frozen[i] = 0; this.torsoSpeed[i] = 0; this.launched[i] = 0; this.ignorePlayer[i] = 0;
    const b = i * PART_COUNT;
    for (let p = 0; p < PART_COUNT; p++) {
      if (this.bodies[b + p].bodyType() !== RAPIER.RigidBodyType.Dynamic) this.bodies[b + p].setBodyType(RAPIER.RigidBodyType.Dynamic, false);
      this.bodies[b + p].setEnabled(false); this.colliders[b + p].setCollisionGroups(NO_GROUPS);
    }
    this.upright[i].setEnabled(true);
    this.uprightColliders[i * 2].setCollisionGroups(UPRIGHT_GROUPS); this.uprightColliders[i * 2 + 1].setCollisionGroups(UPRIGHT_GROUPS);
  }

  /** Before a physics step: the held torso follows the hand. */
  beforeStep(): void {
    if (this.held < 0) return;
    const torso = this.bodies[this.held * PART_COUNT + TORSO];
    torso.setNextKinematicTranslation(this.hold);
    torso.setNextKinematicRotation(quatFromYaw(this.hold.yaw, this.q));
  }

  /** After a physics step of h seconds: remember velocities (impact checks), end the thrower's grace. */
  afterStep(h: number): void {
    for (let i = 0; i < this.count; i++) {
      if (!this.out[i] || this.frozen[i]) continue;
      const b = i * PART_COUNT;
      if (this.launched[i] > 0) this.launched[i] -= h;
      if (this.ignorePlayer[i] > 0) {
        this.ignorePlayer[i] -= h;
        if (this.ignorePlayer[i] <= 0 && this.held !== i) for (let p = 0; p < PART_COUNT; p++) this.colliders[b + p].setCollisionGroups(RAGDOLL_GROUPS);
      }
      for (let p = 0; p < PART_COUNT; p++) {
        const v = this.bodies[b + p].linvel(), k = (b + p) * 3;
        if (p === TORSO && this.held !== i && impactDeltaV(this.prevVel[k], this.prevVel[k + 1], this.prevVel[k + 2], v.x, v.y, v.z, this.gravity, h) >= this.s.landSpeed) {
          const t = this.bodies[b + p].translation();
          this.emit(EV_LAND, t.x, t.z);
        }
        this.prevVel[k] = v.x; this.prevVel[k + 1] = v.y; this.prevVel[k + 2] = v.z;
      }
      const k = (b + TORSO) * 3;
      this.torsoSpeed[i] = this.held === i ? Infinity : Math.hypot(this.prevVel[k], this.prevVel[k + 1], this.prevVel[k + 2]);
    }
    this.enforceCap(-1);
  }

  /** Copies simulated ragdoll part poses into partPos / partRot. */
  readBack(): void {
    for (let i = 0; i < this.count; i++) {
      if (!this.out[i] || this.frozen[i]) continue;
      const b = i * PART_COUNT;
      for (let p = 0; p < PART_COUNT; p++) {
        const body = this.bodies[b + p];
        if (body.isSleeping() && this.held !== i) continue;
        const t = body.translation(), r = body.rotation(), k = (b + p) * 3, j = (b + p) * 4;
        this.partPos[k] = t.x; this.partPos[k + 1] = t.y; this.partPos[k + 2] = t.z;
        this.partRot[j] = r.x; this.partRot[j + 1] = r.y; this.partRot[j + 2] = r.z; this.partRot[j + 3] = r.w;
      }
    }
  }

  /** Mass of a whole passenger (kg). */
  mass(): number { return this.s.shape.mass; }

  /** Ragdolls simulating now (not frozen). */
  activeRagdolls(): number { let n = 0; for (let i = 0; i < this.count; i++) if (this.out[i] && !this.frozen[i]) n++; return n; }

  /** Torso centre of passenger i (grab target, marker). */
  torso(i: number, out: Vec3): Vec3 {
    const k = (i * PART_COUNT + TORSO) * 3;
    out.x = this.partPos[k]; out.y = this.partPos[k + 1]; out.z = this.partPos[k + 2];
    return out;
  }
  /** Velocity of passenger i's upright body (it moves when they walk or run). */
  uprightVelocity(i: number, out: Vec3): Vec3 {
    const v = this.upright[i].linvel();
    out.x = v.x; out.y = v.y; out.z = v.z;
    return out;
  }
  /** Head centre of passenger i. */
  head(i: number, out: Vec3): Vec3 {
    const k = (i * PART_COUNT + HEAD) * 3;
    out.x = this.partPos[k]; out.y = this.partPos[k + 1]; out.z = this.partPos[k + 2];
    return out;
  }

  private unfreeze(i: number): void {
    this.frozen[i] = 0; this.order[i] = this.orderNext++;
    const b = i * PART_COUNT;
    for (let p = 0; p < PART_COUNT; p++) this.bodies[b + p].setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.enforceCap(i);
  }

  /** Past the cap, freeze the oldest ragdoll lying still, never `keep` or the held one. Moving ragdolls are never
   *  frozen (the cap is a cost limit and must not change what happens): until enough lie still the count may stay
   *  over the cap, and this runs again after every step. A frozen ragdoll turns into fixed bodies where it lies: it
   *  no longer simulates, but things still land on it. */
  private enforceCap(keep: number): void {
    let active = this.activeRagdolls();
    while (active > this.ragdollMax) {
      let pick = -1;
      for (let i = 0; i < this.count; i++) {
        if (!this.out[i] || this.frozen[i] || i === keep || i === this.held || this.torsoSpeed[i] >= this.s.restSpeed) continue;
        if (pick < 0 || this.order[i] < this.order[pick]) pick = i;
      }
      if (pick < 0) return;
      this.frozen[pick] = 1; this.torsoSpeed[pick] = 0; this.launched[pick] = 0; this.ignorePlayer[pick] = 0;
      const b = pick * PART_COUNT;
      for (let p = 0; p < PART_COUNT; p++) {
        this.bodies[b + p].setBodyType(RAPIER.RigidBodyType.Fixed, false);
        this.colliders[b + p].setCollisionGroups(RAGDOLL_GROUPS);
      }
      active--;
    }
  }
}
