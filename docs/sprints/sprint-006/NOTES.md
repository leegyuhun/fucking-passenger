# Sprint 6 — suppression gauge, crew and security, round end and result screen

## 요청 원문 / Request (verbatim, 2026-12-15)

````
현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다
````

## 계획 / Plan
Done when (ROADMAP): one round runs from start to finish. No play check in this Sprint.

1. **Suppression gauge (PRD 4.3, FR-08):** rises with incidents and catches, sinks when quiet; stages 25 / 50 / 75 /
   100 % from `data/suppression.json`. Pure `src/sim/suppression.ts`.
2. **Crew and security (PRD 4.2):** two flight attendants and a security officer at posts (galley, toilets), standing;
   each NPC type says from which gauge level it chases (`chaseFrom`) and how fast. Chasers walk the whole plane; a catch
   raises the gauge.
3. **Round (PRD 2.1, FR-11):** 5 minutes; ends suppressed (100 %) or on time (missions, big events and escape endings
   come with S7).
4. **End (FR-10):** the suppression blanket (slapstick, no injuries), the three best moments replayed, the result card
   and "한 판 더".
5. **Art (PRD 11):** crew and security characters, the gauge (turns red past 75 %) with its stage name, the round clock,
   the blanket, the result card.
6. **Save:** no change (a best score belongs to the meta/records of S8+ and would need save v2).

## 바꾼 것 / Changed
- **Data:** new `suppression.json`, `round.json` (loaders `src/data/suppression.ts`, `src/data/round.ts`); `npcs.json`
  types gain `stands`, `chaseFrom`, `chaseSpeed`; new types attendant and security, three looks, `staff` posts;
  `tags.json` crew, security.
- **Sim:** `suppression.ts` (Suppression, Round, HighlightPicker); `npc.ts` staff placement, `planeGeometry`, `chase`,
  home facing; `replay.ts` `copyFrom`.
- **Game:** `run.ts` the gauge, chasers and catches, the round clock and ending phases (blanket → highlights →
  result), highlight capture, a tap skips a replay; `score-hud.ts` clock and gauge; new `result-screen.ts`;
  `plane-view.ts` the blanket; `style.css` gauge, clock, result card, guide card lowered in portrait. Checks only:
  `__fp.suppress(v)`, `__fp.timeLeft(s)`; snapshot `round`, `gauge`, `stage`, `chasing`, `catches`.
- The S5 review fixes (S5 NOTES, "After review").

## 확인한 것 / Checked
- Unit: `tests/unit/suppression.test.ts` (gauge rise, stages, quiet decay, round ends, highlight picking, a security
  officer walking from the galley into an economy row, hold after a catch), staff and data bad cases. `npm run check`
  passes (198 tests).
- Browser (`npm run test:browser`, 64/64): a round starts at 0 with the clock running, incidents raise the gauge, past
  50 % three or more chase, catches fill the gauge, the blanket drops, the highlights play, the result card reads
  제압당했다! with a ≥ 44 px "한 판 더" that starts a new round; the clock running out ends a round with 착륙했다.
- Found while building: the guide card covered the taller score pill (gauge, stage) in portrait: it moved down below
  it; the clock moved into the pill. The S5 browser check now keeps the gauge at 0, because the captain chain alone
  fills it and ends the round mid-check.

## 남은 것 / Open
- Balance (how fast the gauge fills, catches per chaser) is a play-check question: the S5 chain plus a few catches
  fill it within a minute in the headless run.
- Hiding and disguise (gauge down), the crew calming people with the cart, the PRD 75 % "group" tackle beyond walking
  at the player: later; the trial build has chasers and catches.

## 리뷰 후 수정 / After review
`/code-review` (medium) on the S6 commit found five problems, all fixed:
- A catch's shove was walked off in the same frame on ordinary floor, so a player standing still was caught again
  every 1.6 s: after a catch the player slides for `catch.shoveSeconds` (new key, 0.35 s).
- Crew and security stand but counted as `seated` at their posts, so the player walked through them and lurches and
  puddles skipped them: `inSeat(n)` (seated and of a type that sits) now decides pushes, lurches, slips and the pose.
- The blanket stayed in the air through the highlights: it is hidden when the highlights start.
- The incident that ended the round was still waiting for its capture delay and got lost: it is captured at the end.
- The catch made a "hit" noise that startled the chaser out of its own chase: a catch is silent.
