# Modules and the data pattern

## Layers

```
main.ts ──▶ game ──▶ data ──▶ sim
              │                ▲
              ├──▶ physics ────┤
              ├────────────────┘
              └──▶ save
```

| Module | What it holds | May import | Rules |
|---|---|---|---|
| `src/sim/` | pure game logic: movement, camera, input state, layout, cabin layout, guide flow, quality levels; later the rules engine, scoring, combo, suppression gauge | `src/sim/` only | **pure**: no packages (no playcanvas), no JSON, no `window`/`document`/`navigator`/storage/`performance`/`Date`/`Math.random`/`import.meta`/timers/`globalThis` — time and randomness are passed in. Runs in unit tests as is (NFR-04). |
| `src/save/` | save schema, versions, migrations | `src/save/` only | **pure**, same as sim. Storage access is in `src/game/save-store.ts`. |
| `src/data/` | one loader per data table | `src/sim/` (types), its own JSON | No packages. `data/<name>.json` is imported only by `src/data/<name>.ts`. |
| `src/physics/` | the physics world (Rapier, ADR-002): static cabin, object bodies, player capsule, debris pool | `src/sim/`, `@dimforge/rapier3d-compat` | The only place that imports the physics package. No browser or nondeterministic globals, so unit tests run it in Node. Decisions stay in sim (pure); physics applies them. |
| `src/game/` | PlayCanvas scene, DOM HUD, DOM input, settings menu, guide card, storage, the frame loop | sim, data, save, physics, playcanvas | The only place (with `main.ts`) that imports playcanvas. |
| `src/main.ts` | boot | game, playcanvas, CSS | |

`tools/check_dependencies.mjs` (part of `npm run check`) enforces the table, purity, loaders, "every data table has a
loader" and no circular imports; `tools/check_dependencies.test.mjs` proves each rule fails when violated. A new top-level
module under `src/` must be added to the checker with its rules first.

## The data pattern

Every tunable number and every game table is a JSON file in `data/` with a strict loader:

1. `data/<name>.json` — an object with a `status` (`PROVISIONAL` until a play check approves the values, then `APPROVED`).
2. `src/data/<name>.ts` — `validate<Name>(raw: unknown): <Type>` using the helpers in `src/data/check.ts`: exact keys
   (unknown or missing fields throw), number ranges, enums, cross-field rules and references to other tables; then
   `export const <name>Config = validate<Name>(raw)`. The type it returns is declared in `src/sim/` next to the logic
   that uses it.
3. `tests/unit/data.test.ts` — the table is listed in `VALIDATORS`; the test checks that every `data/*.json` has a
   validator, passes it, and that unknown fields, missing fields and an empty status are refused. Add specific bad cases
   for the table's own rules.
4. `tools/check_data.mjs` — keeps product rules that live in data (for example the view defaults and the 44 px touch
   minimum) and checks every number is finite.

