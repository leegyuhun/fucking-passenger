# ADR-002: Physics engine — Rapier (`@dimforge/rapier3d-compat` 0.19.3)

- Status: accepted (S1, 2026-12-14). The user agreed to Rapier before implementation ("응 시작해줘").
- Context: PRD 12 says "PlayCanvas built-in physics (ammo.js) first, Rapier if performance or stability falls short;
  decide in S1 and record it". S1 needs rigid bodies for loose objects, throws, impacts strong enough to break things and
  pre-split debris; S2 needs ragdoll joints; S4 needs a replay of the last seconds; NFR-04 wants the logic unit-tested.
- Options reviewed:
  - **ammo.js (PlayCanvas `rigidbody` / `collision` components).** Plus: components ready in the engine. Minus: no
    maintained npm package (npm `ammo.js` 0.0.10, 2022); PlayCanvas loads separately vendored wasm files we would copy by
    hand and could not pin through npm; Bullet 2.82 port with manual `Ammo.destroy` memory handling; the PlayCanvas
    `joint` component is experimental; physics tests would need the engine or a browser.
  - **Rapier.** Plus: maintained, one npm package pinned exactly; runs in Node, so the physics world is unit-tested
    (`tests/unit/physics.test.ts`); deterministic; kinematic bodies for the held object and the player capsule; CCD for
    fast throws; joints for S2 ragdolls; world snapshots for S4 replays. Minus: we copy body poses to entities ourselves
    (a few lines in `src/game/objects-view.ts`), and the wasm adds to the bundle.
- Decision:
  - Rapier through `@dimforge/rapier3d-compat`, pinned to **0.19.3**. 0.20 and 0.21 grew the wasm to 3 MB (soft
    bodies, which we do not use); with 0.21 the game bundle was 2.17 MB gzip, with 0.19.3 it is 1.35 MB (S0: 0.5 MB).
    Upgrade only when a needed feature arrives, and measure the bundle when doing so.
  - All engine calls live in `src/physics/` (`tools/check_dependencies.mjs`: only physics imports the package; physics
    imports sim only; no browser globals). Decisions (what breaks, how fast a throw flies, where debris goes) are pure
    functions in `src/sim/` (`interact.ts`, `debris.ts`) with numbers in `data/physics.json` and `data/interaction.json`.
  - The player's own walking stays the play-checked pure movement (`src/sim/movement.ts`); a kinematic capsule follows
    it in the physics world so the player shoves loose things aside.
  - Breaking (FR-06): a breakable breaks when its velocity changes by its `break.speed` in one step, apart from gravity
    (a hit, a hard throw into something, a long fall); pre-split pieces come from a fixed pool (NFR-02).
- Consequences: the wasm is embedded as base64 in the JS (compat build). If load time matters (S8 trial build), load the
  wasm as a separate file (the non-compat build) or split the bundle; that does not change the physics code.
