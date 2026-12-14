# Development Roadmap

From PRD PART 4 (airplane trial build first). Each Sprint follows [docs/HARNESS_WORKFLOW.md](docs/HARNESS_WORKFLOW.md) (plan → implement → test → play → commit) and may start once the previous Sprint's `npm run check` passes and its NOTES are committed. Requirement IDs are in [docs/TRACEABILITY.md](docs/TRACEABILITY.md).

| Sprint | Goal (PRD PART 4) | Done when | Play check | Status |
|---|---|---|---|---|
| S0 | Repo, rules and skeleton: one economy-class section (aisle + seats), character movement, 1st/3rd person switch, portrait/landscape UI layout | Walking the aisle on a phone and switching the view | yes | Built; play check pending |
| S1 | Physics engine decision (ammo.js vs Rapier, recorded as an ADR), grab / throw / hit, `loose` and `breakable` objects | Play check: does throwing feel good | yes | Planned |
| S2 | NPC basics (calm, surprised, panic, knocked out), ragdoll switch and recovery | Play check: is sending passengers flying funny | yes | Planned |
| S3 | Rules engine + 10 tags, liquids and slippery floor, situation button | First chain (coffee → slip) works | — | Planned |
| S4 | Chaos score, combo, indirect damage, slow-motion replay | Play check: dopamine | yes | Planned |
| S5 | Whole plane (cockpit to cargo hold), tilt / turbulence / cabin pressure systems | Knocked-out captain → tilt chain works | — | Planned |
| S6 | Suppression gauge, cabin crew and security, round end and result screen | One round runs from start to finish | — | Planned |
| S7 | Random start conditions, mission pool, the six big events | Every round feels different | — | Planned |
| S8 | Settings menu complete, first-play guide complete, save v1 settled, quality settings | **Airplane trial build finished** | yes | Planned |
| S9+ | Meta (unlocks, chaos encyclopedia), train, ship | Decided after the trial build review | — | Planned |

Standard features are planned in from S0 (AGENTS.md): the settings menu and the guide card exist from S0; guide steps 2–5 complete once their Sprints wire the signals (S1 throw, S3 bin and coffee, S4 combo).
