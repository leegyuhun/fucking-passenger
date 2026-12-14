# Requirement IDs

One table: PRD requirement → Sprint(s) → status. Status values: **Done** (built and checked in that Sprint), **Partial** (part built, rest planned in the listed Sprints), **Planned**. Tests are in `tests/unit/` (unit) and `tests/browser/smoke.mjs` (browser).

| ID | Requirement (PRD PART 2) | Sprint | Tests | Status |
|---|---|---|---|---|
| FR-01 | Movement and camera: joystick/WASD, jump, hang, climb; instant 1st/3rd person switch; 3rd-person wall pull and see-through occluders; FOV and shake settings | S0, S1, S5 | camera, movement, input, smoke | Partial (S0: walk/run, jump, standing on seats, view switch, wall pull, see-through, FOV setting; hang/climb later; shake has its setting, no effect yet) |
| FR-02 | Orientation: portrait/landscape detection, UI relayout, default view per orientation on first start, game keeps running while rotating | S0 | layout, camera, smoke | Done (S0; play check passed 2026-12-14) |
| FR-03 | Interaction: 18 verbs, situation button picking the best nearby target, grab/throw arc | S1, S3, S5+ | interact, rules, physics, smoke | Partial (S1: grab, throw with arc preview, hit; S3: the situation button (label, highlight, interest × facing × nearness) with spill and open; S5: yank the yoke, switch the autopilot off, smash a window; play check pending; the other verbs S6+) |
| FR-04 | Tags and rules engine (`verb + tag → result`), area effects | S3, S5 | rules, bins, data, smoke | Partial (S3: the PRD 3.2 tags, `trigger + tag → effects` table with verbs and events, slippery puddles as the first area effect; fire, suction and flooding S5) |
| FR-05 | Environment systems as modules chained by an event bus | S3, S5, S7 | flight, rules, smoke | Partial (S3: liquids; S5: autopilot and tilt, turbulence, cabin pressure (breaches, oxygen masks), chained through rule events `knockedOut`, `lurch`, `suction`; fire, water, electricity and the seatbelt sign with S7's big events) |
| FR-06 | Destruction with pre-split pieces, pooled debris, detach thresholds | S1, S3 | physics, interact, objects | Partial (S1: break speed per type, pre-split pieces, pooled debris with quality lifetime; detach S3) |
| FR-07 | NPC state machine, personalities, ragdoll and recovery, aisle pathfinding | S2, S3, S6 | npc, passengers, rules, smoke | Partial (S2: calm / surprised / panic / knocked out / getting up, three personality types, noise field, ragdoll switch and recovery, walking back to the seat along the aisle; S3: strolls, slipping; play check pending; anger, fighting back and crowding S6) |
| FR-08 | Suppression gauge | S6 | — | Planned |
| FR-09 | Chaos score, combo, indirect damage, chain count | S4 | scoring, passengers, smoke | Done (S4: score events, 3 s combo ×1/×2/×3/×5, chain depth through spread, knock-outs and puddles, indirect ×2/×3, pop-ups; play check pending) |
| FR-10 | Replay ring buffer, slow motion, highlights | S4, S6 | scoring, smoke | Partial (S4: 3 s ring buffer of everything drawn, slow-motion replay from an orbiting camera on a chain of depth 4+; highlights on the result screen come with S6) |
| FR-11 | Round setup: random start, 3 missions, 4 endings, result screen | S6, S7 | — | Planned |
| FR-12 | Big events | S7 | — | Planned |
| FR-13 | Meta: unlocks, costumes, abilities, items, encyclopedia, achievements, records | S9+ | — | Planned |
| FR-14 | Local save with version field and migration | S0, S8 | save | Partial (S0: v1 preferences, migration chain, fixtures) |
| FR-15 | Standard features: settings menu (quality, default view, FOV, shake, guide again, restart) and first-play guide | S0, S8 | save, tutorial, smoke | Partial (S0: full settings menu and guide card; S2: step 2 completes on a thrown passenger; S3: step 3 on an opened bin, step 4 on anyone slipping; S4: step 5 on a 3 combo) |
| NFR-01 | Performance: 60 FPS goal, 30 floor on mid-to-upper phones; 3 quality levels | S0, S8 | data | Partial (S0: three levels change pixel ratio and shadows; S1: debris lifetime and count; S2: how many ragdolls simulate at once) |
| NFR-02 | Pooling | S1+ | physics | Partial (S1: debris pieces from a fixed pool; S2: ragdoll bodies made once per passenger, noise events in fixed rings; S3: puddles from a fixed pool) |
| NFR-03 | Data-only extension | S0+ | data, rules, check_dependencies | Partial (S0: loader pattern and checks for every table; S3: behaviour from tags through the rules table — a new liquid container or bin luggage is data only; S5: fixtures, zone placements and the cockpit crew are data) |
| NFR-04 | Pure, tested rules/score/gauge modules | S0+ | check_dependencies | Partial (S0: `src/sim/` purity enforced; S1: physics world without browser globals, tested in Node) |
| NFR-05 | Readability in chaos | S1, S4, S6 | camera | Partial (S1: grab-target marker, seats hiding the target fade, over-the-shoulder 3rd person; S2: passengers hiding the player or the target fade, knock-out stars; S4: pop-ups say what happened and why it scored) |
