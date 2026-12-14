// Rules engine (pure, FR-04, PRD 3.2): `trigger + tag → effects`, all from data/rules.json. A trigger is a player verb
// (spill, open, hit …) or an event (break, slip); a thing answers with every rule whose tag it carries, in its tag
// order. The game carries the effects out (src/game/run.ts); this module only looks them up, so a new object, NPC or
// fixture gets its behaviour from its tags alone (NFR-03).
import type { NoiseKind } from './npc';

/** What the game knows how to do. puddle: a liquid puddle on the floor; empty: the container is empty now; open: the
 *  thing opens; dropContents: what is inside tips out; knockOut: a person is knocked out (S3). bank: the plane banks
 *  hard; autopilotOff: the autopilot lets go; breach: the hull opens (suction); pull: the suction drags the thing (S5). */
export const EFFECTS = ['puddle', 'empty', 'open', 'dropContents', 'knockOut', 'bank', 'autopilotOff', 'breach', 'pull',
  // S7 big events: let the animal out, blow the escape slide, land the plane, jump with a parachute, set an engine on fire.
  'release', 'deploySlide', 'emergencyLanding', 'escape', 'engineFire'] as const;
export type Effect = typeof EFFECTS[number];
/** Triggers that are not player verbs: something broke; someone slipped (S3); someone was knocked out; the plane
 *  lurched (a hard tilt or turbulence); the suction of a breach reaches it (S5). */
export const EVENTS = ['break', 'slip', 'knockedOut', 'lurch', 'suction', 'suckedOut'] as const;
export type RuleEvent = typeof EVENTS[number];

export interface Verb {
  id: string; name: string;
  /** Situation verbs are offered on the big button: the label (`{name}` = the target's name) and how interesting
   *  the verb is (the button picks the highest interest nearby, then the closest). */
  situation: { label: string; interest: number } | null;
}
export interface Rule { when: string; tag: string; effects: Effect[]; noise: NoiseKind | null }
export interface RulesConfig { verbs: Record<string, Verb>; rules: Rule[] }

/** Lookup built once: trigger → tag → rules (no allocation per query). */
export class RuleBook {
  private readonly table = new Map<string, Map<string, Rule[]>>();
  constructor(readonly cfg: RulesConfig) {
    for (const r of cfg.rules) {
      let byTag = this.table.get(r.when);
      if (!byTag) { byTag = new Map(); this.table.set(r.when, byTag); }
      const list = byTag.get(r.tag);
      if (list) list.push(r); else byTag.set(r.tag, [r]);
    }
  }
  /** Calls `each` for every rule of `trigger` on something with these tags; returns how many there were. */
  apply(trigger: string, tags: readonly string[], each: (r: Rule) => void): number {
    const byTag = this.table.get(trigger);
    if (!byTag) return 0;
    let n = 0;
    for (const t of tags) { const list = byTag.get(t); if (list) for (const r of list) { each(r); n++; } }
    return n;
  }
  /** True when `trigger` does anything to something with these tags. */
  applies(trigger: string, tags: readonly string[]): boolean {
    const byTag = this.table.get(trigger);
    if (!byTag) return false;
    for (const t of tags) if (byTag.has(t)) return true;
    return false;
  }
  /** The most interesting situation verb for these tags (null when none applies). */
  situationVerb(tags: readonly string[]): Verb | null {
    let best: Verb | null = null;
    for (const v of Object.values(this.cfg.verbs)) {
      if (v.situation && this.applies(v.id, tags) && (!best || v.situation.interest > best.situation!.interest)) best = v;
    }
    return best;
  }
}

/** The button label for a verb on a named target. */
export const situationLabel = (v: Verb, name: string): string => v.situation ? v.situation.label.replace('{name}', name) : v.name;
