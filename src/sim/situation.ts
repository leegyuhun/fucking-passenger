// The situation button (pure, PRD 3.1, FR-03): among everything nearby that a situation verb applies to, pick the most
// interesting (the verb's interest), then the closest, preferring what is in front. Distances are on the floor plane;
// the caller gives each candidate's nearest point (a bin door: the point of the door closest to the player).

export interface SituationConfig { reach: number; coneDeg: number }

/** Index of the best candidate, or -1. interest[i] <= 0: not a candidate. Facing `yaw` (forward = (-sin, -cos)).
 *  Score = interest × facing × nearness: facing runs from 1 (straight ahead) to 0 (straight behind) and nearness is
 *  1 / (1 + distance), so a more interesting thing wins at a similar spot, and what is in front wins over what is
 *  beside or behind. */
export function pickSituation(px: number, pz: number, yaw: number, xs: Float32Array, zs: Float32Array, interest: Float32Array, count: number, cfg: SituationConfig): number {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), minDot = Math.cos(cfg.coneDeg * Math.PI / 180);
  let best = -1, bestScore = 0;
  for (let i = 0; i < count; i++) {
    const it = interest[i];
    if (it <= 0) continue;
    const dx = xs[i] - px, dz = zs[i] - pz, d = Math.hypot(dx, dz);
    if (d > cfg.reach) continue;
    const dot = d > 1e-6 ? (dx * fx + dz * fz) / d : 1;
    if (dot < minDot) continue;
    const score = it * (1 + dot) / 2 / (1 + d);
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return best;
}
