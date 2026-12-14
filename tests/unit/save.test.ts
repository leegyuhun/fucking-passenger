// AGENTS.md save rules: versioned structure, migration chain, old-version fixtures, newer versions never overwritten.
// Also the settings menu's "처음부터 하기" (restart deletes only this channel's save, once, before it is opened).
import { describe, expect, it } from 'vitest';
import { SAVE_VERSION, checkV1, defaultSave, parseSave, serializeSave } from '../../src/save/schema';
import { corruptKey, openSave, requestRestart, rememberTutorial, restartKey, saveKey, tutorialKey, tutorialSeen, writeSave, type KeyValueStore } from '../../src/game/save-store';

const FIXTURES = import.meta.glob('../fixtures/save/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const fixture = (f: string) => { const t = FIXTURES[`../fixtures/save/${f}`]; if (t === undefined) throw new Error(`no fixture ${f}`); return t; };
class Memory implements KeyValueStore {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}
const defaults = () => defaultSave('mid', 80);

describe('save schema', () => {
  it('is at version 1 and the default save is valid', () => {
    expect(SAVE_VERSION).toBe(1);
    expect(checkV1(defaults() as unknown as Record<string, unknown>)).toBe(null);
    expect(defaults().prefs.view).toBe(null); // the first start picks it from the orientation
  });
  it('round-trips', () => {
    const s = defaults(); s.prefs.view = 'third'; s.prefs.fovDeg = 90;
    const r = parseSave(serializeSave(s));
    expect(r).toEqual({ status: 'loaded', save: s, from: 1 });
  });
  it('loads every v1 fixture', () => {
    for (const f of ['v1-first-start.json', 'v1-chosen.json']) {
      const r = parseSave(fixture(f));
      expect(r.status, f).toBe('loaded');
    }
    const r = parseSave(fixture('v1-chosen.json'));
    if (r.status !== 'loaded') throw new Error('expected loaded');
    expect(r.save.prefs).toEqual({ view: 'first', quality: 'high', fovDeg: 90, shake: false });
  });
  it('refuses a save from a newer build', () => {
    expect(parseSave(fixture('newer-v2.json'))).toEqual({ status: 'newer', version: 2 });
  });
  it('reports broken saves as corrupt', () => {
    expect(parseSave('{').status).toBe('corrupt');
    expect(parseSave('[]').status).toBe('corrupt');
    expect(parseSave('{"schemaVersion":0}').status).toBe('corrupt');
    expect(parseSave('{"schemaVersion":1,"prefs":{"view":"top","quality":"mid","fovDeg":80,"shake":true}}').status).toBe('corrupt');
    expect(parseSave('{"schemaVersion":1,"prefs":{"view":null,"quality":"mid","fovDeg":80,"shake":true},"x":1}').status).toBe('corrupt');
    expect(parseSave('{"schemaVersion":1,"prefs":{"view":null,"quality":"mid","fovDeg":500,"shake":true}}').status).toBe('corrupt');
  });
});

describe('save store', () => {
  it('a first start is new and writable; a written save loads next time', () => {
    const m = new Memory(), o = openSave(m, 'dev', defaults);
    expect(o.status).toBe('new'); expect(o.writable).toBe(true);
    o.save.prefs.view = 'first';
    expect(writeSave(m, 'dev', o)).toBe(true);
    const again = openSave(m, 'dev', defaults);
    expect(again.status).toBe('loaded'); expect(again.save.prefs.view).toBe('first');
  });
  it('a newer save is left untouched and this session never writes', () => {
    const m = new Memory(); m.setItem(saveKey('release'), fixture('newer-v2.json'));
    const o = openSave(m, 'release', defaults);
    expect(o.status).toBe('newer'); expect(o.writable).toBe(false);
    expect(writeSave(m, 'release', o)).toBe(false);
    expect(m.getItem(saveKey('release'))).toBe(fixture('newer-v2.json'));
  });
  it('a corrupt save is kept aside and play starts fresh', () => {
    const m = new Memory(); m.setItem(saveKey('dev'), '{broken');
    const o = openSave(m, 'dev', defaults);
    expect(o.status).toBe('corrupt'); expect(o.save).toEqual(defaults());
    expect(m.getItem(corruptKey('dev'))).toBe('{broken');
  });
  it('no storage: defaults, nothing written', () => {
    const o = openSave(null, 'dev', defaults);
    expect(o.status).toBe('nostorage'); expect(writeSave(null, 'dev', o)).toBe(false);
    expect(requestRestart(null, 'dev')).toBe(false);
  });
});

describe('"처음부터 하기" restart (AGENTS.md standard feature)', () => {
  it('deletes only this channel\'s save and guide flag, before opening, exactly once', () => {
    const m = new Memory();
    const chosen = fixture('v1-chosen.json');
    m.setItem(saveKey('dev'), chosen); m.setItem(saveKey('release'), chosen);
    rememberTutorial(m, 'dev'); rememberTutorial(m, 'release');
    expect(requestRestart(m, 'dev')).toBe(true);
    const o = openSave(m, 'dev', defaults);
    expect(o.status).toBe('restarted'); expect(o.save).toEqual(defaults());
    expect(m.getItem(restartKey('dev'))).toBe(null);
    expect(tutorialSeen(m, 'dev')).toBe(false);
    expect(m.getItem(tutorialKey('release'))).toBe('done'); expect(m.getItem(saveKey('release'))).toBe(chosen); // other channel untouched
    writeSave(m, 'dev', o);
    expect(openSave(m, 'dev', defaults).status).toBe('loaded'); // the flag is gone: the next boot deletes nothing
  });
});
