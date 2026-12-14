// The checkers must catch what they promise: each case copies src/ and data/ to a temporary folder, seeds one
// violation and expects the error.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { checkDependencies } from './check_dependencies.mjs';
import { checkData } from './check_data.mjs';

const repo = resolve(import.meta.dirname, '..');
function withCopy(seed) {
  const dir = mkdtempSync(join(tmpdir(), 'fp-deps-'));
  try {
    cpSync(join(repo, 'src'), join(dir, 'src'), { recursive: true });
    cpSync(join(repo, 'data'), join(dir, 'data'), { recursive: true });
    seed(dir);
    return () => checkDependencies(dir);
  } finally { process.on('exit', () => rmSync(dir, { recursive: true, force: true })); }
}
const append = (dir, file, text) => writeFileSync(join(dir, file), readFileSync(join(dir, file), 'utf8') + text);

test('the real tree passes', () => { assert.ok(checkDependencies(repo).modules > 0); });
test('sim may not import playcanvas', () => { assert.throws(withCopy((d) => append(d, 'src/sim/geom.ts', "\nimport { Vec3 as V } from 'playcanvas';\nexport type X = V;\n")), /sim must not import packages/); });
test('sim may not use nondeterministic globals', () => { assert.throws(withCopy((d) => append(d, 'src/sim/geom.ts', '\nexport const r = () => Math.random();\n')), /sim must stay pure.*Math\.random/); });
test('sim may not use browser globals', () => { assert.throws(withCopy((d) => append(d, 'src/sim/geom.ts', '\nexport const w = () => window.innerWidth;\n')), /sim must stay pure.*window/); });
test('save may not import sim', () => { assert.throws(withCopy((d) => append(d, 'src/save/schema.ts', "\nimport { clamp } from '../sim/geom';\nexport const c = clamp;\n")), /save must not import sim/); });
test('sim may not import game', () => { assert.throws(withCopy((d) => append(d, 'src/sim/geom.ts', "\nimport { HUD_TEXT } from '../game/hud';\nexport const h = HUD_TEXT;\n")), /sim must not import game/); });
test('physics may not use browser globals', () => { assert.throws(withCopy((d) => append(d, 'src/physics/world.ts', '\nexport const w = () => window.innerWidth;\n')), /physics must stay free of browser globals.*window/); });
test('physics may not import game or playcanvas', () => {
  assert.throws(withCopy((d) => append(d, 'src/physics/world.ts', "\nimport { HUD_TEXT } from '../game/hud';\nexport const h = HUD_TEXT;\n")), /physics must not import game/);
  assert.throws(withCopy((d) => append(d, 'src/physics/world.ts', "\nimport { Vec3 as V } from 'playcanvas';\nexport type X = V;\n")), /playcanvas is imported only by/);
});
test('the physics engine only through src/physics', () => { assert.throws(withCopy((d) => append(d, 'src/game/hud.ts', "\nimport R from '@dimforge/rapier3d-compat';\nexport const r = R;\n")), /imported only by src\/physics/); });
test('JSON only through its own loader', () => { assert.throws(withCopy((d) => append(d, 'src/game/run.ts', "\nimport rawCabin from '../../data/cabin.json';\nexport const rc = rawCabin;\n")), /may be imported only by src\/data\/cabin\.ts/); });
test('every data table needs a loader', () => { assert.throws(withCopy((d) => writeFileSync(join(d, 'data/verbs.json'), '{"status":"PROVISIONAL"}')), /data\/verbs\.json has no loader/); });
test('circular imports are refused', () => {
  assert.throws(withCopy((d) => { writeFileSync(join(d, 'src/sim/a.ts'), "import { b } from './b';\nexport const a = () => b;\n"); writeFileSync(join(d, 'src/sim/b.ts'), "import { a } from './a';\nexport const b = () => a;\n"); }), /Circular import/);
});
test('data checker keeps the product rules', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fp-data-'));
  cpSync(join(repo, 'data'), dir, { recursive: true });
  assert.ok(checkData(dir) > 0);
  const cam = JSON.parse(readFileSync(join(dir, 'camera.json'), 'utf8')); cam.defaults.portrait = 'first';
  writeFileSync(join(dir, 'camera.json'), JSON.stringify(cam));
  assert.throws(() => checkData(dir), /portrait = 3rd person/);
  rmSync(dir, { recursive: true, force: true });
});
