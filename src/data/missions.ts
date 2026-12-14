import raw from '../../data/missions.json';
import { STATS, type MissionsConfig } from '../sim/start';
import { arr, DataError, num, obj, oneOf, status, str } from './check';

export function validateMissions(v: unknown): MissionsConfig {
  const L = 'missions', o = obj(v, L, ['status', 'missions']);
  status(o, L);
  const ids = new Set<string>();
  const missions = arr(o, 'missions', L, 3).map((x, i) => {
    const l = `${L}.missions[${i}]`, m = obj(x, l, ['id', 'text', 'stat', 'target', 'bonus']), id = str(m, 'id', l);
    if (ids.has(id)) throw new DataError(`${l}.id: duplicate ${id}`);
    ids.add(id);
    return { id, text: str(m, 'text', l), stat: oneOf(m, 'stat', l, STATS), target: num(m, 'target', l, 1, 1e7), bonus: num(m, 'bonus', l, 0, 1e6) };
  });
  return { missions };
}
export const missionsConfig = validateMissions(raw);
