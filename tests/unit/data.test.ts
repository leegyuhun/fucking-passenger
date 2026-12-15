// Every data table goes through its loader's strict validation (exact keys, ranges); bad tables are refused.
import { describe, expect, it } from 'vitest';
import { validateCabin } from '../../src/data/cabin';
import { validateCamera } from '../../src/data/camera';
import { validateCharacter } from '../../src/data/character';
import { validateControls } from '../../src/data/controls';
import { validateInput } from '../../src/data/input';
import { validateInteraction } from '../../src/data/interaction';
import { validateMovement } from '../../src/data/movement';
import { validateNpcs } from '../../src/data/npcs';
import { validateObjects } from '../../src/data/objects';
import { validatePhysics } from '../../src/data/physics';
import { validateQuality } from '../../src/data/quality';
import { validateTags } from '../../src/data/tags';
import { validateTutorial } from '../../src/data/tutorial';
import { validateRules } from '../../src/data/rules';
import { validateLiquids } from '../../src/data/liquids';
import { validateBins } from '../../src/data/bins';
import { validateScoring } from '../../src/data/scoring';
import { validateFlight } from '../../src/data/flight';
import { validateFixtures } from '../../src/data/fixtures';
import { validateSuppression } from '../../src/data/suppression';
import { validateRound } from '../../src/data/round';
import { validateStart } from '../../src/data/start';
import { validateMissions } from '../../src/data/missions';
import { validateEvents } from '../../src/data/events';

