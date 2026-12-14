// Chaos score (pure, PRD 5, FR-09): every incident scores its points × the indirect multiplier (how far down a chain
// it happened: 1 = the player's own doing, 2+ = set off by something else) × the combo multiplier (incidents less than
// comboSeconds apart keep the combo going: ×1 → ×2 → ×3 → ×5). Numbers and labels: data/scoring.json.

export const SCORE_EVENTS = ['break', 'knockOut', 'slip', 'binOpen', 'spill', 'tilt', 'breach', 'suckedOut'] as const;
export type ScoreEvent = typeof SCORE_EVENTS[number];

export interface ScoringConfig {
  events: Record<ScoreEvent, { points: number; label: string }>;
  comboSeconds: number;
  /** From `at` incidents in a row on, the combo multiplies by `multiplier` (ascending). */
  comboLevels: { at: number; multiplier: number }[];
  /** Multiplier by chain depth: [depth 1, depth 2, …]; deeper than the list uses the last. */
  indirect: number[];
  /** Pop-up text for an indirect incident; {n} = its multiplier. */
  indirectLabel: string;
  /** A chain at least minDepth deep plays the last replaySeconds again at `speed`, from a 3rd-person camera orbiting
   *  the incident (distance, height, orbit speed); not again within cooldownSeconds. */
  slowMo: { minDepth: number; replaySeconds: number; speed: number; cooldownSeconds: number; orbitDegPerSecond: number; distance: number; height: number };
  /** The replay ring buffer keeps this many seconds at sampleHz. */
  replay: { seconds: number; sampleHz: number };
  popup: { seconds: number; risePx: number; pool: number };
}

/** What one incident scored. */
export interface Scored { points: number; combo: number; comboMultiplier: number; indirectMultiplier: number; depth: number }

export class Score {
  total = 0;
  /** Incidents in the current combo (0 = none running), its best, seconds left, deepest chain so far. */
  combo = 0; bestCombo = 0; comboLeft = 0; deepest = 0; incidents = 0;
  constructor(private readonly cfg: ScoringConfig) {}
  comboMultiplier(n = this.combo): number {
    let m = 1;
    for (const l of this.cfg.comboLevels) if (n >= l.at) m = l.multiplier;
    return m;
  }
  indirectMultiplier(depth: number): number {
    const t = this.cfg.indirect, d = Math.max(1, Math.floor(depth));
    return t[Math.min(d, t.length) - 1];
  }
  /** Scores an incident of `kind` at chain `depth` (1 = direct). */
  /** A flat bonus (a mission done, a big event, S7): no combo, no multiplier. */
  bonus(points: number): void { this.total += points; }
  add(kind: ScoreEvent, depth: number, out: Scored): Scored {
    this.combo = this.comboLeft > 0 ? this.combo + 1 : 1;
    this.comboLeft = this.cfg.comboSeconds;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.deepest = Math.max(this.deepest, depth);
    this.incidents++;
    const cm = this.comboMultiplier(), im = this.indirectMultiplier(depth);
    out.points = Math.round(this.cfg.events[kind].points * cm * im);
    out.combo = this.combo; out.comboMultiplier = cm; out.indirectMultiplier = im; out.depth = Math.max(1, depth);
    this.total += out.points;
    return out;
  }
  step(dt: number): void {
    if (this.comboLeft <= 0) return;
    this.comboLeft -= dt;
    if (this.comboLeft <= 0) { this.comboLeft = 0; this.combo = 0; }
  }
}
