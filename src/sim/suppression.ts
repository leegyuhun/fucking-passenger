// Suppression gauge and the round (S6, PRD 2.1 / 4.3, FR-08, FR-11), pure. The gauge rises with every incident (by
// kind, data/suppression.json) and with every catch; after quietSeconds without trouble it sinks. Stages at 25 / 50 /
// 75 % bring crew, security and brave passengers after the player; 100 % ends the round. The round also ends when its
// time is up. Highlights: the best moments of the round (points scored around them), captured from the replay buffer.
import type { ScoreEvent } from './scoring';

export interface SuppressionConfig {
  rise: Record<ScoreEvent, number>;
  quietSeconds: number; decayPerSecond: number;
  /** Four stages, rising, the last at 1 (the round ends). */
  stages: { at: number; name: string }[];
  /** A chaser this close catches the player: the gauge rises, the chaser waits cooldownSeconds, the player is pushed and slides for shoveSeconds. */
  catch: { radius: number; rise: number; cooldownSeconds: number; push: number; shoveSeconds: number };
}

export interface RoundConfig {
  seconds: number; warnSeconds: number;
  blanket: { seconds: number; dropHeight: number; color: string };
  highlights: { count: number; captureDelaySeconds: number; minPoints: number; playSpeed: number };
  endings: Record<RoundEnd, string>;
}
/** How a round ends: suppressed, time up, or a big event that ends it (S7). */
export type RoundEnd = 'suppressed' | 'timeUp' | 'emergencyLanding' | 'parachute' | 'separation';
export const ROUND_ENDS: readonly RoundEnd[] = ['suppressed', 'timeUp', 'emergencyLanding', 'parachute', 'separation'];

export class Suppression {
  /** 0..1. */
  value = 0;
  private quiet = 0;
  constructor(private readonly cfg: SuppressionConfig) {}
  /** An incident happened. */
  add(kind: ScoreEvent): void { this.raise(this.cfg.rise[kind]); }
  /** A chaser caught the player. */
  caught(): void { this.raise(this.cfg.catch.rise); }
  private raise(a: number): void { this.value = Math.min(1, this.value + a); this.quiet = 0; }
  step(dt: number): void {
    if (this.value >= 1) return;
    this.quiet += dt;
    if (this.quiet >= this.cfg.quietSeconds) this.value = Math.max(0, this.value - this.cfg.decayPerSecond * dt);
  }
  /** Highest stage reached now (-1: none). */
  stage(): number {
    let s = -1;
    for (let i = 0; i < this.cfg.stages.length; i++) if (this.value >= this.cfg.stages[i].at) s = i;
    return s;
  }
  full(): boolean { return this.value >= 1; }
}

/** The round clock and its end. */
export class Round {
  elapsed = 0;
  end: RoundEnd | null = null;
  constructor(private readonly cfg: RoundConfig) {}
  left(): number { return Math.max(0, this.cfg.seconds - this.elapsed); }
  /** Advances the clock; returns the end when the round just ended. */
  step(dt: number, suppressed: boolean): RoundEnd | null {
    if (this.end) return null;
    this.elapsed += dt;
    if (suppressed) this.end = 'suppressed';
    else if (this.elapsed >= this.cfg.seconds) this.end = 'timeUp';
    return this.end;
  }
}

/** Picks the best moments: after each incident a capture is due captureDelaySeconds later (so the aftermath is in the
 *  replay); its value is the points scored from (due - window) to due. A capture beats the weakest kept one. */
export class HighlightPicker {
  readonly value: Float64Array;
  /** Pending capture: when it is due (NaN: none) and the points in its window so far. */
  private dueAt = NaN;
  private pts = 0;
  constructor(private readonly cfg: RoundConfig['highlights']) { this.value = new Float64Array(cfg.count); }
  /** Points scored at `time`. */
  scored(points: number, time: number): void {
    if (Number.isNaN(this.dueAt)) { this.dueAt = time + this.cfg.captureDelaySeconds; this.pts = 0; }
    this.pts += points;
  }
  /** The slot to capture into now (-1: nothing due, or not good enough). */
  due(time: number): number {
    if (Number.isNaN(this.dueAt) || time < this.dueAt) return -1;
    this.dueAt = NaN;
    if (this.pts < this.cfg.minPoints) return -1;
    let s = 0;
    for (let i = 1; i < this.value.length; i++) if (this.value[i] < this.value[s]) s = i;
    if (this.value[s] >= this.pts) return -1;
    this.value[s] = this.pts;
    return s;
  }
  /** Kept slots, best first. */
  order(): number[] { return [...this.value.keys()].filter((i) => this.value[i] > 0).sort((a, b) => this.value[b] - this.value[a]); }
}