const VALIDATORS: Record<string, (v: unknown) => unknown> = {
  cabin: validateCabin, camera: validateCamera, character: validateCharacter, npcs: validateNpcs, controls: validateControls, input: validateInput, interaction: validateInteraction, movement: validateMovement,
  objects: validateObjects, physics: validatePhysics, quality: validateQuality, tags: validateTags, tutorial: validateTutorial,
  rules: validateRules, liquids: validateLiquids, bins: validateBins, scoring: validateScoring, flight: validateFlight, fixtures: validateFixtures, suppression: validateSuppression, round: validateRound, start: validateStart, missions: validateMissions, events: validateEvents,
};
const RAW = import.meta.glob('../../data/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const TABLES = Object.fromEntries(Object.entries(RAW).map(([path, text]) => [path.slice(path.lastIndexOf('/') + 1, -5), text]));
const read = (name: string) => JSON.parse(TABLES[name]);

describe('data tables', () => {
  it('every data/*.json has a validator here and passes it', () => {
    const files = Object.keys(TABLES).sort();
    expect(files).toEqual(Object.keys(VALIDATORS).sort());
    for (const f of files) expect(() => VALIDATORS[f](read(f)), f).not.toThrow();
  });
  for (const name of Object.keys(VALIDATORS)) {
    it(`${name}: unknown fields, missing fields and an empty status are refused`, () => {
      const good = read(name), v = VALIDATORS[name];
      expect(() => v({ ...good, extra: 1 })).toThrow(/unknown field/);
      const { status: _s, ...noStatus } = good; void _s;
      expect(() => v(noStatus)).toThrow(/missing field/);
      expect(() => v({ ...good, status: '' })).toThrow(/status/);
      expect(() => v([])).toThrow(/expected object/);
    });
  }
  it('out-of-range numbers are refused', () => {
    expect(() => validateMovement({ ...read('movement'), runSpeed: -1 })).toThrow(/runSpeed/);
    expect(() => validateMovement({ ...read('movement'), walkSpeed: 5, runSpeed: 4 })).toThrow(/runSpeed/);
    expect(() => validateControls({ ...read('controls'), minTouchPx: 30 })).toThrow(/minTouchPx/);
    expect(() => validateCabin({ ...read('cabin'), rows: 2.5 })).toThrow(/integer/);
    expect(() => validateCabin({ ...read('cabin'), seatPitch: 0.5 })).toThrow(/overlap/);
    const cam = read('camera'); cam.firstPerson.fovDefault = 75;
    expect(() => validateCamera(cam)).toThrow(/fovDefault/);
    const q = read('quality'); q.default = 'ultra';
    expect(() => validateQuality(q)).toThrow(/default/);
    const q2 = read('quality'); q2.levels.high.debrisMax = read('physics').piecePool + 1;
    expect(() => validateQuality(q2)).toThrow(/debrisMax/);
    const q3 = read('quality'); q3.levels.mid.shadowSize = 700;
    expect(() => validateQuality(q3)).toThrow(/shadowSize/);
    const q4 = read('quality'); q4.levels.low.postFx = 'yes';
    expect(() => validateQuality(q4)).toThrow(/postFx/);
    const cam4 = read('camera'); cam4.thirdPerson.peopleClearance = -1;
    expect(() => validateCamera(cam4)).toThrow(/peopleClearance/);
    const cam3 = read('camera'); cam3.thirdPerson.peopleNearFade = 9;
    expect(() => validateCamera(cam3)).toThrow(/peopleNearFade/);
    const cam2 = read('camera'); cam2.thirdPerson.nearFade = 5;
    expect(() => validateCamera(cam2)).toThrow(/nearFade/);
    expect(() => validateControls({ ...read('controls'), minBottomInsetPx: -1 })).toThrow(/minBottomInsetPx/);
    const it = read('interaction'); it.throw.speed.heavy = 20;
    expect(() => validateInteraction(it)).toThrow(/light >= normal >= heavy/);
    const t = read('tags'); t.tags.push({ id: 'loose', name: '중복' });
    expect(() => validateTags(t)).toThrow(/duplicate/);
    expect(() => validatePhysics({ ...read('physics'), stepHz: 10 })).toThrow(/stepHz/);
  });
  it('character and passenger tables keep their rules', () => {
    const c = read('character'); c.massShare.torso = 0.6;
    expect(() => validateCharacter(c)).toThrow(/add up to 1/);
    const c2 = read('character'); c2.player.shirt = 'orange';
    expect(() => validateCharacter(c2)).toThrow(/#rrggbb/);
    const c3 = read('character'); c3.player.model = 'character-ghost';
    expect(() => validateCharacter(c3)).toThrow(/model/);
    const c4 = read('character'); c4.animation.runFrom = c4.animation.walkSpeed;
    expect(() => validateCharacter(c4)).toThrow(/walkSpeed < runFrom/);
    const n = read('npcs'); n.placements.push({ type: 'ghost', look: 0, row: 0, side: 'left', seat: 2 });
    expect(() => validateNpcs(n)).toThrow(/unknown passenger type/);
    const n2 = read('npcs'); n2.placements.push({ ...n2.placements[0] });
    expect(() => validateNpcs(n2)).toThrow(/already taken/);
    const o = read('objects').placements.find((p: { spot: string }) => p.spot === 'seat');
    const n3 = read('npcs'); n3.placements.push({ type: 'ordinary', look: 0, row: o.row, side: o.side, seat: o.seat });
    expect(() => validateNpcs(n3)).toThrow(/already taken/);
    const n4 = read('npcs'); n4.placements[0].look = n4.looks.length;
    expect(() => validateNpcs(n4)).toThrow(/look/);
    const n5 = read('npcs'); n5.types.ordinary.panicAt = 0.1;
    expect(() => validateNpcs(n5)).toThrow(/panicAt/);
    const n6 = read('npcs'); delete n6.noise.amount.land;
    expect(() => validateNpcs(n6)).toThrow(/land/);
  });
  it('rules, liquids, bins and liquid objects keep their rules', () => {
    const r = read('rules'); r.rules.push({ when: 'lick', tag: 'liquid', effects: ['puddle'], noise: null });
    expect(() => validateRules(r)).toThrow(/unknown verb or event/);
    const r2 = read('rules'); r2.rules[0].tag = 'sticky';
    expect(() => validateRules(r2)).toThrow(/unknown tag/);
    const r3 = read('rules'); r3.rules[0].effects = ['explode'];
    expect(() => validateRules(r3)).toThrow(/unknown effect/);
    const r4 = read('rules'); r4.rules.push({ ...r4.rules[0] });
    expect(() => validateRules(r4)).toThrow(/appears twice/);
    const r5 = read('rules'); r5.rules = r5.rules.filter((x: { when: string }) => x.when !== 'open');
    expect(() => validateRules(r5)).toThrow(/situation verb without any rule/);
    const r6 = read('rules'); r6.verbs.spill.situation.label = '쏟기';
    expect(() => validateRules(r6)).toThrow(/\{name\}/);
    const r7 = read('rules'); r7.rules[0].noise = 'boom';
    expect(() => validateRules(r7)).toThrow(/unknown noise/);
    expect(() => validateLiquids({ ...read('liquids'), drySeconds: 100 })).toThrow(/drySeconds/);
    expect(() => validateBins({ ...read('bins'), tags: ['shelf'] })).toThrow(/unknown tag/);
    const o = read('objects'); o.types.coffeePot.liquid = null;
    expect(() => validateObjects(o)).toThrow(/liquid spec exactly when/);
    const o2 = read('objects'); o2.types.coffeePot.liquid.contentsPart = 99;
    expect(() => validateObjects(o2)).toThrow(/contentsPart/);
    const n = read('npcs'); n.types.ordinary.tags = ['ghost'];
    expect(() => validateNpcs(n)).toThrow(/unknown tag/);
  });
  it('scoring keeps its rules', () => {
    const a = read('scoring'); a.comboLevels[2].at = 2;
    expect(() => validateScoring(a)).toThrow(/rising/);
    const b = read('scoring'); b.comboLevels[0].at = 2;
    expect(() => validateScoring(b)).toThrow(/starts at 1/);
    const c = read('scoring'); c.slowMo.replaySeconds = 10;
    expect(() => validateScoring(c)).toThrow(/replay buffer/);
    const d = read('scoring'); delete d.events.slip;
    expect(() => validateScoring(d)).toThrow(/slip/);
    const e = read('scoring'); e.indirectLabel = '간접';
    expect(() => validateScoring(e)).toThrow(/\{n\}/);
  });
  it('flight, fixtures, zone placements and pilots keep their rules (S5)', () => {
    const a = read('flight'); a.drift.rollDegMin = 50;
    expect(() => validateFlight(a)).toThrow(/rollDegMin/);
    const b = read('flight'); b.breach.exitRadius = 9;
    expect(() => validateFlight(b)).toThrow(/exitRadius/);
    const c = read('fixtures'); c.types.window.tags = ['nope'];
    expect(() => validateFixtures(c)).toThrow(/unknown tag/);
    const d = read('fixtures'); delete d.types.yoke;
    expect(() => validateFixtures(d)).toThrow(/yoke/);
    const e = read('objects'); e.zonePlacements[0].zone = 'wing';
    expect(() => validateObjects(e)).toThrow(/zone/);
    const f = read('npcs'); f.pilots[1].seat = 0;
    expect(() => validateNpcs(f)).toThrow(/already taken/);
    const g = read('npcs'); g.pilots[0].type = 'ordinary';
    expect(() => validateNpcs(g)).toThrow(/pilot tag/);
    const h = read('cabin'); h.doorHeight = 2.6;
    expect(() => validateCabin(h)).toThrow(/doorHeight/);
  });
  it('suppression, round and staff keep their rules (S6)', () => {
    const a = read('suppression'); a.stages[3].at = 0.9;
    expect(() => validateSuppression(a)).toThrow(/last stage/);
    const b = read('suppression'); b.stages[1].at = 0.1;
    expect(() => validateSuppression(b)).toThrow(/rising/);
    const c = read('suppression'); delete c.rise.tilt;
    expect(() => validateSuppression(c)).toThrow(/tilt/);
    const d = read('round'); d.warnSeconds = 400;
    expect(() => validateRound(d)).toThrow(/warnSeconds/);
    const e = read('npcs'); e.staff[0].type = 'ordinary';
    expect(() => validateNpcs(e)).toThrow(/does not stand/);
  });
  it('start, missions, events, cages and exits keep their rules (S7)', () => {
    const a = read('start'); a.time[0].mix = { security: 1 };
    expect(() => validateStart(a)).toThrow(/not a seated passenger type/);
    const b = read('missions'); b.missions[1].id = b.missions[0].id;
    expect(() => validateMissions(b)).toThrow(/duplicate/);
    const c = read('missions'); c.missions[0].stat = 'nope';
    expect(() => validateMissions(c)).toThrow(/stat/);
    const d = read('events'); d.events.parachute.seconds = 0;
    expect(() => validateEvents(d)).toThrow(/cinematic/);
    const e = read('objects'); e.types.petCage.release.animal = 'bottle';
    expect(() => validateObjects(e)).toThrow(/loose animal/);
    const f = read('objects'); f.types.petCage.release = null;
    expect(() => validateObjects(f)).toThrow(/cage tag/);
    const g = read('cabin'); g.exitRow = g.rows;
    expect(() => validateCabin(g)).toThrow(/exitRow/);
  });
});
