// The plane's environment systems (S5, PRD 7.4, FR-05), pure: autopilot and attitude (tilt), turbulence, and the
// cabin pressure (breaches that suck things toward a broken window). Numbers from data/flight.json; randomness from a
// seeded Rng passed in. The game turns the state into gravity, kicks, pulls, camera roll and shake.
import type { Rng } from './rng';

export interface FlightConfig {
  /** A pilot back at the controls takes pilotReactSeconds to grab them, then flies level; the autopilot comes back on
   *  after reengageSeconds level. */
  autopilot: { pilotReactSeconds: number; reengageSeconds: number };
  /** Nobody flying: the plane drifts into a bank between rollDegMin and rollDegMax (side at random) and pitches by
   *  pitchDeg, turning at degPerSecond. */
  drift: { rollDegMin: number; rollDegMax: number; pitchDeg: number; degPerSecond: number };
  /** How fast a pilot levels the plane (deg/s). */
  recoverDegPerSecond: number;
  /** Yanking the yoke: a hard bank for `seconds`, with turbulence. */
  yank: { rollDeg: number; seconds: number; turbulence: number; turbulenceSeconds: number };
  /** Sideways pull of a tilt is gravity × sin(tilt) × slideBoost (cartoon: things slide at moderate angles). */
  slideBoost: number;
  /** Tilt (deg) above which loose things count as launched (they knock people over), standing passengers fall, and the
   *  player slides; the share of the slide the player feels; the share of the roll the camera shows. */
  launchDeg: number; stumbleDeg: number; playerSlideDeg: number; playerShare: number; cameraRollShare: number;
  /** Random turbulence: first after firstSeconds, then every meanGapSeconds on average; `seconds` long at `strength`
   *  (0..1). While it lasts, kickHz times a second loose things get a kick of up to kickSpeed × strength; standing
   *  passengers fall when the strength reaches stumbleAt; the camera shakes by shakeDeg × strength at shakeHz. */
  turbulence: { meanGapSeconds: number; firstSeconds: number; seconds: number; strength: number; kickHz: number; kickSpeed: number; stumbleAt: number; shakeDeg: number; shakeHz: number };
  /** A broken window: up to `slots` at once; pulls within radius (m) at up to `pull` m/s² (falling off with
   *  distance); a loose thing closer than exitRadius leaves through it; lasts `seconds`; the player feels playerShare. */
  breach: { slots: number; radius: number; pull: number; exitRadius: number; seconds: number; playerShare: number };
  /** How fast the clouds outside go by (texture widths per second). */
  cloudSpeed: number;
}

const DEG = Math.PI / 180;

/** Autopilot, attitude and turbulence. Angles in degrees: roll > 0 is the right wing down (things slide to +x), pitch
 *  > 0 the nose up (things slide to the tail, +z). */
export class Flight {
  autopilot = true;
  roll = 0; pitch = 0;
  /** Chain depth of whatever made the plane tilt (what its tilt then sets off is one deeper). */
  chain = 1;
  /** Turbulence strength now (0 = calm) and the seconds it has left. */
  turbulence = 0;
  private turbLeft = 0;
  private nextTurb: number;
  private driftRoll = 0;
  private yankLeft = 0; private yankRoll = 0;
  private reactT = 0; private levelT = 0;
  private kickAcc = 0;
  /** Seconds of the camera shake clock. */
  private shakeT = 0;
  constructor(private readonly cfg: FlightConfig) { this.nextTurb = cfg.turbulence.firstSeconds; }

  /** The autopilot lets go (a pilot knocked out on the yoke, the switch). False when it was off already; then a pilot
   *  who was taking over starts again from the beginning, and the tilt from now on counts from this cause. */
  disengage(chain: number, rng: Rng): boolean {
    if (!this.autopilot) { this.reactT = 0; this.levelT = 0; this.chain = chain; return false; }
    const d = this.cfg.drift;
    this.autopilot = false; this.chain = chain; this.reactT = 0; this.levelT = 0;
    this.driftRoll = (rng.next() < 0.5 ? -1 : 1) * (d.rollDegMin + rng.next() * (d.rollDegMax - d.rollDegMin));
    return true;
  }
  /** The yoke is yanked to one side (-1 left, 1 right): a hard bank with turbulence; the autopilot lets go. */
  yank(side: number, chain: number, rng: Rng): void {
    const y = this.cfg.yank;
    this.disengage(chain, rng);
    this.chain = chain; this.yankLeft = y.seconds; this.yankRoll = Math.sign(side || 1) * y.rollDeg;
    this.startTurbulence(y.turbulence, y.turbulenceSeconds);
  }
  startTurbulence(strength: number, seconds: number): void {
    this.turbulence = Math.max(this.turbulence, strength); this.turbLeft = Math.max(this.turbLeft, seconds);
  }
  /** How far the floor tilts from level (deg). */
  tilt(): number { return Math.hypot(this.roll, this.pitch); }

