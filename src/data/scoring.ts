import raw from '../../data/scoring.json';
import { SCORE_EVENTS, type ScoringConfig } from '../sim/scoring';
import { arr, DataError, int, num, obj, status, str } from './check';

export function validateScoring(v: unknown): ScoringConfig {
  const L = 'scoring', o = obj(v, L, ['status', 'events', 'comboSeconds', 'comboLevels', 'indirect', 'indirectLabel', 'slowMo', 'replay', 'popup']);
  status(o, L);
  const el = `${L}.events`, e = obj(o.events, el, SCORE_EVENTS);
  const events = Object.fromEntries(SCORE_EVENTS.map((k) => {
    const l = `${el}.${k}`, x = obj(e[k], l, ['points', 'label']);
    return [k, { points: num(x, 'points', l, 0, 100000), label: str(x, 'label', l) }];
  })) as ScoringConfig['events'];
  const comboLevels = arr(o, 'comboLevels', L, 1).map((x, i) => {
    const l = `${L}.comboLevels[${i}]`, c = obj(x, l, ['at', 'multiplier']);
    return { at: int(c, 'at', l, 1, 1000), multiplier: num(c, 'multiplier', l, 1, 100) };
  });
  if (comboLevels[0].at !== 1) throw new DataError(`${L}.comboLevels[0].at: the first level starts at 1`);
  for (let i = 1; i < comboLevels.length; i++) {
    if (comboLevels[i].at <= comboLevels[i - 1].at || comboLevels[i].multiplier < comboLevels[i - 1].multiplier) throw new DataError(`${L}.comboLevels[${i}]: expected rising at and multiplier`);
  }
  const indirect = arr(o, 'indirect', L, 1).map((x, i) => {
    if (typeof x !== 'number' || !Number.isFinite(x) || x < 1 || x > 100) throw new DataError(`${L}.indirect[${i}]: expected a number in 1..100`);
    return x;
  });
  const indirectLabel = str(o, 'indirectLabel', L);
  if (!indirectLabel.includes('{n}')) throw new DataError(`${L}.indirectLabel: expected {n}`);
  const sl = `${L}.slowMo`, s = obj(o.slowMo, sl, ['minDepth', 'replaySeconds', 'speed', 'cooldownSeconds', 'orbitDegPerSecond', 'distance', 'height']);
  const rl = `${L}.replay`, r = obj(o.replay, rl, ['seconds', 'sampleHz']);
  const pl = `${L}.popup`, p = obj(o.popup, pl, ['seconds', 'risePx', 'pool']);
  const c: ScoringConfig = {
    events, comboSeconds: num(o, 'comboSeconds', L, 0.2, 30), comboLevels, indirect, indirectLabel,
    slowMo: {
      minDepth: int(s, 'minDepth', sl, 2, 20), replaySeconds: num(s, 'replaySeconds', sl, 0.2, 10), speed: num(s, 'speed', sl, 0.05, 1),
      cooldownSeconds: num(s, 'cooldownSeconds', sl, 0, 120), orbitDegPerSecond: num(s, 'orbitDegPerSecond', sl, 0, 360), distance: num(s, 'distance', sl, 0.5, 10), height: num(s, 'height', sl, 0, 5),
    },
    replay: { seconds: num(r, 'seconds', rl, 0.5, 30), sampleHz: int(r, 'sampleHz', rl, 5, 120) },
    popup: { seconds: num(p, 'seconds', pl, 0.2, 5), risePx: num(p, 'risePx', pl, 0, 300), pool: int(p, 'pool', pl, 1, 64) },
  };
  if (c.slowMo.replaySeconds > c.replay.seconds) throw new DataError(`${sl}.replaySeconds: longer than the replay buffer`);
  return c;
}
export const scoringConfig = validateScoring(raw);
