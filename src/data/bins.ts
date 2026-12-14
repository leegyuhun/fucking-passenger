import raw from '../../data/bins.json';
import type { BinsConfig } from '../sim/bins';
import type { TagsConfig } from '../sim/objects';
import { tagsConfig } from './tags';
import { arr, DataError, num, obj, status, str } from './check';

const COLOR = /^#[0-9a-f]{6}$/;

export function validateBins(v: unknown, tags: TagsConfig = tagsConfig): BinsConfig {
  const L = 'bins', o = obj(v, L, ['status', 'name', 'tags', 'outSpeed', 'outUp', 'openDeg', 'openSeconds', 'doorColor', 'handleColor']);
  status(o, L);
  const ids = new Set(tags.tags.map((t) => t.id));
  const t = arr(o, 'tags', L, 1).map((x, i) => {
    if (typeof x !== 'string' || !ids.has(x)) throw new DataError(`${L}.tags[${i}]: unknown tag ${String(x)}`);
    return x;
  });
  const color = (k: string) => { const c = str(o, k, L); if (!COLOR.test(c)) throw new DataError(`${L}.${k}: expected #rrggbb (lower case)`); return c; };
  return {
    name: str(o, 'name', L), tags: t, outSpeed: num(o, 'outSpeed', L, 0, 10), outUp: num(o, 'outUp', L, 0, 10),
    openDeg: num(o, 'openDeg', L, 10, 180), openSeconds: num(o, 'openSeconds', L, 0.05, 5), doorColor: color('doorColor'), handleColor: color('handleColor'),
  };
}
export const binsConfig = validateBins(raw);
