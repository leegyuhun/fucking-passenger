// Module rules (run from the repository root; tests run it on a temporary copy with seeded violations).
//  - Layers: main.ts → game → data → sim; save is separate. sim and save are pure: they import only themselves, no
//    packages (no playcanvas), no JSON, and use no browser or nondeterministic globals, so they run in unit tests as is.
//  - data/*.json is imported only by its own loader src/data/<name>.ts, every data file has one, and every JSON parses.
//  - playcanvas is imported only by main.ts and src/game/.
//  - physics (src/physics/, ADR-002) wraps the physics engine: it imports sim and the engine package only, uses no
//    browser or nondeterministic globals (so unit tests run it in Node), and is imported by game.
//  - No circular imports.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(resolve(dir, e.name)) : e.name.endsWith('.ts') ? [resolve(dir, e.name)] : []));
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const stripStrings = (code) => code.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");
const PURE = new Set(['sim', 'save']);
// Modules that may import packages but must not touch browser or nondeterministic globals.
const NO_GLOBALS = new Set(['sim', 'save', 'physics']);
const PHYSICS_PACKAGE = '@dimforge/rapier3d-compat';
// An object key such as `{ window: … }` is not a global use, so a name followed by ':' is skipped.
const PURE_GLOBALS = ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'indexedDB', 'performance', 'Date', 'Math.random', 'import.meta', 'requestAnimationFrame', 'setTimeout', 'setInterval', 'fetch', 'globalThis'];
// owner → owners it must not import.
const FORBIDDEN = {
  sim: ['game', 'data', 'save', 'physics', 'main.ts'],
  save: ['game', 'data', 'sim', 'physics', 'main.ts'],
  data: ['game', 'save', 'physics', 'main.ts'],
  physics: ['game', 'data', 'save', 'main.ts'],
  game: ['main.ts'],
};
const KNOWN = new Set(['sim', 'save', 'data', 'physics', 'game', 'main.ts']);

export function checkDependencies(base = process.cwd()) {
  const root = resolve(base, 'src'), dataDir = resolve(base, 'data');
  const ownerOf = (file) => relative(root, file).split('/')[0];
  const graph = new Map(), loaders = new Map();
  for (const file of files(root)) {
    const name = relative(root, file), owner = ownerOf(file), code = stripComments(readFileSync(file, 'utf8')), deps = [];
    if (!KNOWN.has(owner)) throw new Error(`Unknown module ${owner} (${name}): add it to tools/check_dependencies.mjs with its layer rules`);
    if (NO_GLOBALS.has(owner)) for (const g of PURE_GLOBALS) if (new RegExp(`(^|[^\\w.])${g.replace('.', '\\.')}\\b(?!\\s*:)`).test(stripStrings(code))) throw new Error(`${owner} must stay ${PURE.has(owner) ? 'pure' : 'free of browser globals'}: ${name} references ${g}`);
    for (const m of code.matchAll(/(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      if (!spec.startsWith('.')) {
        if (PURE.has(owner) || owner === 'data') throw new Error(`${owner} must not import packages: ${name} imports ${spec}`);
        if (spec === 'playcanvas' && owner !== 'game' && owner !== 'main.ts') throw new Error(`playcanvas is imported only by main.ts and src/game/: ${name}`);
        if (spec === PHYSICS_PACKAGE && owner !== 'physics') throw new Error(`${PHYSICS_PACKAGE} is imported only by src/physics/: ${name}`);
        if (owner === 'physics' && spec !== PHYSICS_PACKAGE) throw new Error(`physics imports only ${PHYSICS_PACKAGE}: ${name} imports ${spec}`);
        continue;
      }
      if (spec.endsWith('.css')) { if (owner !== 'main.ts') throw new Error(`CSS is imported only by main.ts: ${name}`); continue; }
      if (spec.endsWith('.json')) {
        const target = resolve(dirname(file), spec);
        if (dirname(target) !== dataDir || !existsSync(target)) throw new Error(`JSON imports must name an existing data/*.json: ${name} imports ${spec}`);
        const table = basename(target, '.json');
        if (name !== `data/${table}.ts`) throw new Error(`data/${table}.json may be imported only by src/data/${table}.ts: ${name}`);
        loaders.set(table, name);
        continue;
      }
      const target = resolve(dirname(file), `${spec}.ts`);
      if (!existsSync(target)) throw new Error(`Unresolved import ${name} → ${spec}`);
      const dep = ownerOf(target);
      if (dep !== owner && FORBIDDEN[owner]?.includes(dep)) throw new Error(`${owner} must not import ${dep}: ${name} → ${spec}`);
      deps.push(target);
    }
    graph.set(file, deps);
  }
  const tables = existsSync(dataDir) ? readdirSync(dataDir).filter((f) => f.endsWith('.json')) : [];
  for (const f of tables) {
    const table = basename(f, '.json');
    try { JSON.parse(readFileSync(resolve(dataDir, f), 'utf8')); } catch (e) { throw new Error(`data/${f} is not valid JSON: ${e.message}`); }
    if (!loaders.has(table)) throw new Error(`data/${f} has no loader: add src/data/${table}.ts that validates it`);
  }
  const active = new Set(), done = new Set();
  const visit = (file, path) => {
    if (active.has(file)) throw new Error(`Circular import: ${[...path, file].map((f) => relative(root, f)).join(' → ')}`);
    if (done.has(file)) return;
    active.add(file);
    for (const d of graph.get(file) ?? []) visit(d, [...path, file]);
    active.delete(file); done.add(file);
  };
  for (const f of graph.keys()) visit(f, []);
  return { modules: graph.size, tables: tables.length };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.dirname, 'check_dependencies.mjs')) {
  const r = checkDependencies();
  console.log(`Dependency checks passed (${r.modules} modules, ${r.tables} data tables; layers, sim/save purity, data loaders, no cycles).`);
}
