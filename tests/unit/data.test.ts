// Every data table goes through its loader's strict validation (exact keys, ranges); bad tables are refused.
import { describe, expect, it } from 'vitest';
import { validateCabin } from '../../src/data/cabin';
import { validateCamera } from '../../src/data/camera';
import { validateControls } from '../../src/data/controls';
import { validateInput } from '../../src/data/input';
import { validateMovement } from '../../src/data/movement';
import { validateQuality } from '../../src/data/quality';
import { validateTutorial } from '../../src/data/tutorial';

const VALIDATORS: Record<string, (v: unknown) => unknown> = {
  cabin: validateCabin, camera: validateCamera, controls: validateControls, input: validateInput, movement: validateMovement, quality: validateQuality, tutorial: validateTutorial,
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
  });
});
