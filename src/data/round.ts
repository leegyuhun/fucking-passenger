import raw from '../../data/round.json';
import { ROUND_ENDS, type RoundConfig, type RoundEnd } from '../sim/suppression';
import { DataError, int, num, obj, status, str } from './check';

const COLOR = /^#[0-9a-f]{6}$/;
export function validateRound(v: unknown): RoundConfig {
  const L = 'round', o = obj(v, L, ['status', 'seconds', 'warnSeconds', 'blanket', 'highlights', 'endings']);
  status(o, L);
  const bl = `${L}.blanket`, b = obj(o.blanket, bl, ['seconds', 'dropHeight', 'color']);
  const color = str(b, 'color', bl); if (!COLOR.test(color)) throw new DataError(`${bl}.color: expected #rrggbb (lower case)`);
  const hl = `${L}.highlights`, h = obj(o.highlights, hl, ['count', 'captureDelaySeconds', 'minPoints', 'playSpeed']);
  const el = `${L}.endings`, e = obj(o.endings, el, ROUND_ENDS);
  const c: RoundConfig = {
    seconds: num(o, 'seconds', L, 10, 3600), warnSeconds: num(o, 'warnSeconds', L, 0, 600),
    blanket: { seconds: num(b, 'seconds', bl, 0.1, 10), dropHeight: num(b, 'dropHeight', bl, 0.1, 5), color },
    highlights: { count: int(h, 'count', hl, 1, 5), captureDelaySeconds: num(h, 'captureDelaySeconds', hl, 0, 3), minPoints: num(h, 'minPoints', hl, 0, 1e6), playSpeed: num(h, 'playSpeed', hl, 0.1, 2) },
    endings: Object.fromEntries(ROUND_ENDS.map((k) => [k, str(e, k, el)])) as Record<RoundEnd, string>,
  };
  if (c.warnSeconds >= c.seconds) throw new DataError(`${L}.warnSeconds: must be shorter than the round`);
  return c;
}

export const roundConfig = validateRound(raw);
