import raw from '../../data/cabin.json';
import type { CabinConfig } from '../sim/cabin';
import { DataError, int, num, obj, status } from './check';

const NUMS: readonly [keyof CabinConfig, number, number][] = [
  ['aisleWidth', 0.6, 3], ['seatWidth', 0.3, 1], ['seatPitch', 0.5, 2], ['seatDepth', 0.2, 1], ['seatHeight', 0.2, 1],
  ['backHeight', 0.5, 2], ['backThickness', 0.02, 0.5], ['cabinHeight', 1.8, 5], ['wallThickness', 0.05, 1],
  ['binHeight', 0.1, 1], ['binDepth', 0.1, 1.5], ['frontSpace', 0.5, 10], ['rearSpace', 0.5, 10],
  ['windowWidth', 0.1, 1], ['windowHeight', 0.1, 1], ['windowSill', 0.2, 2],
  ['passWidth', 0.7, 2], ['doorHeight', 1.8, 3], ['galleyLength', 1, 6], ['counterDepth', 0.3, 1], ['counterHeight', 0.6, 1.4],
  ['cockpitLength', 1.5, 5], ['cockpitDoorWidth', 0.6, 2], ['consoleDepth', 0.3, 1.5], ['consoleHeight', 0.5, 1.5], ['pilotSeatX', 0.3, 1.5],
  ['toiletLength', 1, 3], ['toiletDoorWidth', 0.5, 1.2], ['cargoLength', 2, 10], ['cargoDoorWidth', 0.6, 2],
];

export function validateCabin(v: unknown): CabinConfig {
  const L = 'cabin', o = obj(v, L, ['status', 'seatsPerSide', 'rows', 'exitRow', ...NUMS.map(([k]) => k)]);
  status(o, L);
  const c = { seatsPerSide: int(o, 'seatsPerSide', L, 1, 5), rows: int(o, 'rows', L, 1, 60) } as CabinConfig;
  c.exitRow = int(o, 'exitRow', L, 0, c.rows - 1);
  for (const [k, lo, hi] of NUMS) (c as unknown as Record<string, number>)[k] = num(o, k, L, lo, hi);
  if (c.seatDepth + c.backThickness >= c.seatPitch) throw new DataError(`${L}.seatPitch: rows would overlap`);
  if (c.binHeight >= c.cabinHeight - 1.7) throw new DataError(`${L}.binHeight: bins would hang into head height`);
  if (c.doorHeight >= c.cabinHeight) throw new DataError(`${L}.doorHeight: doors must be lower than the ceiling`);
  const half = c.aisleWidth / 2 + c.seatsPerSide * c.seatWidth;
  if (c.passWidth < c.aisleWidth || c.passWidth / 2 + c.toiletDoorWidth > half) throw new DataError(`${L}.passWidth: the passage must be at least the aisle and leave room for the toilets`);
  if (c.pilotSeatX + c.seatWidth / 2 > half || c.pilotSeatX - c.seatWidth / 2 < c.cockpitDoorWidth / 4) throw new DataError(`${L}.pilotSeatX: pilot seats must fit the cockpit`);
  if (c.counterDepth > half - c.passWidth / 2) throw new DataError(`${L}.counterDepth: counters would close the galley`);
  return c;
}
export const cabinConfig = validateCabin(raw);
