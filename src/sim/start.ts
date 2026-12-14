// Random start conditions and missions (S7, PRD 7.6 / 7.7, FR-11), pure: a seeded Rng picks the weather, the time of
// day, the passenger mix (each economy seat's type from the time of day's weights) and three missions. Mission progress
// reads a Stats record the game keeps up to date.
import type { Rng } from './rng';

export interface Weather { id: string; name: string; weight: number; turbulenceGapScale: number; turbulenceStrength: number; sky: string }
export interface TimeOfDay { id: string; name: string; weight: number; ambient: number; sky: string; mix: Record<string, number> }
export interface StartConfig { cardSeconds: number; weather: Weather[]; time: TimeOfDay[]; missions: number }

/** What missions can count (the game keeps each up to date). */
export const STATS = [
  'broken', 'brokenBottles', 'knockouts', 'pilotsOut', 'crewOut', 'securityOut', 'binsOpened', 'suckedOut', 'slips', 'bestCombo', 'deepest',
  'calmScore', 'masks', 'passengersThrown', 'reachedCargo', 'tilts', 'windowsBroken', 'cagesOpened',
  'emergencyLanding', 'parachute', 'slide', 'engineFire',
] as const;
export type Stat = typeof STATS[number];
export type Stats = Record<Stat, number>;
export const newStats = (): Stats => Object.fromEntries(STATS.map((s) => [s, 0])) as Stats;

export interface Mission { id: string; text: string; stat: Stat; target: number; bonus: number }
export interface MissionsConfig { missions: Mission[] }

export interface Start { weather: Weather; time: TimeOfDay; missions: Mission[] }

/** Picks one entry by weight. */
export function weighted<T extends { weight: number }>(list: readonly T[], rng: Rng): T {
  let total = 0; for (const x of list) total += x.weight;
  let r = rng.next() * total;
  for (const x of list) { r -= x.weight; if (r < 0) return x; }
  return list[list.length - 1];
}

/** A passenger type from a mix (type id → weight). */
export function pickType(mix: Record<string, number>, rng: Rng): string {
  return weighted(Object.entries(mix).map(([id, weight]) => ({ id, weight })), rng).id;
}

/** n different missions at random. */
export function pickMissions(pool: readonly Mission[], n: number, rng: Rng): Mission[] {
  const left = [...pool], out: Mission[] = [];
  while (out.length < n && left.length) out.push(left.splice(Math.floor(rng.next() * left.length), 1)[0]);
  return out;
}

export function rollStart(cfg: StartConfig, pool: MissionsConfig, rng: Rng): Start {
  return { weather: weighted(cfg.weather, rng), time: weighted(cfg.time, rng), missions: pickMissions(pool.missions, cfg.missions, rng) };
}

/** Mission progress: done flags, and the newly done ones on each check. */
export class MissionTracker {
  readonly done: boolean[];
  constructor(readonly missions: readonly Mission[]) { this.done = missions.map(() => false); }
  /** Marks newly finished missions; returns their indexes (empty most frames: reuse `out`). */
  check(stats: Stats, out: number[]): number[] {
    out.length = 0;
    for (let i = 0; i < this.missions.length; i++) if (!this.done[i] && stats[this.missions[i].stat] >= this.missions[i].target) { this.done[i] = true; out.push(i); }
    return out;
  }
  count(): number { return this.done.filter(Boolean).length; }
}

/** The passenger mix (S7): each placement whose type is in `mix` gets a type picked from it; others stay. */
export function mixPlacements<P extends { type: string }>(placements: readonly P[], mix: Record<string, number>, rng: Rng): P[] {
  return placements.map((p) => (p.type in mix ? { ...p, type: pickType(mix, rng) } : p));
}
