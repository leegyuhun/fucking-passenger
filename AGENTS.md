# Fucking Passenger — Working Rules

## Goal
Finish a mobile web 3D physics-chaos sandbox: the player is the passenger from hell on a plane, a train and a ship, and
every action sets off chain reactions. A playable game comes before documentation; write only what the next change needs.

## Source of truth
1. AGENTS.md (these rules)
2. PRD.md (what the game is)
3. docs/design, docs/architecture (current behaviour and constraints)
4. docs/decisions (only the hard-to-reverse decisions: save structure, engine, physics)
5. Code

If code and docs disagree, decide which one is right, fix the other, and say so in the Sprint NOTES.

## Product rules
- **Screens.** Mobile web in both portrait and landscape. PC is secondary: WASD move, mouse look, left click hit, right
  click grab/throw, E situation action, Space jump, V view switch (PRD 6.2). Details: [docs/design/CONTROLS.md](docs/design/CONTROLS.md).
- **Views.** 1st and 3rd person switch at once with one button; character, physics and controls are shared, only the
  camera changes. The first start picks the view from the orientation (portrait → 3rd person, landscape → 1st person)
  and saves it; every later start uses the player's saved choice.
- **3rd person in narrow spaces is mandatory:** when the camera hits a wall, floor or ceiling it is pulled in front of it,
  and seats, bins or anything else between the camera and the character turn see-through.
- **Controls.** One big situation button (its label and action follow the most interesting thing nearby) plus
  grab/throw, hit and jump buttons (landscape adds kick when kick exists). Turning the screen never pauses or resets the
  game; only the UI is laid out again.
- **Touch.** Every touch target is at least 44 CSS px. No hover-only, long-press-only or precision-tap critical actions.
- **Tone.** Cartoon slapstick: no blood and no injuries (a knocked-out character gets circling stars and X eyes). Every
  airline, railway and shipping line is a fictional brand.
- **Rules, not scripts (PRD 1).** Incidents come from verbs × object tags × environment systems × NPC reactions. Do not
  script a single incident when a rule can produce it.
- **Art per Sprint (decided 2026-12-14, S0 NOTES).** There is no separate art Sprint: whatever a Sprint introduces is
  built in the PRD 11 look from the start (bright saturated cartoon low-poly, 2.5-head characters, chunky simple debris,
  stars and X eyes for knock-outs). A box placeholder is allowed only for something the Sprint does not introduce yet,
  and ROADMAP names the Sprint that replaces it. The one exception is S9 (user request 2026-12-15): a look-only Sprint
  that replaced the primitive-built characters, cabin and props with rigged models and bevelled meshes; third-party
  assets and their licences are listed in [docs/ASSETS.md](docs/ASSETS.md).
- **Performance.** Target: mid-to-upper range smartphones, 60 FPS goal, 30 FPS floor (NFR-01), with a three-step quality
  setting (low / mid / high).

## Code rules
- **Data tables.** Tunable numbers and every game table (verbs, tags, rules `verb + tag → result`, objects, NPC types,
  missions, start conditions, big events, and the movement/camera/controls numbers) live in `data/<name>.json`. Each
  table has exactly one loader `src/data/<name>.ts` that validates it strictly (exact keys, ranges, references) and
  exports the typed value; gameplay code imports the loader, never the JSON. A new object, NPC, mission or event must work
  by adding data only (NFR-03). Pattern and checklist: [docs/architecture/MODULES.md](docs/architecture/MODULES.md).
- **Pure simulation.** `src/sim/` (rules engine, scoring, gauges, camera and input logic) and `src/save/` are pure: no
  engine import, no browser globals, no `Date`/`Math.random` (pass time and a seeded RNG in). They are unit-tested
  without a browser (NFR-04). `tools/check_dependencies.mjs` enforces layers, purity, loaders and no cycles.
- **No unexplained literals** in gameplay code; numbers come from data or are named structural constants.
- Repeated runtime objects (debris, particles, score pop-ups, liquid areas, projectiles) use pooling (NFR-02).
- No avoidable allocation in hot update loops; no all-against-all scans per object per frame.
- Performance problems are handled by visual quality first (shadows, debris lifetime, ragdoll count, resolution), never
  by changing what happens in the game.

