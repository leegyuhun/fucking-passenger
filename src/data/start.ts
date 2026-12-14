import raw from '../../data/start.json';
import type { StartConfig } from '../sim/start';
import { npcsConfig } from './npcs';
import type { NpcConfig } from '../sim/npc';
import { arr, DataError, int, num, obj, status, str } from './check';

const COLOR = /^#[0-9a-f]{6}$/;
const color = (o: Record<string, unknown>, k: string, l: string) => { const c = str(o, k, l); if (!COLOR.test(c)) throw new DataError(`${l}.${k}: expected #rrggbb (lower case)`); return c; };

/** The passenger mix names types that sit in economy (seated, not staff, no pilots). */
export function validateStart(v: unknown, npcs: NpcConfig = npcsConfig): StartConfig {
  const L = 'start', o = obj(v, L, ['status', 'cardSeconds', 'weather', 'time', 'missions']);
  status(o, L);
  const weather = arr(o, 'weather', L, 1).map((x, i) => {
    const l = `${L}.weather[${i}]`, w = obj(x, l, ['id', 'name', 'weight', 'turbulenceGapScale', 'turbulenceStrength', 'sky']);
    return { id: str(w, 'id', l), name: str(w, 'name', l), weight: num(w, 'weight', l, 0.01, 100), turbulenceGapScale: num(w, 'turbulenceGapScale', l, 0.05, 10), turbulenceStrength: num(w, 'turbulenceStrength', l, 0, 1), sky: color(w, 'sky', l) };
  });
  const time = arr(o, 'time', L, 1).map((x, i) => {
    const l = `${L}.time[${i}]`, t = obj(x, l, ['id', 'name', 'weight', 'ambient', 'sky', 'mix']);
    const ml = `${l}.mix`, m = obj(t.mix, ml, Object.keys(t.mix ?? {}));
    const mix: Record<string, number> = {};
    for (const k of Object.keys(m)) {
      const type = npcs.types[k];
      if (!type || type.stands || type.tags.includes('pilot')) throw new DataError(`${ml}.${k}: not a seated passenger type`);
      mix[k] = num(m, k, ml, 0, 100);
    }
    if (Object.values(mix).every((w) => w <= 0)) throw new DataError(`${ml}: expected a positive weight`);
    return { id: str(t, 'id', l), name: str(t, 'name', l), weight: num(t, 'weight', l, 0.01, 100), ambient: num(t, 'ambient', l, 0.1, 2), sky: color(t, 'sky', l), mix };
  });
  return { cardSeconds: num(o, 'cardSeconds', L, 0.5, 20), weather, time, missions: int(o, 'missions', L, 1, 5) };
}
export const startConfig = validateStart(raw);
