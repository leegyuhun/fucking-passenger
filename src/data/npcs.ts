import raw from '../../data/npcs.json';
import { ZONES, type Zone } from '../sim/cabin';
import type { CabinConfig } from '../sim/cabin';
import { NOISE_KINDS, type NpcConfig, type NpcType, type NoiseKind } from '../sim/npc';
import { WEIGHTS, type ObjectsConfig, type TagsConfig } from '../sim/objects';
import { tagsConfig } from './tags';
import { cabinConfig } from './cabin';
import { look } from './character';
import { objectsConfig } from './objects';
import { arr, bool, DataError, int, num, obj, oneOf, status, str } from './check';

function type(id: string, v: unknown, tagIds: Set<string>): NpcType {
  const l = `npcs.types.${id}`, x = obj(v, l, ['name', 'surpriseAt', 'panicAt', 'surprisedSeconds', 'panicSeconds', 'knockoutSeconds', 'walkSpeed', 'fleeSpeed', 'weight', 'sleeps', 'strollSeconds', 'tags', 'stands', 'chaseFrom', 'chaseSpeed']);
  const tags = arr(x, 'tags', l, 1).map((t, i) => {
    if (typeof t !== 'string' || !tagIds.has(t)) throw new DataError(`${l}.tags[${i}]: unknown tag ${String(t)}`);
    return t;
  });
  const surpriseAt = num(x, 'surpriseAt', l, 0.01, 10), panicAt = num(x, 'panicAt', l, 0.01, 10);
  if (panicAt < surpriseAt) throw new DataError(`${l}.panicAt: expected at least surpriseAt`);
  return {
    id, name: str(x, 'name', l), surpriseAt, panicAt,
    surprisedSeconds: num(x, 'surprisedSeconds', l, 0.1, 30), panicSeconds: num(x, 'panicSeconds', l, 0.1, 60), knockoutSeconds: num(x, 'knockoutSeconds', l, 0.1, 60),
    walkSpeed: num(x, 'walkSpeed', l, 0.1, 6), fleeSpeed: num(x, 'fleeSpeed', l, 0.1, 8), weight: oneOf(x, 'weight', l, WEIGHTS), sleeps: bool(x, 'sleeps', l),
    strollSeconds: num(x, 'strollSeconds', l, 0, 600), tags, stands: bool(x, 'stands', l),
    chaseFrom: x.chaseFrom === null ? null : num(x, 'chaseFrom', l, 0, 1), chaseSpeed: num(x, 'chaseSpeed', l, 0.1, 8),
  };
}

