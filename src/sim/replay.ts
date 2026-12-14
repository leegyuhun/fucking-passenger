// Replay ring buffer (pure, FR-10): the last few seconds of what is on screen — object, piece, passenger and player
// transforms plus small state bytes and references — sampled at a fixed rate. Playback reads any moment inside the
// buffer, interpolating positions linearly and rotations by normalised lerp. Allocates only when built.

/** A recorded array: 'vec' and 'quat' tracks interpolate (quat: groups of 4 normalised); 'byte' and 'ref' tracks take
 *  the earlier sample. */
export type Track =
  | { kind: 'vec'; src: Float32Array }
  | { kind: 'quat'; src: Float32Array }
  | { kind: 'byte'; src: Uint8Array }
  | { kind: 'ref'; src: unknown[] };

/** Timing slack for the sample rate (floating point sums of frame times). */
const SAMPLE_EPS = 1e-6;

export class ReplayBuffer {
  readonly capacity: number;
  private readonly times: Float64Array;
  private readonly data: (Float32Array | Uint8Array | unknown[])[];
  private head = 0; private count = 0; private last = -Infinity;
  constructor(seconds: number, private readonly hz: number, private readonly tracks: readonly Track[]) {
    this.capacity = Math.ceil(seconds * hz) + 1;
    this.times = new Float64Array(this.capacity);
    this.data = tracks.map((t) => (t.kind === 'byte' ? new Uint8Array(t.src.length * this.capacity) : t.kind === 'ref' ? new Array<unknown>(t.src.length * this.capacity).fill(null) : new Float32Array(t.src.length * this.capacity)));
  }
  /** Takes a sample at game time `time` when one is due (sampleHz). */
  record(time: number): void {
    if (time - this.last < 1 / this.hz - SAMPLE_EPS) return;
    this.last = time;
    const slot = (this.head + this.count) % this.capacity;
    if (this.count < this.capacity) this.count++; else this.head = (this.head + 1) % this.capacity;
    this.times[slot] = time;
    for (let k = 0; k < this.tracks.length; k++) {
      const src = this.tracks[k].src, n = src.length, dst = this.data[k], o = slot * n;
      for (let i = 0; i < n; i++) (dst as unknown[])[o + i] = src[i];
    }
  }
  /** Oldest and newest recorded times (NaN when empty). */
  get oldest(): number { return this.count ? this.times[this.head] : NaN; }
  get newest(): number { return this.count ? this.times[(this.head + this.count - 1) % this.capacity] : NaN; }
  get size(): number { return this.count; }
  clear(): void { this.count = 0; this.head = 0; this.last = -Infinity; }
  /** Becomes a copy of `other` (same tracks): keeps a highlight while the live buffer runs on (S6). */
  copyFrom(other: ReplayBuffer): void {
    this.times.set(other.times); this.head = other.head; this.count = other.count; this.last = other.last;
    for (let k = 0; k < this.data.length; k++) {
      const d = this.data[k], o = other.data[k];
      if (Array.isArray(d)) for (let i = 0; i < d.length; i++) d[i] = (o as unknown[])[i];
      else (d as Float32Array).set(o as Float32Array);
    }
  }

  /** Writes the moment `time` (clamped into the buffer) into `out` (one array per track, same lengths as recorded). */
  read(time: number, out: readonly (Float32Array | Uint8Array | unknown[])[]): boolean {
    if (!this.count) return false;
    const t = Math.min(this.newest, Math.max(this.oldest, time));
    // The last sample at or before t, and the one after it.
    let a = 0;
    for (let k = 1; k < this.count; k++) { if (this.times[(this.head + k) % this.capacity] <= t) a = k; else break; }
    const sa = (this.head + a) % this.capacity, sb = (this.head + Math.min(a + 1, this.count - 1)) % this.capacity;
    const ta = this.times[sa], tb = this.times[sb], f = tb > ta ? (t - ta) / (tb - ta) : 0;
    for (let k = 0; k < this.tracks.length; k++) {
      const tr = this.tracks[k], n = tr.src.length, d = this.data[k], o = out[k];
      if (tr.kind === 'byte' || tr.kind === 'ref') { for (let i = 0; i < n; i++) (o as unknown[])[i] = (d as unknown[])[sa * n + i]; continue; }
      const fa = d as Float32Array, fo = o as Float32Array;
      if (tr.kind === 'vec') { for (let i = 0; i < n; i++) fo[i] = fa[sa * n + i] + (fa[sb * n + i] - fa[sa * n + i]) * f; continue; }
      for (let i = 0; i + 3 < n; i += 4) {
        const ia = sa * n + i, ib = sb * n + i;
        const s = fa[ia] * fa[ib] + fa[ia + 1] * fa[ib + 1] + fa[ia + 2] * fa[ib + 2] + fa[ia + 3] * fa[ib + 3] < 0 ? -1 : 1;
        let x = fa[ia] + (s * fa[ib] - fa[ia]) * f, y = fa[ia + 1] + (s * fa[ib + 1] - fa[ia + 1]) * f;
        let z = fa[ia + 2] + (s * fa[ib + 2] - fa[ia + 2]) * f, w = fa[ia + 3] + (s * fa[ib + 3] - fa[ia + 3]) * f;
        const l = Math.hypot(x, y, z, w) || 1; x /= l; y /= l; z /= l; w /= l;
        fo[i] = x; fo[i + 1] = y; fo[i + 2] = z; fo[i + 3] = w;
      }
    }
    return true;
  }
}
