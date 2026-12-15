# Sprint 8 — settings, guide and save settled; quality pass → airplane trial build

## 요청 원문 / Request (verbatim, 2026-12-15)

````
현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다
````

## 계획 / Plan
Done when (ROADMAP): **the airplane trial build is finished** — this Sprint ends with the phone play check.

1. **Settings menu (AGENTS standard feature):** already complete since S0 (quality with its current value, default
   view, FOV, shake, 안내 다시 보기, 처음부터 하기 with its confirmation, 닫기, tap outside). Checked again with S6–S7 on
   top; the quality switch now also sets the view distance.
2. **First-play guide:** complete since S2 (move → throw a passenger → open a bin → a slip → a 3 combo → closing card).
   Checked again with the S6 score pill (the card moved below it) and the S7 start card (it sits under the guide).
3. **Save v1 settled:** no structure change; ADR-001 addendum (records and unlocks come with v2 in S9+).
4. **Quality pass (NFR-01):** measure draw calls per level; cut them with visual-only levers.

## 바꾼 것 / Changed
- `data/quality.json` each level gains `viewDistance` (10 / 15 / 40 m); `src/sim/quality.ts`, `src/data/quality.ts`.
- `scene.ts` `setViewDistance`: the camera's far clip plus a linear haze in the cabin's warm beige over the last half,
  and the same colour behind it (no visible cut); static batching (`batchStatic`) of cabin parts that never move,
  fade or change material (walls, floor, ceiling, partitions, counters, armrests, light strips); `plane-view.ts`
  batches its fixed props (screens, oven, lids, cargo net, exit doors).
- Snapshot `render` (draw calls, mesh instances) for the checks.
- Browser checks: quality levels compared; the "camera turned across the seats" check keeps turning a quarter at a
  time when the drag ends on an open view (it depended on the headless frame rate).

## 측정 / Measured (headless SwiftShader, 390×844, economy looking forward from row 8)
| level | draw calls | notes |
|---|---|---|
| 낮음 | ~500–550 | view distance 10 m |
| 보통 | ~630–740 | 15 m (from the rear rows the whole cabin is still in view) |
| 높음 | ~1650–1750 | shadow pass included |

Static batching saved only ~30 calls: most calls are the seats (each has its own material so it can fade when it
hides the player) and the 18 characters (each owns its materials for the same reason). Batching those would need a
different see-through method; left for after the phone check, if the phone shows stutter.

## 확인한 것 / Checked
- `npm run check` passes (209 tests); `npm run test:browser` 74/74.

## 플레이 체크 / Play check (pending)
Waiting for the user's phone play check of the whole trial build (with the S1, S2 and S4 checks that were deferred):
see the final report of this session. Their words go here verbatim.

## 리뷰 후 수정 / After review
`/code-review` (medium) on the S8 commit found no batching problem (every batched entity checked: none moves, fades
or changes material). One fix: the haze kept the day colour at night, so the far cabin looked brighter than the near
one; it now follows the time of day's light level.
- Browser runs: 72/74 once (the S2 throw flew 0.68 m, and the get-up check after it), 74/74 on the rerun with no
  change. The throw check is sensitive to the headless frame rate; watch it if it fails again.
