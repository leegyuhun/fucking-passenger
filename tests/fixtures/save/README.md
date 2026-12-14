# Save fixtures

Old-version saves exactly as a build of that version wrote them. AGENTS.md: every save version bump adds the previous
version's fixture here and a test in `tests/unit/save.test.ts` that loads it through the migration chain. Never edit a
fixture after its version shipped.

| File | Version | Content |
|---|---|---|
| v1-first-start.json | 1 | fresh save: view not chosen yet |
| v1-chosen.json | 1 | the player picked 1st person, high quality, FOV 90, shake off |
| newer-v2.json | 2 (future) | a save from a newer build: must be refused and left untouched |
