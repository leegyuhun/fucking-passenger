# Sprint 4 — chaos score, combo, indirect damage, slow-motion replay

## 요청 원문 / Request (verbatim, 2026-12-15)

````
현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다
````

## 계획 / Plan
Done when (ROADMAP): the play check "dopamine" — pending until the user plays it (they asked to check at the end).

1. **Score events (PRD 5, FR-09).** `data/scoring.json`: points and label per incident (break, knockOut, slip, binOpen,
   spill). Pure `src/sim/scoring.ts`.
2. **Chain depth.** Physics carries how deep in a chain a launched thing is: the player's throw or hit is 1, `spread`
   adds 1, a knocked-out passenger passes on their depth + 1, a puddle remembers the depth of what made it. Indirect
   multipliers by depth.
3. **Combo.** Incidents within 3 s; ×1 → ×2 → ×3 → ×5 at 1/3/6/10.
4. **Replay (FR-10).** A ring buffer of what is drawn (objects, debris, passengers' parts, the player, faces, stars,
   doors) at 30 Hz for 3 s; a chain reaching depth 4 replays at half speed from an orbiting camera.
5. **Art and sound (PRD 11):** score pill, combo bar, pop-ups, letterbox, WebAudio blips rising with the combo, crash.
6. **Guide step 5** (3 combo) wired. **Save:** no change (the score is per round; rounds come with S6).

## 바꾼 것 / Changed
- **Data:** new `scoring.json` with its loader `src/data/scoring.ts` (combo levels must rise from 1, indirect ≥ 1,
  `{n}` in the indirect label, the replay fits the buffer).
- **Sim:** `scoring.ts` (Score), `replay.ts` (ReplayBuffer); `liquid.ts` puddles keep a chain depth, `at(x, z)` finds
  the deepest puddle under a point.
- **Physics:** `world.chain` per object, `eventDepth` on every event; throws, hits and tipped-out luggage start a chain
  at a given depth; `spread` and ragdoll knock-outs pass it on; `Passengers.chain`.
- **Game:** `run.ts` scores incidents, shows pop-ups at the incident, plays the replay (the game loop waits; presses are
  dropped), records every frame into the replay buffer; `objects-view.ts` draws from a frame interface (the live world
  or a replay frame); new `score-hud.ts`, `sfx.ts`; `style.css` score, pop-ups, letterbox. Checks only:
  `__fp.replayNow()`, `__fp.autoReplay(on)`.
- **Docs:** CONTROLS (S4 section), MODULES, TRACEABILITY (FR-09, FR-10, FR-15, NFR-05), ROADMAP, tests/README.

## 확인한 것 / Checked
- Unit: `tests/unit/scoring.test.ts` (combo window, multiplier thresholds from the data, indirect by depth, replay
  buffer sampling, window, interpolation, references), chain depth in `passengers.test.ts`, scoring loader bad cases.
  `npm run check` passes (174 tests).
- Browser (`npm run test:browser`, 50/50): opening the row 5 bin scores 짐칸 오픈 + 기절 (indirect ×2) and more down the
  chain (1230 points, depth 4, a 3 combo) with pop-ups, and the slow-motion replay starts by itself; `replayNow` plays
  with the letterbox and hands the game back. Screenshots in `evidence/` (git-ignored; SwiftShader).
- Found while building: the opened bin's chain reaches depth 4 so quickly that the automatic replay paused the S3
  checks; those sections switch it off. The replay camera first circled through the seats; it now swings along the
  aisle, and heads right at the camera fade.

## 남은 것 / Open
- **Play check "도파민" pending** — the user asked to check everything at the end.
- Highlights from the replay on the result screen: S6. Score saved per round / best score: S6 with rounds.

## 리뷰 후 수정 / After review
`/code-review` (medium) on the S4 commit found three problems, fixed in a follow-up commit:
- A flying passenger's chain is already one past their knock-out, but `spread` added one more to what they hit, so
  indirect multipliers ran a step high and the replay started a step early: parts now pass their chain on as is.
- Look drags made during the replay were applied all at once afterwards (a camera jump): they are dropped now.
- Hidden score pop-ups stayed rendered faintly (`display: flex` beat `[hidden]`): added to the `[hidden]` list.
