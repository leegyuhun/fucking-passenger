// Data sanity without running the game: every data/*.json is an object with a non-empty status, holds only finite
// numbers, and keeps the product rules that live in data (AGENTS.md). Exact keys and ranges are checked by each
// table's loader in src/data/ (unit test tests/unit/data.test.ts), so this file stays small.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function checkData(dir = resolve('data')) {
  const tables = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const v = JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
    assert(v && typeof v === 'object' && !Array.isArray(v), `${f}: expected an object`);
    assert(typeof v.status === 'string' && v.status !== '', `${f}: status must be a non-empty string`);
    const walk = (x, path) => {
      if (typeof x === 'number') assert(Number.isFinite(x), `${f} ${path}: number must be finite`);
      else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
    };
    walk(v, f);
    tables[f.slice(0, -5)] = v;
  }
  // Product rules held in data.
  const cam = tables.camera, ctl = tables.controls, q = tables.quality;
  assert.deepEqual(cam?.defaults, { portrait: 'third', landscape: 'first' }, 'camera.defaults: portrait = 3rd person, landscape = 1st person (PRD 6.1)');
  assert(ctl?.minTouchPx >= 44, 'controls.minTouchPx: every touch target is at least 44 px (PRD 6.2)');
  assert.deepEqual(Object.keys(q?.levels ?? {}).sort(), ['high', 'low', 'mid'], 'quality: exactly three levels (PRD 12)');
  return Object.keys(tables).length;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.dirname, 'check_data.mjs')) {
  console.log(`Data checks passed (${checkData()} tables).`);
}
