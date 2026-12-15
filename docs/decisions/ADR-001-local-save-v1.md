# ADR-001: Local save v1 in localStorage

- Status: accepted (S0, 2026-12-14)
- Context: PRD FR-14 asks for a local save with a version field and migrations. S0 needs to keep device preferences
  (the chosen view, quality, FOV, shake) across reloads, and the first-start view default must be remembered once.
- Decision:
  - One JSON record per build channel in localStorage: `fucking-passenger-save-dev` (dev server) and
    `fucking-passenger-save-release` (built pages), so testing never touches a played save.
  - The record carries `schemaVersion`. `src/save/schema.ts` (pure) parses strictly: exact keys and value ranges, an
    n → n+1 migration chain for older versions, a refusal for newer versions.
  - A newer save is never overwritten (the session runs on defaults and does not write). A broken save is copied to
    `…-corrupt` before play starts fresh.
  - "처음부터 하기" sets `fucking-passenger-restart-<channel>`; the next boot removes the save and the guide flag before
    opening the save, then clears the flag.
- Consequences: saves stay small (preferences now; per-stage records and unlocks later). If a later Sprint needs larger
  data (replays, encyclopedia images), it writes a new ADR (IndexedDB) and migrates; the version and fixture rules in
  AGENTS.md apply either way.

## Addendum (S8, 2026-12-15): v1 settled for the airplane trial build
- The trial build keeps v1 as it is: device preferences only. A round (score, missions, events) is not saved — a
  round lasts five minutes and the PRD's records, unlocks and encyclopedia are meta features of S9+ (FR-13).
- The first save change after the trial (records, unlocks) is v2 with a `1 → 2` migration and a v1 fixture test, per
  AGENTS.md. `tests/fixtures/save/` keeps the v1 fixtures unchanged.
