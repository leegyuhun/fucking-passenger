import raw from '../../data/objects.json';
import type { CabinConfig } from '../sim/cabin';
import { SHAPE_KINDS, SPOTS, weightOf, type LiquidSpec, type ObjectsConfig, type ObjectType, type Part, type Placement, type TagsConfig, type ZonePlacement } from '../sim/objects';
import { ZONES, type Zone } from '../sim/cabin';
import { cabinConfig } from './cabin';
import { tagsConfig } from './tags';
import { arr, DataError, int, num, obj, oneOf, status, str, vec3, type Obj } from './check';

const COLOR = /^#[0-9a-f]{6}$/;

function part(v: unknown, l: string): Part {
  const x = obj(v, l, ['shape', 'size', 'at', 'color'], ['rotDeg']);
  const color = str(x, 'color', l);
  if (!COLOR.test(color)) throw new DataError(`${l}.color: expected #rrggbb (lower case)`);
  return {
    shape: oneOf(x, 'shape', l, SHAPE_KINDS), size: vec3(x, 'size', l, 0.005, 3), at: vec3(x, 'at', l, -3, 3),
    rotDeg: 'rotDeg' in x ? vec3(x, 'rotDeg', l, -360, 360) : { x: 0, y: 0, z: 0 }, color,
  };
}

function type(id: string, v: unknown, tagIds: Set<string>): ObjectType {
  const l = `objects.types.${id}`, x = obj(v, l, ['name', 'tags', 'mass', 'collider', 'parts', 'break', 'liquid', 'release']);
  const tags = arr(x, 'tags', l, 1).map((t, i) => {
    if (typeof t !== 'string' || !tagIds.has(t)) throw new DataError(`${l}.tags[${i}]: unknown tag ${String(t)}`);
    return t;
  });
  if (new Set(tags).size !== tags.length) throw new DataError(`${l}.tags: duplicate tag`);
  if (tags.includes('heavy') && tags.includes('light')) throw new DataError(`${l}.tags: heavy and light together`);
  const cl = `${l}.collider`, c = obj(x.collider, cl, ['shape', 'size']);
  const parts = arr(x, 'parts', l, 1).map((p, i) => part(p, `${l}.parts[${i}]`));
  const breakable = tags.includes('breakable');
  let brk: ObjectType['break'] = null;
  if (x.break !== null) {
    const bl = `${l}.break`, b: Obj = obj(x.break, bl, ['speed', 'pieces']);
    brk = { speed: num(b, 'speed', bl, 0.5, 50), pieces: arr(b, 'pieces', bl, 2).map((p, i) => part(p, `${bl}.pieces[${i}]`)) };
  }
  if (breakable !== (brk !== null)) throw new DataError(`${l}.break: expected pieces exactly when the type is breakable`);
  let liquid: LiquidSpec | null = null;
  if (x.liquid !== null) {
    const ll = `${l}.liquid`, q: Obj = obj(x.liquid, ll, ['amount', 'color', 'contentsPart']), color = str(q, 'color', ll);
    if (!COLOR.test(color)) throw new DataError(`${ll}.color: expected #rrggbb (lower case)`);
    liquid = { amount: num(q, 'amount', ll, 0.05, 4), color, contentsPart: q.contentsPart === null ? null : int(q, 'contentsPart', ll, 0, parts.length - 1) };
  }
  if (tags.includes('liquid') !== (liquid !== null)) throw new DataError(`${l}.liquid: expected a liquid spec exactly when the type has the liquid tag`);
  let release: ObjectType['release'] = null;
  if (x.release !== null) {
    const rl = `${l}.release`, r: Obj = obj(x.release, rl, ['animal', 'firstPart', 'lastPart']);
    const firstPart = int(r, 'firstPart', rl, 0, parts.length - 1);
    release = { animal: str(r, 'animal', rl), firstPart, lastPart: int(r, 'lastPart', rl, firstPart, parts.length - 1) };
  }
  if (tags.includes('cage') !== (release !== null)) throw new DataError(`${l}.release: expected a release spec exactly when the type has the cage tag`);
  return {
    id, name: str(x, 'name', l), tags, mass: num(x, 'mass', l, 0.05, 200),
    collider: { shape: oneOf(c, 'shape', cl, SHAPE_KINDS), size: vec3(c, 'size', cl, 0.02, 3) },
    parts, break: brk, liquid, release, weight: weightOf(tags), loose: tags.includes('loose'),
  };
}

/** Types reference tags (data/tags.json); placements reference types and seats of the cabin (data/cabin.json). */
export function validateObjects(v: unknown, tags: TagsConfig = tagsConfig, cabin: CabinConfig = cabinConfig): ObjectsConfig {
  const L = 'objects', o = obj(v, L, ['status', 'types', 'placements', 'zonePlacements']);
  status(o, L);
  const tagIds = new Set(tags.tags.map((t) => t.id));
  const rawTypes = obj(o.types, `${L}.types`, Object.keys(o.types ?? {}));
  const types: Record<string, ObjectType> = {};
  for (const [id, t] of Object.entries(rawTypes)) {
    if (!/^[a-z][a-zA-Z]*$/.test(id)) throw new DataError(`${L}.types.${id}: expected a lowerCamel id`);
    types[id] = type(id, t, tagIds);
  }
  if (Object.keys(types).length === 0) throw new DataError(`${L}.types: expected at least one type`);
  for (const t of Object.values(types)) {
    const a = t.release && types[t.release.animal];
    if (t.release && (!a || !a.tags.includes('animal') || !a.loose)) throw new DataError(`${L}.types.${t.id}.release.animal: expected a loose animal type`);
  }
  const placements = arr(o, 'placements', L).map((p, i): Placement => {
    const l = `${L}.placements[${i}]`, x = obj(p, l, ['type', 'row', 'side', 'seat', 'spot', 'yawDeg']);
    const t = str(x, 'type', l);
    if (!(t in types)) throw new DataError(`${l}.type: unknown object type ${t}`);
    return {
      type: t, row: int(x, 'row', l, 0, cabin.rows - 1), side: oneOf(x, 'side', l, ['left', 'right'] as const),
      seat: int(x, 'seat', l, 0, cabin.seatsPerSide - 1), spot: oneOf(x, 'spot', l, SPOTS), yawDeg: num(x, 'yawDeg', l, -360, 360),
    };
  });
  const half = cabin.aisleWidth / 2 + cabin.seatsPerSide * cabin.seatWidth;
  const zoneLength: Record<Zone, number> = { cockpit: cabin.cockpitLength, galley: cabin.galleyLength, economy: Infinity, toilets: cabin.toiletLength, cargo: cabin.cargoLength };
  const zonePlacements = arr(o, 'zonePlacements', L).map((p, i): ZonePlacement => {
    const l = `${L}.zonePlacements[${i}]`, x = obj(p, l, ['type', 'zone', 'x', 'z', 'y', 'yawDeg']);
    const t = str(x, 'type', l);
    if (!(t in types)) throw new DataError(`${l}.type: unknown object type ${t}`);
    const zone = oneOf(x, 'zone', l, ZONES);
    return { type: t, zone, x: num(x, 'x', l, -half, half), z: num(x, 'z', l, 0, zoneLength[zone]), y: num(x, 'y', l, 0, cabin.cabinHeight - 0.3), yawDeg: num(x, 'yawDeg', l, -360, 360) };
  });
  return { types, placements, zonePlacements };
}
export const objectsConfig = validateObjects(raw);
