import raw from '../../data/fixtures.json';
import { FIXTURE_KINDS, type FixtureKind } from '../sim/cabin';
import type { TagsConfig } from '../sim/objects';
import { tagsConfig } from './tags';
import { arr, DataError, obj, status, str } from './check';

/** Name and tags of each fixture kind (the cabin places them; their tags pick their rules). */
export interface FixtureType { name: string; tags: string[] }
export type FixturesConfig = Record<FixtureKind, FixtureType>;

export function validateFixtures(v: unknown, tags: TagsConfig = tagsConfig): FixturesConfig {
  const L = 'fixtures', o = obj(v, L, ['status', 'types']);
  status(o, L);
  const ids = new Set(tags.tags.map((t) => t.id)), tl = `${L}.types`, t = obj(o.types, tl, FIXTURE_KINDS);
  const out = {} as FixturesConfig;
  for (const k of FIXTURE_KINDS) {
    const l = `${tl}.${k}`, x = obj(t[k], l, ['name', 'tags']);
    const list = arr(x, 'tags', l, 1).map((g, i) => {
      if (typeof g !== 'string' || !ids.has(g)) throw new DataError(`${l}.tags[${i}]: unknown tag ${String(g)}`);
      return g;
    });
    out[k] = { name: str(x, 'name', l), tags: list };
  }
  return out;
}
export const fixturesConfig = validateFixtures(raw);
