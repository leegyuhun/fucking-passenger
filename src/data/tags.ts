import raw from '../../data/tags.json';
import type { TagsConfig } from '../sim/objects';
import { arr, DataError, obj, status, str } from './check';

export function validateTags(v: unknown): TagsConfig {
  const L = 'tags', o = obj(v, L, ['status', 'tags']);
  status(o, L);
  const seen = new Set<string>();
  const tags = arr(o, 'tags', L, 1).map((t, i) => {
    const l = `${L}.tags[${i}]`, x = obj(t, l, ['id', 'name']), id = str(x, 'id', l);
    if (!/^[a-z][a-zA-Z]*$/.test(id)) throw new DataError(`${l}.id: expected a lowerCamel word`);
    if (seen.has(id)) throw new DataError(`${l}.id: duplicate tag ${id}`);
    seen.add(id);
    return { id, name: str(x, 'name', l) };
  });
  return { tags };
}
export const tagsConfig = validateTags(raw);
