# Development Roadmap

From PRD PART 4 (airplane trial build first). Each Sprint follows [docs/HARNESS_WORKFLOW.md](docs/HARNESS_WORKFLOW.md) (plan → implement → test → play → commit) and may start once the previous Sprint's `npm run check` passes and its NOTES are committed. Requirement IDs are in [docs/TRACEABILITY.md](docs/TRACEABILITY.md).

| Sprint | Goal (PRD PART 4) | Art built in this Sprint (PRD 11) | Done when | Play check | Status |
|---|---|---|---|---|---|
| S0 | Repo, rules and skeleton: one economy-class section (aisle + seats), character movement, 1st/3rd person switch, portrait/landscape UI layout | — (cabin and player character stay box placeholders; replaced in S2 and S5) | Walking the aisle on a phone and switching the view | yes | Done (play check 2026-12-14) |
| S1 | Physics engine decision (ammo.js vs Rapier, recorded as an ADR), grab / throw / hit, `loose` and `breakable` objects | every grabbable / throwable / breakable object it adds, with chunky pre-split pieces | Play check: does throwing feel good | yes | Built; play check pending |
| S2 | NPC basics (calm, surprised, panic, knocked out), ragdoll switch and recovery | the 2.5-head cartoon character (player and passengers share it): face, eyes, hands, knock-out stars and X eyes | Play check: is sending passengers flying funny | yes | Built; play check pending |
| S3 | Rules engine + 10 tags, liquids and slippery floor, situation button | liquids, slippery puddles, coffee pot, overhead bin doors, situation-button highlight | First chain (coffee → slip) works | — | Done (built and checked in the browser; no play check for this Sprint) |
| S4 | Chaos score, combo, indirect damage, slow-motion replay | score pop-ups, combo display, slow-motion/replay presentation | Play check: dopamine | yes | Built and checked in the browser; play check pending (S4 NOTES) |
| S5 | Whole plane (cockpit to cargo hold), tilt / turbulence / cabin pressure systems | the whole plane in final look: seats with headrests and armrests, bins, galley, toilets, cockpit, cargo hold, warm cabin lighting, clouds outside | Knocked-out captain → tilt chain works | — | Done (built and checked in the browser; no play check for this Sprint) |
| S6 | Suppression gauge, cabin crew and security, round end and result screen | cabin crew and security characters, suppression gauge, result screen | One round runs from start to finish | — | Done (built and checked in the browser; no play check for this Sprint) |
| S7 | Random start conditions, mission pool, the six big events | start-condition variations (night lighting, weather), mission cards, big-event cinematics | Every round feels different | — | Done (built and checked in the browser; no play check for this Sprint) |
| S8 | Settings menu complete, first-play guide complete, save v1 settled, quality settings | quality-level pass over everything (shadows, debris lifetime, ragdoll count, resolution) | **Airplane trial build finished** | yes | Built (browser checks pass); waiting for the phone play check |
| S9+ | Meta (unlocks, chaos encyclopedia), train, ship | each new stage, costume and item in its final look | Decided after the trial build review | — | Planned |

Art: there is no separate art Sprint (decided 2026-12-14). Each Sprint builds what it introduces in the PRD 11 look; the column above says what that is. S0's box cabin and character are the only placeholders, replaced in S2 (character) and S5 (cabin).

Standard features are planned in from S0 (AGENTS.md): the settings menu and the guide card exist from S0; guide steps 2–5 complete once their Sprints wire the signals (S2 thrown passenger, S3 bin and coffee, S4 combo).
