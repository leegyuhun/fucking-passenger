# Sprint 3 — rules engine and tags, liquids and slippery floor, situation button, overhead bins

## 요청 원문 / Request (verbatim, 2026-12-15)

````
현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다
````

## 계획 / Plan
Done when (ROADMAP): the first chain works — coffee spilled, someone slips. No play check in this Sprint.

1. **Tags (PRD 3.2).** `data/tags.json` holds the PRD list (breakable, detachable, loose, heavy, light, liquid,
   flammable, electric, explosive, control, rideable, wearable, edible) plus `container` (bins) and `person`
   (passengers). Passenger types carry tags.
2. **Verbs and rules (FR-04).** `data/rules.json`: verbs (situation verbs with a label and an interest) and rules
   `trigger + tag → effects (+ noise)`; triggers are verbs or events (`break`, `slip`); effects are a closed list the
   game carries out (`puddle`, `empty`, `open`, `dropContents`, `knockOut`). Pure engine `src/sim/rules.ts`.
3. **Liquids.** `src/sim/liquid.ts`: pooled puddles that spread and dry; spilled or broken liquid containers leave one.
4. **Slipping.** Walking or running passengers who step into a puddle slip (knocked out, launched, tumbling back); the
   player slides. Calm passengers stroll now and then, so puddles find walkers. Guide step 4 counts slips.
5. **Situation button (PRD 3.1).** Best nearby target for a situation verb, label and highlight; E on PC.
6. **Overhead bins.** Hollow bins with a door per row and side; luggage inside; "짐칸 열기" swings the door up and tips
   the luggage out (launched). Guide step 3 counts opened bins.
7. **Art (PRD 11):** coffee pot, drink can, shopping bag, small suitcase, puddles with a shine, bin doors with
   handles, the situation ring and button glow.
8. **Save:** no change.

## 바꾼 것 / Changed
- **Data:** `tags.json` (15 tags), new `rules.json`, `liquids.json`, `bins.json` (each with a strict loader:
  `src/data/rules.ts`, `liquids.ts`, `bins.ts`); `objects.json` gains a `liquid` spec per type (exactly for the
  `liquid` tag; the part that shows the liquid hides once empty), the types coffeePot, drinkCan, shoppingBag and
  smallSuitcase, and the spot `bin`; `npcs.json` types gain `strollSeconds` and `tags`, noise gains `spill` and
  `slip`; `interaction.json` gains `situation {reach, coneDeg}`; `cabin.json` `binHeight` 0.42 → 0.55 (luggage fits).
- **Sim:** `rules.ts` (RuleBook), `liquid.ts` (Puddles, slips, slip velocity and tumble), `situation.ts` (pick),
  `bins.ts`, `rng.ts` (seeded, passed in); `cabin.ts` bins are a shelf and end caps plus one door per row and side;
  `npc.ts` strolls (calm passengers walk to an end of the aisle and back; needs the rng, so old callers are
  unchanged); `movement.ts` keeps the horizontal velocity and takes a grip (Infinity = as before, low = sliding).
- **Physics:** bin door walls, `openDoor` and `tipOut` (luggage counts as launched); break events name the object;
  `Passengers.spin`.
- **Game:** `run.ts` carries out the rules for the situation verbs, breaks, hits on passengers and slips; the situation
  pick and label; puddles; the player's grip on puddles; throw arcs and the hold point also stop at closed bin doors;
  guide steps 3 and 4 wired. `fixtures-view.ts` (bin doors, puddle pool, situation ring), `objects-view.ts` liquid
  shown or hidden, `hud.ts` situation label and glow (`style.css`).
- **Docs:** CONTROLS (S3 section), MODULES, TRACEABILITY (FR-03, FR-04, FR-07, FR-15, NFR-02, NFR-03), ROADMAP S3
  done, tests/README.

## 확인한 것 / Checked
- Unit: `tests/unit/rules.test.ts` (12: rules from the data, tags only, empty containers, puddles, pool, slipping,
  sliding, situation pick, bins geometry, strolls, rng), `tests/unit/bins.test.ts` (3, Rapier in Node: closed doors
  hold the luggage, opening row 5's bin knocks out the aisle passenger below, a broken coffee pot reports itself), data
  loader bad cases. `npm run check` passes (167 tests).
- Browser (`npm run test:browser`, 46/46): the S3 section opens a bin with the situation button (luggage knocks a
  passenger out), spills the coffee pot into the aisle, panics the front of the cabin, and a runner slips in the
  puddle — the first chain. Screenshots in `evidence/` (git-ignored; SwiftShader, not device evidence).
- Found while building: slipping never fired in the browser because the walker's speed was measured before the walk
  moved them (always 0); it is now measured after this frame's walk. The situation pick first took the most
  interesting thing in reach even behind the player; it now weighs facing and distance (interest × facing × nearness).
- The headless browser runs at about 7 FPS on this machine under load; the walk-distance checks in the smoke test now
  repeat until the guide step is done instead of trusting one long drag.

## 남은 것 / Open
- No play check for S3; the deferred S1/S2 play checks also cover throwing coffee pots and luggage.
- Other liquid containers (galley, toilets) and area effects (fire, suction, flooding) come with S5.

## 리뷰 후 수정 / After review
`/code-review` (medium) on the S3 commit found four problems, fixed in a follow-up commit:
- 3rd person: bin doors between the camera and the player did not turn see-through (the doors are not cabin parts):
  they now go through the same occlusion test and fade on their own materials (open doors never fade).
- Luggage in a closed bin could be grabbed or hit through the door: the grab and hit picks now see closed doors as
  solid, like the throw arc and the hold point.
- Spilling a pot that is not held poured the liquid in front of the player instead of where the pot stands: it now
  lands at the pot (in the aisle when the player stands in the aisle).
- On a puddle, being pushed out of a seat block became sliding speed: walls now only take speed away (test added).
