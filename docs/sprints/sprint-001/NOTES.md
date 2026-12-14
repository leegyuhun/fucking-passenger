# Sprint 1 — physics engine, grab / throw / hit, loose and breakable objects

## 요청 원문 / Request (verbatim, 2026-12-14)

````
3. S0이 끝나면 ROADMAP의 S1(물리 엔진 결정 ADR, 잡기·던지기·때리기, loose·breakable 오브젝트, 그 오브젝트들의 그래픽)을
   HARNESS_WORKFLOW 순서대로 계획부터 시작해 줘.
````

## 계획 / Plan
Done when (ROADMAP): the user plays it on a phone and says throwing feels good.

1. **Physics engine — ADR-002.** Proposal: Rapier (`@dimforge/rapier3d-compat`, pinned) over PlayCanvas ammo.js.
   PRD 12 says "ammo.js first, Rapier if performance or stability falls short"; the reasons below are not only
   performance/stability, so the choice was put to the user: "응 시작해줘" (2026-12-14) → Rapier.
   - ammo.js: not on npm in a maintained form (npm `ammo.js` 0.0.10, 2022), PlayCanvas loads it as separate wasm files
     we would vendor by hand; Bullet 2.82 port with manual `Ammo.destroy` memory handling; PlayCanvas `joint` component
     is experimental. Plus: PlayCanvas `rigidbody`/`collision` components out of the box.
   - Rapier: maintained (npm, updated 2026-09), one pinned package with embedded wasm, runs in Node so physics code is
     unit-tested; deterministic; contact-force events (break thresholds, FR-06); joints for S2 ragdolls; world
     snapshots that help S4 replay (FR-10). Minus: we sync body transforms to entities ourselves (a few lines; positions
     already come from code, not components), bundle grows (~0.5 MB gzip, to be measured).
2. **New module `src/physics/`** (Rapier world: static cabin boxes, dynamic object bodies, a kinematic player capsule
   that shoves loose things aside, fixed 60 Hz step with an accumulator, sleeping, contact-force events). May import sim
   and the Rapier package; no browser globals; game imports it. `tools/check_dependencies.mjs` gets the rule first.
   Player walking stays the play-checked S0 sim movement against the cabin boxes.
3. **Data.** `data/tags.json` (the tags S1 uses: `loose`, `breakable`, `heavy`, `light`; S3 adds the rest),
   `data/objects.json` (object types: name, tags, shape parts, mass, colours, break threshold, pre-split pieces; and the
   placements in the economy section), `data/interaction.json` (grab reach/cone, hold point, throw speed by mass, arc
   lift, hit reach/impulse/cooldown, debris lifetime per quality level, pool sizes). Loaders validate tag and type
   references (NFR-03: a new object is data only).
4. **Pure logic `src/sim/interact.ts`.** Grab target pick (nearest in a forward cone, reachable), throw velocity from
   look yaw/pitch and mass (light flies far, heavy drops short), throw arc preview points (FR-03), hit target and impulse,
   break decision (impulse over threshold). Unit-tested.
5. **Controls.** 잡기/던지기 button and right click: tap = grab the highlighted thing, tap again = throw along the shown arc
   (no hold or long press). 때리기 button and left click: punch the thing in front (impulse; breakables over threshold
   break). The grab target is highlighted (NFR-05). Situation button stays a toast until S3; kick waits for its verb.
6. **Breaking (FR-06).** A breakable over its threshold (hit, throw impact, fall) is swapped for its pre-split chunky
   pieces from a pool; pieces fade out after the quality level's debris lifetime.
7. **Objects in the PRD 11 look** (art per Sprint), about six for the economy section, e.g. carry-on suitcase (heavy),
   backpack, pillow (light), duty-free bottle, meal tray, souvenir plane model (breakable), with chunky pre-split pieces.
8. **Guide:** step 2 says "승객 하나 잡아서 던지기"; under the broadest-signal rule it counts thrown passengers, so it
   completes in S2 when passengers exist. Objects thrown in S1 do not complete it.
9. **Save:** no change.

Check: unit tests (interact, data, physics world in Node: a thrown object flies and lands, a hard hit breaks a
breakable into its pieces, the player shoves a loose object), `npm run check`, `npm run test:browser` (grab button picks
up, throw sends it, hit breaks a bottle, both orientations, PC clicks), then the phone play check "던지는 손맛".

## 바꾼 것 / Changed
- **Physics engine:** `docs/decisions/ADR-002-physics-engine.md` — Rapier, `@dimforge/rapier3d-compat` pinned to 0.19.3
  (0.21 doubled the bundle with soft-body wasm we do not use). New module `src/physics/world.ts`; the dependency checker
  gives it its own layer (imports sim and the package only, no browser globals; only it imports the package) with
  seeded-violation tests. `src/main.ts` / `runGame` wait for the wasm before starting.
- **Data:** `data/tags.json` (loose, breakable, heavy, light), `data/objects.json` (6 types, 18 placements),
  `data/interaction.json`, `data/physics.json`; `data/quality.json` gains `debrisSeconds` / `debrisMax`;
  `data/camera.json` gains `shoulder` and a steeper portrait pitch. Loaders `src/data/{tags,objects,interaction,physics}.ts`
  (objects checks tag, type, row and seat references); `src/data/check.ts` gains optional keys, `str`, `arr`, `vec3`.
