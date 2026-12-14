# Sprint 7 — random start, missions, the six big events

## 요청 원문 / Request (verbatim, 2026-12-15)

````
현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다
````

## 계획 / Plan
Done when (ROADMAP): every round feels different. No play check in this Sprint.

1. **Random start (PRD 7.6):** weather (clear / bumpy / storm: how often and how hard turbulence comes, the sky's
   tint), time of day (day / night: light level, sky, the passenger mix — night is mostly sleepers), the passenger mix
   rolled per economy seat. Pure `src/sim/start.ts`, data `data/start.json`.
2. **Missions (PRD 7.7):** a pool of 22 in `data/missions.json`, three a round, progress from game stats, a bonus and
   a banner when done; the start card lists them, the score pill counts them, the result card ticks them.
3. **Big events (PRD 7.5, FR-12):** all six, from rules wherever a rule can say it (`data/rules.json`): a cage
   `release`s its animal; the exit's handle (`pullHandle`) `deploySlide`s and breaches; a heavy thing `suckedOut`
   sets off `engineFire`; a yoke with both pilots down gets the `unmanned` state tag and `land`s; a held parachute
   `jumpOut` escapes (needs an opening). Separation (breaches + a tilt) and the stampede (every cage open) build up
   (`src/sim/events.ts`). Data `data/events.json`. Three of them end the round after a live cinematic.
4. **Art (PRD 11):** a cartoon cat (in each cage, then loose), the parachute pack, exit doors with a red frame and a
   green sign, the yellow inflatable slide, engine flames outside, night lighting, the start card and banners.
5. **Save:** no change.

## 바꾼 것 / Changed
- **Data:** new `start.json`, `missions.json`, `events.json` (loaders `src/data/start.ts`, `missions.ts`, `events.ts`);
  `objects.json` types `cat`, `parachute`, `release` on every type (the pet cage's animal), the parachute in the hold;
  `cabin.json` `exitRow`; `fixtures.json` `exit`; `rules.json` verbs release / land / jumpOut / pullHandle and five
  rules; `tags.json` cage, animal, parachute, exit, unmanned; `round.json` three more endings.
- **Sim:** `start.ts`, `events.ts`; `rules.ts` five effects and the `suckedOut` event; `cabin.ts` exit fixtures;
  `objects.ts` `release`; `scoring.ts` `bonus`; `suppression.ts` the event endings.
- **Physics:** `world.ts` `park` / `unpark` (the animals wait out of the world, pooled) and `run` (a running animal).
- **Game:** `run.ts` the start roll, mood and card, live object tags (an emptied container loses `liquid`, an opened
  cage `cage`), fixture state tags, the big events, animals, the slide (a solid for the player), the engine fire, the
  mission stats, the `event` ending phase; new `round-cards.ts`; `scene.ts` `setMood`; `plane-view.ts` exits, slide,
  fire; `objects-view.ts` `setParts`; `score-hud.ts` mission count; `result-screen.ts` missions and events.
  Checks only: `?start=data`, `__fp.setMissions(ids)`, `__fp.knockOut(i)`; snapshot `start`, `events`, `animalsOut`,
  `cagesOpened`, `slide`, `fire`, `cards`, `types`.

## 확인한 것 / Checked
- Unit: `tests/unit/start.test.ts` (same seed same start, weights, three different missions, night mix, mission
  completion once, events once, separation and stampede build-up, every event's rule path), data bad cases.
  `npm run check` passes.
- Browser (`npm run test:browser`, 73/73): the S7 checks above; screenshots in `evidence/`.
- Found while building: the exit lost the situation button to the windows next to it (smash 4 vs open 2): it has its
  own verb (interest 5). The parachute first sat under a suitcase stack and could not be targeted: moved. The random
  passenger mix made earlier browser checks flaky (a strolling passenger shoving the player): those checks now open
  `?start=data`.

## 남은 것 / Open
- Engine fire and separation are checked by unit tests (rule path, build-up), not yet by the browser check.
- The PRD's VIPs, pets in the cabin, special events (birthday party, idol group …) and meal menus, and the missions
  that need systems not built yet (curtains, duty-free cart, toilets backing up, disguise): later Sprints.
- The emergency landing and separation cinematics are the plane shaking under a banner; a real outside view is S8+
  polish.

## 리뷰 후 수정 / After review
`/code-review` (medium) on the S7 commit found two problems, both fixed:
- When an ending event's seconds ran out, the highlights started at the top of a frame and the rest of that frame's
  play code undid the replay's set-up (1st-person arms on the replay camera, the player's head hidden): the switch to
  the highlights now happens at the end of the frame.
- The slide blocked the aisle for the rest of the round, so the player could no longer reach the hold (parachute, pet
  cages): it stays blown up for `slide.seconds` (new key, 12 s), then sags away.
- A throwaway probe script had been committed by mistake: removed, and `tests/browser/_*.tmp.mjs` is now git-ignored.