/** Placements reference types, looks and seats of the cabin, and must not take a seat an object sits on. */
export function validateNpcs(v: unknown, cabin: CabinConfig = cabinConfig, objects: ObjectsConfig = objectsConfig, tags: TagsConfig = tagsConfig): NpcConfig {
  const L = 'npcs', o = obj(v, L, ['status', 'types', 'looks', 'placements', 'pilots', 'staff', 'noise', 'knockout', 'rest', 'getUpSeconds', 'turnRate', 'arriveDistance', 'ragdoll', 'landSpeed']);
  status(o, L);
  const rawTypes = obj(o.types, `${L}.types`, Object.keys(o.types ?? {}));
  const types: Record<string, NpcType> = {};
  for (const [id, t] of Object.entries(rawTypes)) {
    if (!/^[a-z][a-zA-Z]*$/.test(id)) throw new DataError(`${L}.types.${id}: expected a lowerCamel id`);
    types[id] = type(id, t, new Set(tags.tags.map((x) => x.id)));
  }
  if (Object.keys(types).length === 0) throw new DataError(`${L}.types: expected at least one type`);
  const looks = arr(o, 'looks', L, 1).map((x, i) => look(x, `${L}.looks[${i}]`));
  const taken = new Set(objects.placements.filter((p) => p.spot === 'seat').map((p) => `${p.row}/${p.side}/${p.seat}`));
  const placements = arr(o, 'placements', L).map((p, i) => {
    const l = `${L}.placements[${i}]`, x = obj(p, l, ['type', 'look', 'row', 'side', 'seat']), t = str(x, 'type', l);
    if (!(t in types)) throw new DataError(`${l}.type: unknown passenger type ${t}`);
    const r = { type: t, look: int(x, 'look', l, 0, looks.length - 1), row: int(x, 'row', l, 0, cabin.rows - 1), side: oneOf(x, 'side', l, ['left', 'right'] as const), seat: int(x, 'seat', l, 0, cabin.seatsPerSide - 1) };
    const key = `${r.row}/${r.side}/${r.seat}`;
    if (taken.has(key)) throw new DataError(`${l}: seat ${key} is already taken`);
    taken.add(key);
    return r;
  });
  const seatsTaken = new Set<number>();
  const pilots = arr(o, 'pilots', L).map((p, i) => {
    const l = `${L}.pilots[${i}]`, x = obj(p, l, ['type', 'look', 'seat']), t = str(x, 'type', l);
    if (!(t in types)) throw new DataError(`${l}.type: unknown passenger type ${t}`);
    if (!types[t].tags.includes('pilot')) throw new DataError(`${l}.type: ${t} needs the pilot tag`);
    const seat = int(x, 'seat', l, 0, 1);
    if (seatsTaken.has(seat)) throw new DataError(`${l}.seat: pilot seat ${seat} is already taken`);
    seatsTaken.add(seat);
    return { type: t, look: int(x, 'look', l, 0, looks.length - 1), seat };
  });
  const half = cabin.aisleWidth / 2 + cabin.seatsPerSide * cabin.seatWidth;
  const zoneLength: Record<Zone, number> = { cockpit: cabin.cockpitLength, galley: cabin.galleyLength, economy: cabin.frontSpace + cabin.rows * cabin.seatPitch + cabin.rearSpace, toilets: cabin.toiletLength, cargo: cabin.cargoLength };
  const staff = arr(o, 'staff', L).map((p, i) => {
    const l = `${L}.staff[${i}]`, x = obj(p, l, ['type', 'look', 'zone', 'x', 'z', 'yawDeg']), t = str(x, 'type', l);
    if (!(t in types)) throw new DataError(`${l}.type: unknown passenger type ${t}`);
    if (!types[t].stands) throw new DataError(`${l}.type: ${t} does not stand at a post`);
    const zone = oneOf(x, 'zone', l, ZONES);
    return { type: t, look: int(x, 'look', l, 0, looks.length - 1), zone, x: num(x, 'x', l, -half, half), z: num(x, 'z', l, 0, zoneLength[zone]), yawDeg: num(x, 'yawDeg', l, -360, 360) };
  });
  const nl = `${L}.noise`, n = obj(o.noise, nl, ['radius', 'seconds', 'capacity', 'amount']);
  const al = `${nl}.amount`, a = obj(n.amount, al, NOISE_KINDS);
  const amount = Object.fromEntries(NOISE_KINDS.map((k) => [k, num(a, k, al, 0, 10)])) as Record<NoiseKind, number>;
  const kl = `${L}.knockout`, k = obj(o.knockout, kl, ['launchSeconds', 'minSpeed', 'momentum', 'hitSpeed', 'hitUp', 'impactShare', 'impactUp', 'maxSpeed']);
  const rl = `${L}.rest`, r = obj(o.rest, rl, ['speed', 'seconds']);
  const gl = `${L}.ragdoll`, g = obj(o.ragdoll, gl, ['linearDamping', 'angularDamping', 'friction', 'restitution']);
  return {
    types, looks, placements, pilots, staff,
    noise: { radius: num(n, 'radius', nl, 0.5, 30), seconds: num(n, 'seconds', nl, 0.1, 30), capacity: int(n, 'capacity', nl, 1, 256), amount },
    knockout: {
      launchSeconds: num(k, 'launchSeconds', kl, 0.1, 10), minSpeed: num(k, 'minSpeed', kl, 0.1, 30), momentum: num(k, 'momentum', kl, 0.1, 1000), hitSpeed: num(k, 'hitSpeed', kl, 0, 30),
      hitUp: num(k, 'hitUp', kl, 0, 30), impactShare: num(k, 'impactShare', kl, 0, 2), impactUp: num(k, 'impactUp', kl, 0, 30), maxSpeed: num(k, 'maxSpeed', kl, 0.5, 40),
    },
    rest: { speed: num(r, 'speed', rl, 0.01, 5), seconds: num(r, 'seconds', rl, 0, 10) },
    getUpSeconds: num(o, 'getUpSeconds', L, 0.05, 5), turnRate: num(o, 'turnRate', L, 0.5, 50), arriveDistance: num(o, 'arriveDistance', L, 0.005, 0.5),
    ragdoll: {
      linearDamping: num(g, 'linearDamping', gl, 0, 10), angularDamping: num(g, 'angularDamping', gl, 0, 20),
      friction: num(g, 'friction', gl, 0, 3), restitution: num(g, 'restitution', gl, 0, 1),
    },
    landSpeed: num(o, 'landSpeed', L, 0.5, 50),
  };
}
export const npcsConfig = validateNpcs(raw);
