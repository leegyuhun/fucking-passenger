# Workflow

The operational detail of [AGENTS.md](../AGENTS.md). One unit of work (a Sprint row in [ROADMAP](../ROADMAP.md), a fix or a feature) goes through five steps.

## 1. Plan
Write a few lines at the top of `docs/sprints/sprint-NNN/NOTES.md` (or `docs/notes/<topic>.md` for work outside a Sprint): what will be done, which modules/data/save it touches, and how it will be checked. Read only the PRD sections, design docs and code that the change touches.

## 2. Implement
Write the code and its tests together, following the code rules in AGENTS.md. Tunable values and game tables go into `data/` with a validating loader in `src/data/`. Logic that can be pure goes into `src/sim/` and gets unit tests. Update the affected `docs/design/*` or `docs/architecture/*` file when behaviour or an API changes. A save-structure change follows the save rules in AGENTS.md (version bump, migration, old-fixture test).

## 3. Test
Run `npm run check`. Add or extend unit tests for new behaviour and for every fixed bug. Run `npm run test:browser` when controls, layout, boot or the settings/guide UI changed (it builds the game, drives it in headless Chromium with emulated touch, and leaves screenshots in `docs/sprints/sprint-NNN/evidence/`, which is git-ignored).

## 4. Play
When the change is visible or affects controls, run it (`npm run dev`, phone on the same Wi-Fi) and let the user play. How to reach the dev server from a phone: [docs/design/CONTROLS.md](design/CONTROLS.md#playing-on-a-phone). The user says what they felt; that is recorded verbatim in NOTES. A first-time core interaction needs the user's "괜찮다" (or equivalent) before moving on. Measure performance only if play feels stuttery or the change is obviously heavy.

## 5. Commit
Commit when `npm run check` passes. Then the next Sprint may start: there is no separate audit or final validation step.

## NOTES.md (one per Sprint)
Three sections, kept short:
- **바꾼 것 / Changed** — what was built or changed, with file paths.
- **확인한 것 / Checked** — test results, play-check answers (verbatim), any measurement.
- **남은 문제 / Open** — known issues and ideas carried forward, each with the Sprint expected to handle it.

No other per-Sprint reports are required.

## Review
For a large or risky change, run `/code-review` once before committing. Otherwise no separate review.

## Decisions (ADR)
Write an ADR in `docs/decisions/` only for hard-to-reverse decisions (save structure, engine, physics engine, persistence format). Everything else is a line in NOTES or the relevant design/architecture doc.

## Traceability
[TRACEABILITY.md](TRACEABILITY.md) is a single table of PRD requirement IDs → Sprint → status. Update a row's status when a Sprint finishes the requirement.
