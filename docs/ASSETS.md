# Third-party assets

Every file the game ships that was not made in this repository, with its source and licence. Add a row before a new
asset is committed; only licences that allow commercial use and modification without attribution conditions we cannot
meet (CC0 preferred) are accepted.

| What | Files | Source | Licence | Notes |
|---|---|---|---|---|
| Characters (13 models: female a–f, male a–g), their skeleton (root, torso, head, arms, legs) and 12 animation clips | `public/models/characters/*.glb`, `public/models/characters/colormap.png` | **Mini Characters 2.0** by Kenney — <https://kenney.nl/assets/mini-characters> (downloaded 2026-12-15) | CC0 1.0 (public domain); the pack's `License.txt`: "Mini Characters (2.0) Created/distributed by Kenney (www.kenney.nl) … License: (Creative Commons Zero, CC0)" | Prepared with `tools/prepare_characters.mjs` (animations stripped from each model; one `animations.glb` holds the clips; unused nodes removed). At runtime the meshes are refitted to the game's body proportions and the shirts recoloured per passenger type (`src/game/character-models.ts`). Credit is not required; we credit Kenney here anyway. |

Everything else in the picture is generated in code: the cabin, seats, bins, windows, galley, toilets, cockpit, carts
and props are vertex-coloured meshes from `src/game/mesh-kit.ts` (`src/game/cabin-models.ts`, `objects-view.ts`,
`fixtures-view.ts`, `plane-view.ts`); carpet, fabric and floor patterns are canvas textures drawn at start; the
lighting environment is a procedural sky cube. The UI uses the system font.
