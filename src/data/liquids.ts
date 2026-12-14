import raw from '../../data/liquids.json';
import type { LiquidConfig } from '../sim/liquid';
import { DataError, int, num, obj, status } from './check';

export function validateLiquids(v: unknown): LiquidConfig {
  const L = 'liquids', o = obj(v, L, ['status', 'pool', 'radius', 'spreadSeconds', 'lifeSeconds', 'drySeconds', 'spillReach', 'slip', 'playerGrip']);
  status(o, L);
  const sl = `${L}.slip`, s = obj(o.slip, sl, ['minSpeed', 'boost', 'up', 'spin', 'graceSeconds']);
  const c: LiquidConfig = {
    pool: int(o, 'pool', L, 1, 64), radius: num(o, 'radius', L, 0.1, 3), spreadSeconds: num(o, 'spreadSeconds', L, 0.05, 10),
    lifeSeconds: num(o, 'lifeSeconds', L, 1, 600), drySeconds: num(o, 'drySeconds', L, 0.1, 60), spillReach: num(o, 'spillReach', L, 0.2, 2),
    slip: { minSpeed: num(s, 'minSpeed', sl, 0.1, 10), boost: num(s, 'boost', sl, 0.1, 5), up: num(s, 'up', sl, 0, 10), spin: num(s, 'spin', sl, 0, 30), graceSeconds: num(s, 'graceSeconds', sl, 0, 10) },
    playerGrip: num(o, 'playerGrip', L, 0.1, 50),
  };
  if (c.drySeconds >= c.lifeSeconds) throw new DataError(`${L}.drySeconds: must be shorter than lifeSeconds`);
  return c;
}
export const liquidsConfig = validateLiquids(raw);
