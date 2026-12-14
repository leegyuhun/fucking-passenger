// Liquids (pure, PRD 3.2 `liquid`, FR-04 area effects): a spilled or broken liquid container leaves a puddle on the
// floor that spreads to its size, stays slippery and dries up. Puddles come from a fixed pool (NFR-02): when it is
// full, the oldest makes room. Walkers who step on a puddle slip; the player slides. Numbers: data/liquids.json.

export interface LiquidConfig {
  /** Pool size; full radius of a puddle of amount 1 (m); how long it takes to spread, how long it lasts, and the
   *  last seconds in which it shrinks away. */
  pool: number; radius: number; spreadSeconds: number; lifeSeconds: number; drySeconds: number;
  /** "Spill" pours the liquid this far in front of the player (m). */
  spillReach: number;
  /** A walker at least minSpeed fast slips: off at speed × boost (at least minSpeed × boost) plus `up`, tumbling back at
   *  `spin` rad/s; after getting up a passenger cannot slip for graceSeconds. */
  slip: { minSpeed: number; boost: number; up: number; spin: number; graceSeconds: number };
  /** The player on a puddle: how fast their velocity turns toward the stick (1/s; low = sliding). */
  playerGrip: number;
}

export class Puddles {
  readonly x: Float32Array; readonly z: Float32Array; readonly age: Float32Array; readonly size: Float32Array;
  readonly active: Uint8Array;
  /** Which liquid each puddle is (an index the game chooses, e.g. a colour). */
  readonly kind: Uint16Array;
  /** Bumped when a slot is given a new puddle (the view recolours it). */
  readonly version: Uint32Array;
  /** Chain depth of a slip in this puddle (a spill by the player: 2 — spilling was step 1). */
  readonly depth: Uint8Array;
  /** Total puddles made (checks, score later). */
  made = 0;
  constructor(private readonly cfg: LiquidConfig) {
    const n = cfg.pool;
    this.x = new Float32Array(n); this.z = new Float32Array(n); this.age = new Float32Array(n); this.size = new Float32Array(n);
    this.active = new Uint8Array(n); this.kind = new Uint16Array(n); this.version = new Uint32Array(n); this.depth = new Uint8Array(n);
  }
  /** A new puddle at (x, z), `amount` = 1 for a full coffee pot. Returns its slot. */
  add(x: number, z: number, amount: number, kind = 0, depth = 2): number {
    let slot = -1, oldest = 0;
    for (let i = 0; i < this.active.length; i++) {
      if (!this.active[i]) { slot = i; break; }
      if (this.age[i] > this.age[oldest]) oldest = i;
    }
    if (slot < 0) slot = oldest;
    this.x[slot] = x; this.z[slot] = z; this.age[slot] = 0; this.size[slot] = amount; this.active[slot] = 1; this.kind[slot] = kind; this.depth[slot] = depth;
    this.version[slot]++; this.made++;
    return slot;
  }
  step(dt: number): void {
    for (let i = 0; i < this.active.length; i++) {
      if (!this.active[i]) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.cfg.lifeSeconds) this.active[i] = 0;
    }
  }
  /** Current radius of slot i (0 when dry). */
  radius(i: number): number {
    if (!this.active[i]) return 0;
    const c = this.cfg, a = this.age[i], full = c.radius * Math.sqrt(this.size[i]);
    const grow = Math.min(1, a / c.spreadSeconds), left = c.lifeSeconds - a;
    return full * grow * (left < c.drySeconds ? left / c.drySeconds : 1);
  }
  /** True when (x, z) is on a puddle. */
  slipperyAt(x: number, z: number): boolean { return this.at(x, z) >= 0; }
  /** Slot of a puddle under (x, z) (the deepest chain when several), or -1. */
  at(x: number, z: number): number {
    let best = -1;
    for (let i = 0; i < this.active.length; i++) {
      if (!this.active[i]) continue;
      const r = this.radius(i), dx = x - this.x[i], dz = z - this.z[i];
      if (dx * dx + dz * dz < r * r && (best < 0 || this.depth[i] > this.depth[best])) best = i;
    }
    return best;
  }
}

type V3 = { x: number; y: number; z: number };

/** Velocity a walker facing `yaw` at `speed` slips off with: feet forward along the way, a hop up. */
export function slipVelocity(yaw: number, speed: number, cfg: LiquidConfig, out: V3): V3 {
  const s = Math.max(speed, cfg.slip.minSpeed) * cfg.slip.boost;
  out.x = -Math.sin(yaw) * s; out.y = cfg.slip.up; out.z = -Math.cos(yaw) * s;
  return out;
}
/** Tumble of a slip: about the walker's right axis, head going back (feet up). */
export function slipSpin(yaw: number, cfg: LiquidConfig, out: V3): V3 {
  out.x = Math.cos(yaw) * cfg.slip.spin; out.y = 0; out.z = -Math.sin(yaw) * cfg.slip.spin;
  return out;
}
/** True when a walker at (x, z) moving at `speed` slips (grace: seconds left in which they cannot). */
export const slips = (p: Puddles, x: number, z: number, speed: number, grace: number, cfg: LiquidConfig): boolean =>
  grace <= 0 && speed >= cfg.slip.minSpeed && p.slipperyAt(x, z);
