// Big events (S7, PRD 7.5, FR-12), pure: the six events with their bonus and whether they end the round, and the
// watcher for the ones that build up (separation: breaches and tilts adding up; stampede: every cage open). The game
// fires the others from rules effects (emergencyLanding, escape, deploySlide, engineFire) and runs the cinematics.
export const BIG_EVENTS = ['emergencyLanding', 'separation', 'stampede', 'slide', 'engineFire', 'parachute'] as const;
export type BigEvent = typeof BIG_EVENTS[number];

export interface BigEventSpec { name: string; bonus: number; ends: boolean; seconds: number }
export interface EventsConfig {
  bannerSeconds: number;
  events: Record<BigEvent, BigEventSpec> & { separation: { breaches: number; tilts: number }; stampede: { animals: number; speed: number } };
  landingSites: string[];
  /** The slide: size, colour, how hard it knocks people over, how long it stays blown up (s). */
  slide: { length: number; height: number; color: string; knockSpeed: number; seconds: number };
  engineFire: { turbulence: number; announcement: string; glow: string };
}

/** Which events happened (each at most once a round). */
export class BigEvents {
  readonly fired = new Set<BigEvent>();
  constructor(private readonly cfg: EventsConfig) {}
  /** True the first time `e` fires this round. */
  fire(e: BigEvent): boolean { if (this.fired.has(e)) return false; this.fired.add(e); return true; }
  /** Events that build up: separation (enough breaches and tilts), stampede (every cage open). */
  watch(breaches: number, tilts: number, cagesOpen: number, cages: number): BigEvent | null {
    const s = this.cfg.events.separation;
    if (!this.fired.has('separation') && breaches >= s.breaches && tilts >= s.tilts) return 'separation';
    if (!this.fired.has('stampede') && cages > 0 && cagesOpen >= cages) return 'stampede';
    return null;
  }
}