Tables so far: `cabin`, `camera`, `controls`, `input`, `movement`, `quality`, `tutorial` (S0); `tags`, `objects`,
`interaction`, `physics` (S1); `character`, `npcs` (S2); `rules` (verbs and `trigger + tag → effects`), `liquids`,
`bins` (S3; `tags` grew to the PRD 3.2 list plus `container` and `person`); `scoring` (S4: points per event, combo
levels, indirect multipliers, slow-motion and replay timing); `flight`, `fixtures` (S5; `cabin` gained the zones,
`objects` the `zonePlacements`, `npcs` the cockpit `pilots`); `suppression`, `round` (S6; `npcs` gained the crew and
security `staff` and each type's `stands`, `chaseFrom`, `chaseSpeed`); `start`, `missions`, `events` (S7; `objects`
types gained `release` for cages, `cabin` the `exitRow`, `fixtures` the exit). `objects` checks its tags against `tags`,
its liquid specs against the `liquid` tag and its placements against `cabin`; `quality` (S8: each level's `viewDistance`) checks its debris counts
against `physics.piecePool`; `npcs` checks its placements against `cabin`, its looks and the seats `objects` already
uses, and its tags against `tags`; `character` checks the mass shares add up; `rules` checks every trigger (a verb or
an event), tag, effect and noise exists, no pair twice, and every situation verb has a rule; `bins` checks its tags.

Planned tables (PRD 3–7, created by the Sprint that first needs them): more `objects` (S5), more `npcs` types (S6), `systems` (S5), `start_conditions`, `missions`, `big_events` (S7),
`scoring` (S4), `suppression` (S6). Each one follows the four steps above, and its loader checks references across
tables (a rule names an existing verb and tag, an object's tags exist, a mission names existing verbs/objects). With
that in place a new object, NPC, mission or event works by adding data only (NFR-03).

## Files

| File | Role |
|---|---|
| `src/sim/geom.ts` | boxes, segment/box hits, circle push-out, angles |
| `src/sim/cabin.ts` | the economy section as boxes with solid / camera-blocking / fading flags; bin shelves and one door per row and side |
| `src/sim/movement.ts` | camera-relative walking, running, jumping, sliding, landing on seats |
| `src/sim/camera.ts` | view defaults, look, 1st/3rd person poses, wall pull, see-through marking, fades |
| `src/sim/input.ts` | floating stick, keys, presses, look drag, reset |
| `src/sim/layout.ts` | portrait / landscape control layout |
| `src/sim/tutorial.ts` | guide steps and card flow |
| `src/sim/quality.ts` | three quality levels (pixel ratio, shadows and their map size, SSAO + MSAA, debris time and count, view distance) |
| `src/sim/objects.ts` | tags, object types (parts, collider, break pieces), placements on seats / floor / aisle (S1) |
| `src/sim/interact.ts` | grab / hit target pick, throw velocity and arc preview, punch impulse, break test, hold point, arm swing (S1) |
| `src/sim/debris.ts` | physics settings type, debris piece slot, scale over life, burst velocity (S1) |
| `src/sim/character.ts` | the 2.5-head character: part sizes and masses, pose → six part transforms, ragdoll joints, walk / seat / panic poses, get-up blend (S2); looks (model, width, hat, shirt) and animation settings (S9) |
| `src/sim/rig.ts` | joints (one rotation per part) → the six part transforms; model-frame clip keys → joints; clip sampling and masked mixing; how the model's bone meshes are fitted to the part sizes (S9) |
| `src/sim/animator.ts` | per character: idle / walk–run / sit / jump / fall with cross-fades, carry overlay, punch and throw moves, seated hands on the lap (S9) |
| `src/sim/card-slot.ts` | one card at a time: banner, then the guide, then the start card (S9) |
| `src/sim/npc.ts` | passengers: types, placement, noise field, state machine (calm, surprised, panic, out, up), walking back to the seat, strolls, knock-out rules (S2, S3) |
| `src/sim/rules.ts` | the rules engine: verbs, `trigger + tag → effects` lookup, the situation verb for a set of tags (S3) |
| `src/sim/liquid.ts` | puddle pool (spread, slippery, dry), slip test, slip velocity and tumble (S3) |
| `src/sim/situation.ts` | the situation button's pick: interest × facing × nearness (S3) |
| `src/sim/bins.ts` | overhead-bin settings, inside-a-bin test, door swing (S3) |
| `src/sim/rng.ts` | seeded random numbers passed into sim code (S3) |
| `src/sim/flight.ts` | the plane's systems: autopilot and tilt (drift with nobody flying, pilots levelling it, the yoke), turbulence, gravity in the cabin frame, breaches (S5) |
| `src/sim/start.ts` | random start (weather, time of day, passenger mix), mission picking and progress (S7) |
| `src/sim/events.ts` | the six big events: once a round, the ones that build up (S7) |
| `src/sim/suppression.ts` | suppression gauge and stages, the round clock and its ends, the highlight picker (S6) |
| `src/sim/scoring.ts` | chaos score: event points × indirect (chain depth) × combo, combo timer, best combo, deepest chain (S4) |
| `src/sim/replay.ts` | replay ring buffer: fixed-rate samples of typed arrays (positions, rotations, bytes, references), interpolated reads (S4) |
| `src/physics/world.ts` | Rapier world: cabin colliders, bin doors (open, tip out), object bodies, held object, throws, hits, breaking, piece pool; collision events (knock-outs) and the event ring (S1–S3) |
| `src/physics/passengers.ts` | upright bodies and ragdolls of the passengers, grab / throw / knock-out / recovery, ragdoll cap (S2) |
| `src/physics/groups.ts` | collision groups and collider owners |
| `src/save/schema.ts` | save v1, migrations, strict parse |
| `src/game/run.ts` | wires everything; the frame loop |
| `src/game/scene.ts` | lighting (procedural IBL, key light with soft shadows, fill), ACES + sRGB camera, SSAO / MSAA frame per quality, haze, sky, windows, opacity (S9) |
| `src/game/mesh-kit.ts` | vertex-coloured procedural models: bevelled boxes with bulge, frames, lathes, cylinders, cones, spheres, capsules (S9) |
| `src/game/cabin-models.ts` | the cabin from its parts: carpet with runner, ceiling panels and coves, walls, windows with frame and blind, seats with cushions, headrests and trays, bins, galley, toilets, cockpit (S9) |
| `src/game/character-models.ts` | loads the Kenney character models and clips (docs/ASSETS.md), fits each model to the part sizes, recolours shirts, instantiates (S9) |
| `src/game/character-view.ts` | a character on screen (player and passengers): bones from the part transforms, body width, pilot cap, face marks per state, X eyes, circling stars, fading (S2, S9); the 1st-person arms |
| `src/game/objects-view.ts` | object models from their parts, debris pool entities, grab marker, throw-arc dots, liquid shown or not (S1, S3) |
| `src/game/fixtures-view.ts` | bin doors (hinged, swinging up, fading in 3rd person), puddle pool, the situation ring (S3) |
| `src/game/plane-view.ts` | cockpit screens, autopilot light, yokes leaning with the roll, galley oven, toilet lids, cargo net, oxygen masks (S5) |
| `src/game/round-cards.ts` | the start card (folds into the score pill's mission count) and the small mission / big-event banner (S7, S9) |
| `src/game/result-screen.ts` | the round's result card and "한 판 더" (S6) |
| `src/game/score-hud.ts` | score pill with the round clock and the suppression gauge (S6), combo bar, pooled score pop-ups, replay letterbox and tag (S4) |
| `src/game/sfx.ts` | WebAudio tones: a score blip rising with the combo, a crash; starts on the first touch or key (S4) |
| `src/game/hud.ts`, `input-dom.ts`, `settings-menu.ts`, `tutorial-card.ts`, `save-store.ts` | DOM and storage |
