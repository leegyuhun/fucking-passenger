import raw from '../../data/suppression.json';
import { SCORE_EVENTS, type ScoreEvent } from '../sim/scoring';
import type { SuppressionConfig } from '../sim/suppression';
import { arr, DataError, num, obj, status, str } from './check';

export function validateSuppression(v: unknown): SuppressionConfig {
  const L = 'suppression', o = obj(v, L, ['status', 'rise', 'quietSeconds', 'decayPerSecond', 'stages', 'catch']);
  status(o, L);
  const rl = `${L}.rise`, r = obj(o.rise, rl, SCORE_EVENTS);
  const rise = Object.fromEntries(SCORE_EVENTS.map((k) => [k, num(r, k, rl, 0, 1)])) as Record<ScoreEvent, number>;
  const stages = arr(o, 'stages', L, 4).map((x, i) => { const l = `${L}.stages[${i}]`, s = obj(x, l, ['at', 'name']); return { at: num(s, 'at', l, 0.01, 1), name: str(s, 'name', l) }; });
  if (stages.length !== 4) throw new DataError(`${L}.stages: expected four stages (PRD 4.3)`);
  for (let i = 1; i < stages.length; i++) if (stages[i].at <= stages[i - 1].at) throw new DataError(`${L}.stages: levels must be rising`);
  if (stages[3].at !== 1) throw new DataError(`${L}.stages: the last stage is at 1 (the round ends)`);
  const cl = `${L}.catch`, c = obj(o.catch, cl, ['radius', 'rise', 'cooldownSeconds', 'push', 'shoveSeconds']);
  return {
    rise, quietSeconds: num(o, 'quietSeconds', L, 0, 120), decayPerSecond: num(o, 'decayPerSecond', L, 0, 1), stages,
    catch: { radius: num(c, 'radius', cl, 0.2, 3), rise: num(c, 'rise', cl, 0, 1), cooldownSeconds: num(c, 'cooldownSeconds', cl, 0, 30), push: num(c, 'push', cl, 0, 20), shoveSeconds: num(c, 'shoveSeconds', cl, 0, 3) },
  };
}

export const suppressionConfig = validateSuppression(raw);
