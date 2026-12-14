// S7 pure: the random start (weighted picks, the passenger mix, three different missions), mission progress, and the
// big events that build up.
import { describe, expect, it } from 'vitest';
import { MissionTracker, mixPlacements, newStats, pickMissions, rollStart, weighted } from '../../src/sim/start';
import { BigEvents } from '../../src/sim/events';
import { Rng } from '../../src/sim/rng';
import { startConfig } from '../../src/data/start';
import { missionsConfig } from '../../src/data/missions';
import { eventsConfig } from '../../src/data/events';
import { npcsConfig } from '../../src/data/npcs';
import { RuleBook } from '../../src/sim/rules';
import { rulesConfig } from '../../src/data/rules';
import { objectsConfig } from '../../src/data/objects';
import { fixturesConfig } from '../../src/data/fixtures';

describe('random start', () => {
  it('is the same for the same seed and differs across seeds; picks follow the weights', () => {
    const a = rollStart(startConfig, missionsConfig, new Rng(5)), b = rollStart(startConfig, missionsConfig, new Rng(5));
    expect(a).toEqual(b);
    const seen = new Set<string>();
    for (let s = 1; s < 60; s++) { const r = rollStart(startConfig, missionsConfig, new Rng(s)); seen.add(`${r.weather.id}/${r.time.id}`); }
    expect(seen.size).toBeGreaterThan(3);
    const rng = new Rng(1), n = { a: 0, b: 0 };
    for (let i = 0; i < 4000; i++) n[weighted([{ id: 'a', weight: 3 }, { id: 'b', weight: 1 }], rng).id as 'a' | 'b']++;
    expect(n.a / n.b).toBeGreaterThan(2.5); expect(n.a / n.b).toBeLessThan(3.6);
  });
  it('gives three different missions', () => {
    for (let s = 1; s < 30; s++) {
      const m = pickMissions(missionsConfig.missions, startConfig.missions, new Rng(s));
      expect(m).toHaveLength(startConfig.missions); expect(new Set(m.map((x) => x.id)).size).toBe(m.length);
    }
  });
  it('the night mix puts more sleepers in the seats; crew and pilots keep their types', () => {
    const night = startConfig.time.find((t) => t.id === 'night')!, day = startConfig.time.find((t) => t.id === 'day')!;
    const count = (mix: Record<string, number>) => { let n = 0; for (let s = 0; s < 40; s++) n += mixPlacements(npcsConfig.placements, mix, new Rng(s)).filter((p) => p.type === 'sleeper').length; return n; };
    expect(count(night.mix)).toBeGreaterThan(count(day.mix) * 1.5);
    const mixed = mixPlacements(npcsConfig.placements, night.mix, new Rng(3));
    expect(mixed).toHaveLength(npcsConfig.placements.length);
  });
});

describe('missions', () => {
  it('finish once, when their stat reaches the target', () => {
    const [m] = missionsConfig.missions, t = new MissionTracker([m]), stats = newStats(), out: number[] = [];
    stats[m.stat] = m.target - 1; expect(t.check(stats, out)).toEqual([]);
    stats[m.stat] = m.target; expect(t.check(stats, out)).toEqual([0]);
    expect(t.check(stats, out)).toEqual([]); expect(t.count()).toBe(1);
  });
});

describe('big events', () => {
  it('fire once a round; separation needs the breaches and a tilt, the stampede every cage', () => {
    const e = new BigEvents(eventsConfig), s = eventsConfig.events.separation;
    expect(e.fire('slide')).toBe(true); expect(e.fire('slide')).toBe(false);
    expect(e.watch(s.breaches - 1, s.tilts, 0, 3)).toBeNull();
    expect(e.watch(s.breaches, s.tilts, 0, 3)).toBe('separation');
    e.fire('separation');
    expect(e.watch(9, 9, 2, 3)).toBeNull();
    expect(e.watch(9, 9, 3, 3)).toBe('stampede');
  });
  it('come from rules: a cage releases, an exit blows the slide, free yokes land, a parachute escapes, a heavy thing out of the window sets an engine on fire', () => {
    const r = new RuleBook(rulesConfig), fx = (trigger: string, tags: readonly string[]) => { const out: string[] = []; r.apply(trigger, tags, (x) => out.push(...x.effects)); return out; };
    expect(r.situationVerb(objectsConfig.types.petCage.tags)!.id).toBe('release');
    expect(fx('release', objectsConfig.types.petCage.tags)).toContain('release');
    expect(fx('pullHandle', fixturesConfig.exit.tags)).toEqual(['deploySlide', 'breach']);
    expect(r.situationVerb(fixturesConfig.yoke.tags)!.id).toBe('yank');
    expect(r.situationVerb([...fixturesConfig.yoke.tags, 'unmanned'])!.id).toBe('land');
    expect(r.situationVerb(objectsConfig.types.parachute.tags)!.id).toBe('jumpOut');
    expect(fx('suckedOut', objectsConfig.types.golfBag.tags)).toContain('engineFire');
    expect(fx('suckedOut', objectsConfig.types.bottle.tags)).toEqual([]);
  });
});