## Commit condition
`npm run check` passes (typecheck, unit tests, dependency/purity check, data check, tool tests, build). Nothing is
committed with a failing check. `npm run test:browser` (built game in headless Chromium) runs when controls, layout or
boot changed.

## Save data (strict)
Save data is the one area that is hard to undo, so:
- every change to the persisted structure bumps the save version (`src/save/schema.ts`);
- every version bump ships a migration from the previous version plus a test that loads an old-version fixture
  (`tests/fixtures/save/`, `tests/unit/save.test.ts`); fixtures are never edited after their version shipped;
- a save from a newer build is never overwritten; a broken save is kept aside, never silently dropped;
- no save-structure change is committed without those tests.

## Human play check
- The first version of a core interaction, or a major change to one, is done when the user plays it on a phone and says
  it is fine. Their words go into the Sprint NOTES verbatim. PRD PART 4 marks the Sprints that end with a play check.
- Ask the user only for: a requirement conflict, an irreversible product choice, or a play check.

## Standard player features (this game and every new game built from these rules)
These two are part of every game by default, planned into the first playable build without being asked for; leave one
out only when the user says so, and record that in the PRD. Reference implementation: Frontline Forge S24
(`src/game/settings-menu.ts`, `src/game/tutorial.ts`, `src/game/save-config.ts` in that repository); here
`src/game/settings-menu.ts`, `src/sim/tutorial.ts` + `src/game/tutorial-card.ts`, `src/game/save-store.ts`.
- **Settings menu with "처음부터 하기".** One "설정" button (not separate option buttons) in every build. The panel holds:
  - the quality switch showing its current value (three levels), the default view, the 1st-person FOV and screen shake
    (PRD FR-15);
  - "안내 다시 보기";
  - "처음부터 하기", marked as dangerous;
  - "닫기". A tap outside the panel closes it.
  - "처음부터 하기" first asks: the text says what will be erased, with "처음부터 시작" and "취소". "취소" changes nothing.
  - On confirm it sets a localStorage restart flag and reloads. The next boot deletes only this build's save **before
    opening it** (deleting during play lets a later write put it back), then clears the flag and the "guide seen" flag.
  - Without storage it shows a message instead of reloading. No save-schema change.
  - Put `[hidden]` rules last with enough specificity so no `display` rule overrides them.
- **First-play step guide.** A small non-modal card (step n/N, title, one or two lines, progress dots, "건너뛰기"; no
  pause) walks a new player through the core loop. For this game (PRD PART 3): move → grab a passenger and throw them →
  open an overhead bin with the situation button → spill coffee so someone slips → a 3 combo, then the closing card
  "이제 마음대로 해봐. 기장은 조종실에 있어."
  - Each step finishes only by doing it, never by a tap or a timer. Show "완료!" briefly, then the next step, then the
    closing card.
  - A step already done counts at once when its turn comes.
  - Detect completion with the broadest signal (example: "throw" = any thrown passenger, whatever the throw).
  - Shown once per device and build (a localStorage flag, not save data); a returning save never shows it.
  - Placement: it never covers the stick, the button cluster, the player or the way ahead.
- Both features need unit tests (restart deletes only this channel once; step order, steps already done, timing, skip)
  and a browser check from a fresh profile.

## Devices and performance
- Measure performance only when stutter is noticed or a change is clearly heavy.
- Device validation on a mid-to-upper range phone happens with the play checks; a full quality-level pass happens
  before the trial build is called finished (S8).

## Communication
- Explanations to the user are in Korean.
- Commit messages are in Korean with the English conventional prefix (`feat:`, `fix:`, `docs:`, `chore:` …) and any
  tool-required trailers.
- Repository prose and code comments default to English; player-facing text follows the PRD (Korean); user statements are
  recorded verbatim.
- Never push unless the user asks.

How work flows: [docs/HARNESS_WORKFLOW.md](docs/HARNESS_WORKFLOW.md).