  /** One frame. pilots: how many pilots are at the controls. Returns the number of turbulence kicks due this frame. */
  step(dt: number, pilots: number, rng: Rng): number {
    const c = this.cfg;
    let targetRoll = 0, targetPitch = 0, rate = c.recoverDegPerSecond;
    if (this.yankLeft > 0) {
      this.yankLeft -= dt; targetRoll = this.yankRoll; rate = c.drift.degPerSecond * 2;
    } else if (!this.autopilot) {
      if (pilots > 0) this.reactT += dt; else this.reactT = 0;
      if (this.reactT >= c.autopilot.pilotReactSeconds) {
        if (Math.abs(this.roll) < 1 && Math.abs(this.pitch) < 1) this.levelT += dt;
        if (this.levelT >= c.autopilot.reengageSeconds) this.autopilot = true;
      } else { targetRoll = this.driftRoll; targetPitch = c.drift.pitchDeg; rate = c.drift.degPerSecond; }
    }
    this.roll = approach(this.roll, targetRoll, rate * dt);
    this.pitch = approach(this.pitch, targetPitch, rate * dt);
    // Turbulence: random onsets, each with a fixed strength and length.
    if (this.turbLeft > 0) {
      this.turbLeft -= dt;
      if (this.turbLeft <= 0) this.turbulence = 0;
    } else {
      this.nextTurb -= dt;
      if (this.nextTurb <= 0) {
        this.startTurbulence(c.turbulence.strength, c.turbulence.seconds);
        this.nextTurb = -Math.log(1 - rng.next() * 0.999) * c.turbulence.meanGapSeconds;
      }
    }
    this.shakeT += dt;
    if (this.turbulence <= 0) { this.kickAcc = 0; return 0; }
    this.kickAcc += dt * c.turbulence.kickHz;
    const n = Math.floor(this.kickAcc); this.kickAcc -= n;
    return n;
  }

  /** Gravity in the cabin's frame for gravity strength g (m/s²), with the sideways part boosted (slideBoost). */
  gravity(g: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const r = this.roll * DEG, p = this.pitch * DEG, b = this.cfg.slideBoost;
    out.x = g * Math.sin(r) * b; out.z = g * Math.sin(p) * b; out.y = -g * Math.cos(r) * Math.cos(p);
    return out;
  }
  /** Camera roll (rad) and turbulence shake (rad, pitch and yaw) for this moment. */
  cameraRoll(): number { return this.roll * DEG * this.cfg.cameraRollShare; }
  shake(axis: number): number {
    if (this.turbulence <= 0) return 0;
    const t = this.cfg.turbulence, w = 2 * Math.PI * t.shakeHz * this.shakeT;
    return t.shakeDeg * DEG * this.turbulence * (axis === 0 ? Math.sin(w) * Math.cos(w * 0.37) : Math.sin(w * 0.73 + 1.3));
  }
}

const approach = (v: number, target: number, step: number) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** Open breaches in the hull (pool of `slots`). */
export class Breaches {
  readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array;
  /** Seconds left (0 = free slot); chain depth of what opened it. */
  readonly left: Float32Array; readonly depth: Uint8Array;
  /** Breaches opened so far (oxygen masks drop with the first). */
  opened = 0;
  constructor(private readonly cfg: FlightConfig['breach']) {
    const n = cfg.slots;
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n); this.left = new Float32Array(n); this.depth = new Uint8Array(n);
  }
  /** Opens a breach at a point; returns the slot (the oldest is reused when all are open). */
  open(x: number, y: number, z: number, depth: number): number {
    let s = 0;
    for (let i = 0; i < this.left.length; i++) { if (this.left[i] <= 0) { s = i; break; } if (this.left[i] < this.left[s]) s = i; }
    this.x[s] = x; this.y[s] = y; this.z[s] = z; this.left[s] = this.cfg.seconds; this.depth[s] = depth; this.opened++;
    return s;
  }
  /** Every slot holds an open breach (no more can open until one closes). */
  full(): boolean { return this.active() >= this.left.length; }
  step(dt: number): void { for (let i = 0; i < this.left.length; i++) if (this.left[i] > 0) this.left[i] = Math.max(0, this.left[i] - dt); }
  active(): number { let n = 0; for (let i = 0; i < this.left.length; i++) if (this.left[i] > 0) n++; return n; }
  /** The pull (m/s²) at a point from every open breach, into `out`; returns the slot of the nearest breach within
   *  exitRadius (the thing leaves through it), else -1. */
  pull(px: number, py: number, pz: number, out: { x: number; y: number; z: number }): number {
    out.x = 0; out.y = 0; out.z = 0;
    let exit = -1;
    const r = this.cfg.radius;
    for (let i = 0; i < this.left.length; i++) {
      if (this.left[i] <= 0) continue;
      const dx = this.x[i] - px, dy = this.y[i] - py, dz = this.z[i] - pz, d = Math.hypot(dx, dy, dz);
      if (d >= r) continue;
      if (d < this.cfg.exitRadius) exit = i;
      const a = this.cfg.pull * (1 - d / r) / Math.max(d, 1e-3);
      out.x += dx * a; out.y += dy * a; out.z += dz * a;
    }
    return exit;
  }
}