- **Pure logic:** `src/sim/objects.ts` (types, weight from tags, placement on seat / floor / aisle),
  `src/sim/interact.ts` (target pick, throw velocity and pitch, arc preview, punch impulse and cap, impact Δv, break
  test, hold point pulled out of walls, arm swing), `src/sim/debris.ts` (physics settings, piece slot, shrink, burst),
  `src/sim/geom.ts` (quaternions, checked against PlayCanvas), `src/sim/camera.ts` (over-the-shoulder pivot shortened
  by walls; parts hiding the grab target or held object fade too).
- **Objects in the PRD 11 look** (`data/objects.json` parts): red carry-on suitcase with yellow band, handle and wheels;
  teal backpack with orange pocket and straps; puffy light-blue pillow; green duty-free bottle with label and red cap;
  meal tray with plate, bun, cup and pink dessert; white souvenir plane with red nose and blue wings. Breakables have
  6–7 chunky pre-split pieces each.
- **Game layer:** `src/game/objects-view.ts` (object models, piece pool entities with mesh swap, bobbing yellow grab
  marker scaled down near the camera, throw-arc dots), `src/game/run.ts` (grab / throw / hit, hold point, arc, the character facing the aim while holding in 3rd person, physics
  step, debug snapshot `objects` + `__fp.object(i)`), `src/game/scene.ts` (arms on shoulder pivots: hold, punch and
  throw swings; 1st-person arms per side), `src/game/hud.ts` (grab button reads 던지기 and turns orange while holding;
  toast when nothing is in reach; PC hint), `src/game/input-dom.ts` (right click grabs even before the mouse is
  captured).
- **Docs:** `docs/design/CONTROLS.md` (grab/throw/hit section, shoulder camera, target see-through, PC table),
  `docs/architecture/MODULES.md` (physics layer, tables, files), `docs/TRACEABILITY.md`, `ROADMAP.md`, `tests/README.md`.
- Code and docs: ROADMAP said guide step 2 completes with the S1 throw signal; the step is "승객 하나 잡아서 던지기" and the
  broadest-signal rule counts thrown passengers, so ROADMAP now says S2 (passengers do not exist yet).

## 확인한 것 / Checked
- `npm run check`: typecheck, 115 unit tests (new: `interact`, `objects`, `physics` — the Rapier world in Node), 13
  tool tests, dependency checks (34 modules, 11 tables), data checks, build — all pass.
- `npm run test:browser`: 34 checks pass (27 S0 + 7 S1): something to grab at the start (pillow); the grab button picks
  it up and reads 던지기; the second press throws it 6.8 m up the aisle; 때리기 breaks the bottle beside the aisle into 6
  pieces; rotating while holding keeps the game and every button on screen; right click grabs and throws; no page
  errors.
- Screenshot review found and fixed: in 3rd person the player's head and body hid the grab target, the held object, the
  marker and the arc, and seat backs hid everything on the cushions → over-the-shoulder camera (`shoulder`), parts hiding
  the target fade, the first pillow moved to the right of the aisle; in 1st person the marker over a near object filled
  the bottom of the screen → it shrinks near the camera.
- `/code-review` (medium) found four bugs, all fixed with tests where they are testable: debris pieces after the first
  inherited the previous piece's burst instead of the object's velocity (shared scratch vector); a grabbed thing jumped
  to the hand in one kinematic step and could smash its neighbours (held things now touch nothing — the new physics test
  fails without the fix); grab/hit targets were picked through seat backs (line-of-sight check against the solids);
  in 3rd person the throw started in front of the heading but flew along the camera (the character now faces the aim
  while holding).
- Bundle: 1.35 MB gzip (S0 0.5 MB; Rapier 0.21 would have been 2.17 MB).
- Play check on a phone, round 1 (2026-12-14): "궤적대로 안날아가고 엄한데로 날아가네".
  - Cause (measured in Node over 252 throws: 6 types × both views × 7 directions × 3 pitches): straight up the aisle
    the flight matched the arc within 0.2–0.4 m, but any throw across the seats went off: the arc was the path of the
    object's centre, while the object itself (up to 0.5 m long and tumbling) clipped the tops of the seat backs (1.15 m)
    and bounced away; 80 of 252 throws left the arc by more than 0.5 m.
  - Fix: the arc keeps the object's largest half extent (`reachRadius`, `src/sim/objects.ts`) from seats, walls, floor
    and ceiling, so it ends where the thing itself hits → 0 of 252 off by more than 0.5 m, mean worst 0.06 m. Tried and
    dropped: raising the hold point (worse: 12/252 with the size margin), less spin (no gain).
  - Regression test `tests/unit/physics.test.ts` ("a throw follows the arc shown…", 180 throws); it fails without the
    margin.
- Play check round 2: **pending.** On 2026-12-15 the user deferred the play checks to the end: "현재 계획되어있는 부분 다
  진행해줘 마지막에 확인할게 자러간다". Later Sprints go ahead on that instruction; the S1 gate ("던지는 손맛") is asked
  together with the later play checks, and the answer goes here verbatim.

## 남은 문제 / Open
- Phone play check of grabbing, throwing and hitting in both views (S1 gate); camera shoulder/pitch numbers are part of
  it.
- Guide step 2 (throw a passenger) completes in S2 when passengers exist.
- Broken things do not come back; a reload resets the cabin. Respawn or round reset comes with rounds (S6).
- Physics poses are drawn at the last 60 Hz step without interpolation; on 90/120 Hz screens fast throws may look
  slightly stepped — add interpolation if the play check notices it.
- Reading Rapier poses allocates small vectors per moving body per frame (engine API); measure if stutter shows up.
- Hits on fixed (non-loose) things and kick come with their verbs (S3+). Hitting passengers is S2.
- The bundle carries the Rapier wasm as base64; loading it as a separate file or splitting the bundle can wait until
  load time matters (S8).
