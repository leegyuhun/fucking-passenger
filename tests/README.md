# Tests

| Where | Runs with | Covers |
|---|---|---|
| `tests/unit/*.test.ts` | `npm test` (part of `npm run check`) | pure modules: camera (view defaults, look, poses, wall pull, see-through, fades), movement (camera-relative input, collisions, jumping, seats), input (stick, keys, presses, reset), layout (44 px, safe area, no overlap, both orientations), cabin, data loaders (every table, bad tables refused), save (v1, fixtures, newer/corrupt, restart), guide flow |
| `tools/*.test.mjs` | `npm run check:tools` (part of `npm run check`) | the dependency/purity and data checkers catch seeded violations |
| `tests/browser/smoke.mjs` | `npm run test:browser` | the built game in headless Chromium (SwiftShader, emulated touch): first-start view per orientation, stick walk, look drag, view button, rotation keeps the game running, wall pull, saved view after reload, settings and restart, desktop WASD/V/Space, blur releases keys. Screenshots: `docs/sprints/sprint-000/evidence/` (git-ignored). Not device or performance evidence. |
| `tests/fixtures/save/` | used by `save.test.ts` | old-version saves exactly as written; never edited after their version shipped |
