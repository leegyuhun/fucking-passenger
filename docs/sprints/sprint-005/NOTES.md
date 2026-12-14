# Sprint 5 — the whole plane, tilt, turbulence and cabin pressure

## 요청 원문 / Request (verbatim, 2026-12-15)

````
현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다
````

## 계획 / Plan
Done when (ROADMAP): a knocked-out captain → tilt chain works. No play check in this Sprint.

1. **Zones (PRD 7.1).** Cockpit, galley, economy (unchanged coordinates), toilets, cargo hold, from `cabin.json`;
   partitions with open doors. First class and the outside of the plane are not in the trial build's S5 (ROADMAP art
   column lists cockpit, galley, toilets, cargo hold).
2. **Systems (PRD 7.4):** autopilot and tilt, turbulence, cabin pressure. Pure `src/sim/flight.ts`, numbers in
   `data/flight.json`.
3. **Rules, not scripts:** a knocked-out pilot lets go of the autopilot (`knockedOut` + `pilot`), tilts and turbulence
   throw standing people over (`lurch` + `person`), the suction pulls loose things and knocks people over (`suction`);
   fixtures (yokes, autopilot, windows) get situation verbs from their tags (`data/fixtures.json`).
4. **Chain depth and score:** the tilt is one step deeper than what caused it (기우뚱!), what it sets sliding one more;
   breaches (슈우욱!) and things leaving the plane (창밖으로!).
5. **Art (PRD 11):** seats with headrests and armrests, galley counters, cabinets, oven and coffee machine, meal carts,
   toilets (bowl, lid, sink, mirror), cockpit console with screens, yokes and the autopilot light, pilots with caps,
   cargo hold with a cargo net, pet cages, golf bag, boxes; warm light strips; clouds going by in the windows, tilting
   with the roll; oxygen masks.
6. **Save:** no change.

## 바꾼 것 / Changed
- **Data:** `cabin.json` zone sizes; new `flight.json`, `fixtures.json` (loaders `src/data/flight.ts`,
  `src/data/fixtures.ts`); `objects.json` new types (mealCart, coffeeCup, flightManual, petCage, golfBag, mysteryBox) and
  `zonePlacements`; `npcs.json` captain and copilot types, two capped looks, `pilots`, noise `lurch` and `breach`;
  `rules.json` verbs yank / switchOff / smash and seven rules; `scoring.json` tilt, breach, suckedOut; `tags.json`
  autopilot, window, pilot.
- **Sim:** `cabin.ts` zones, partitions, galley, cockpit, toilets, fixtures, pilot seats; `flight.ts` (Flight,
  Breaches); `npc.ts` cockpit crew (`cockpitGeometry`, `flying`); `objects.ts` zone placements; `rules.ts` effects and
  events; `character.ts` the `cap` hair style.
- **Physics:** `setGravity` (wakes things), `launchLoose`, `kick`, `suck` and `EV_GONE`; `Passengers.wakeAll`.
- **Game:** `run.ts` runs the systems (`plane()`), fixtures as situation targets, player slide and pull, camera roll and
  shake (honours 화면 흔들림), sky offset; `scene.ts` new palette, seat details, light strips, sky texture, broken
  windows; new `plane-view.ts`; `character-view.ts` pilot caps. Checks only: snapshot `flight`, `breaches`, `masks`,
  `suckedOut`.
- **Tests:** smoke walk checks wait for the distance instead of one fixed drag (the bigger scene renders slower in
  SwiftShader); the 3rd-person fade check counts fading bin doors too.

## 확인한 것 / Checked
- Unit: `tests/unit/flight.test.ts` (9: drift past the launch angle, pilot levels and the autopilot returns, yank,
  gravity frame, turbulence onset and kicks, breaches pull and exit, the S5 rules from data; Rapier: a tilt slides a
  suitcase, a breach sucks a backpack out with EV_GONE at the right depth), cabin zones and the open passage nose to
  tail, fixtures, data bad cases. `npm run check` passes (189 tests).
- Browser (`npm run test:browser`, 56/56): punching the captain turns the autopilot off at chain step 2, the plane banks
  27°, loose things slide and knock passengers over (one run: 6 780 points, chain depth 5), the copilot levels it and
  the autopilot returns; breaking a window opens a breach, the masks drop and a thing leaves the plane.
- Found while building: the suction at first could not beat floor friction (pull 16 m/s² against 0.7 × 12): raised to
  32. Galley coffee pots were placed beside the counters and fell and broke at start (caught by the physics test).
  Headrest covers and inner armrests were dropped again after the walk checks slowed: every seat detail is an entity
  (NFR-01); the quality pass in S8 measures the cabin on a phone.

## 남은 것 / Open
- First class, emergency exits (the PRD chain "쏠린 짐이 비상구 핸들 타격 → 기압 흡입"), the cockpit door lock, fire,
  water and electricity: with S6 (security, crew) and S7 (big events).
- The 3rd-person camera can sit inside a bin's volume (bins fade rather than block the camera); seen, not fixed.
- Phone performance with the whole plane: measured in the S8 quality pass.

## 리뷰 후 수정 / After review
`/code-review` (medium) on the S5 commit found four problems, fixed in the S6 commit (the same files were changing):
- With the doors open, a passenger knocked into another zone stood up back in economy (or a pilot back in the
  cockpit) through the wall: they now stand up in the zone where they lie.
- Grabbing a passenger kept the chain depth of an older knock-out (a pilot grabbed by the player could switch the
  autopilot off "at depth 6"): a fresh knock-out always sets the chain; a grab is the player's own doing (step 1).
- A second pilot going down while the autopilot was already off kept the half-done take-over and the old cause: the
  take-over starts again and the tilt counts from the new cause.
- A fifth broken window silently replaced the oldest breach while that window still looked broken: a window breaks
  only while a breach slot is free.
