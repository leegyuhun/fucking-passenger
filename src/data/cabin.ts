import raw from '../../data/cabin.json';
import type { CabinConfig } from '../sim/cabin';
import { DataError, int, num, obj, status } from './check';

const NUMS: readonly [keyof CabinConfig, number, number][] = [
  ['aisleWidth', 0.6, 3], ['seatWidth', 0.3, 1], ['seatPitch', 0.5, 2], ['seatDepth', 0.2, 1], ['seatHeight', 0.2, 1],
  ['backHeight', 0.5, 2], ['backThickness', 0.02, 0.5], ['cabinHeight', 1.8, 5], ['wallThickness', 0.05, 1],
  ['binHeight', 0.1, 1], ['binDepth', 0.1, 1.5], ['frontSpace', 0.5, 10], ['rearSpace', 0.5, 10],
  ['windowWidth', 0.1, 1], ['windowHeight', 0.1, 1], ['windowSill', 0.2, 2],
];

export function validateCabin(v: unknown): CabinConfig {
  const L = 'cabin', o = obj(v, L, ['status', 'seatsPerSide', 'rows', ...NUMS.map(([k]) => k)]);
  status(o, L);
  const c = { seatsPerSide: int(o, 'seatsPerSide', L, 1, 5), rows: int(o, 'rows', L, 1, 60) } as CabinConfig;
  for (const [k, lo, hi] of NUMS) (c as unknown as Record<string, number>)[k] = num(o, k, L, lo, hi);
  if (c.seatDepth + c.backThickness >= c.seatPitch) throw new DataError(`${L}.seatPitch: rows would overlap`);
  if (c.binHeight >= c.cabinHeight - 1.7) throw new DataError(`${L}.binHeight: bins would hang into head height`);
  return c;
}
export const cabinConfig = validateCabin(raw);
