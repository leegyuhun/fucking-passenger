# Sprint 2 — passengers: calm, surprised, panic, knocked out; ragdoll and recovery

## 요청 원문 / Request (verbatim, 2026-12-15)

````
현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다
````

The user asked for every planned Sprint to go ahead and will play-check at the end. Play checks of S1 and S2 are
therefore asked together later; this Sprint does not wait for S1's gate (recorded in S1 NOTES).

## 계획 / Plan
Done when (ROADMAP): the user plays it on a phone and says sending passengers flying is funny.

1. **The 2.5-head cartoon character (art per Sprint), shared by the player and the passengers.** Six parts — torso,
   head, two arms, two legs — sized by `data/character.json`; face with eyes, pupils, brows, nose, mouth and hair;
   hands and shoes; expressions per state (calm, sleepy, surprised, panic) and the knock-out look: X eyes and three
   yellow stars circling the head. The S0 box avatar is replaced.
2. **Pure pose (`src/sim/character.ts`).** One function turns a pose (root, yaw, lean, arm/leg angles) into the six part
   transforms. The renderer and the ragdoll both use it, so a ragdoll starts exactly where the posed body was.
   Walking, sitting, flailing and getting-up poses are pure functions too.
3. **Passengers (`data/npcs.json`, `src/sim/npc.ts`).** Types with personality numbers (ordinary, coward, sleeper),
   looks, and placements on seats. State machine `calm → surprised → panic`, `knocked out → getting up → calm` driven
   by a noise field (소란도, PRD 4.1): hits, breaks, knock-outs, throws and landings make noise that fades with distance
   and time. Panicking passengers leave their seat and run up the aisle away from the noise, then walk back and sit.
4. **Ragdoll (`src/physics/passengers.ts`).** Every passenger has six bodies joined by ball joints (disabled while
   upright) and one kinematic upright body (torso + head) that follows the pose. Knock-out switches to the ragdoll with
   the pose's transforms and a velocity; recovery switches back. A thrown object or a flying ragdoll that hits an
   upright passenger knocks them out when it is fast and heavy enough (`knockout.minSpeed`, `knockout.momentum`).
   Quality caps how many ragdolls simulate at once (`ragdollMax`, the oldest resting one freezes in place).
5. **Verbs on passengers.** Hit knocks a passenger out and sends them flying; grab picks a passenger up (they dangle),
   a second press throws them along the arc. Guide step 2 ("승객 하나 잡아서 던지기") now completes on any thrown passenger.
6. **Save:** no change.

Check: unit tests (pose, state machine, noise, data), physics tests in Node (punch knocks out and the ragdoll lands,
thrown bottle knocks out a seated passenger, a thrown passenger knocks out another, recovery returns them upright, the
ragdoll cap), `npm run check`, `npm run test:browser` (grab and throw a passenger, guide step 2, hit knocks out), then the
phone play check "승객 날리는 게 웃긴가" with S1's.

## 바꾼 것 / Changed
- **Character (art per Sprint):** `data/character.json` + `src/data/character.ts` (sizes, mass split that must add up
  to 1, walk/seat pose numbers, the player's look); `src/sim/character.ts` (pose → six part transforms, ragdoll joints
  matching the pose, stand / seat / startle / flail poses, get-up blend); `src/game/character-view.ts` (rounded shirt
  torso with shorts, big head with eyes, pupils, brows, nose, mouth, four hair styles, hands, shoes; faces calm /
  sleeping / surprised / panic; X eyes and three yellow stars circling the head when knocked out; per-character
  materials for fading). The S0 box avatar in `src/game/scene.ts` is gone; the player is this character.
- **Passengers:** `data/npcs.json` + `src/data/npcs.ts` (types ordinary / coward / sleeper with thresholds and speeds,
  eight looks, twelve seats — refused when a seat is taken by another passenger or an object —, noise, knock-out,
  rest, get-up, ragdoll numbers); `src/sim/npc.ts` (noise field ring, state machine, routes out of the seat block,
  along the aisle and back into the seat, flee target, knock-out rules, standing passengers block the player).
- **Ragdolls:** `src/physics/passengers.ts` (kinematic upright torso + head per passenger, six-part ragdoll with ball
  joints, knock-out from the drawn pose, carry by the torso with dangling limbs, throw, recovery, launched timer,
  hard-landing noise, ragdoll cap: past `quality.ragdollMax` the oldest still ragdoll turns into fixed bodies where
  it lies); `src/physics/groups.ts` (collision groups and collider owners); `src/physics/world.ts` (collision events:
  an upright passenger hit by something launched, fast on its own and relative to them, and heavy enough is knocked
  out; launched objects pass their launch on to what they hit; noise event ring for breaks, knock-outs, landings).
- **Verbs on passengers** (`src/game/run.ts`): grab / throw / hit pick objects and passengers alike (passengers win at
  a similar spot: `interaction.passengerPreference`); upright passengers are aimed at by the head, lying ones by the
  torso, flying ones not at all; carried passengers hang lower, farther and to the right in 1st person
  (`interaction.holdPassenger.firstSide`). Passengers hiding the player or the target turn see-through in 3rd person
  (`src/sim/camera.ts` `sphereBlocks`). Guide step 2 counts thrown passengers. Debug: snapshot `npcs`,
  `__fp.npc(i)`, `__fp.parts(i)`, `__fp.place(x, z, yaw)` (checks only).
- **Data:** `data/quality.json` gains `ragdollMax` (4 / 7 / 12); `data/interaction.json` gains `passengerPreference`,
  `holdPassenger` and `firstSide`.
- **Docs:** `docs/design/CONTROLS.md` (Passengers section), `docs/architecture/MODULES.md`, `docs/TRACEABILITY.md`
  (FR-07 Partial), `ROADMAP.md`, `tests/README.md`.

## 확인한 것 / Checked
- Found while building and fixed (each with a test):
  - Rapier 0.19 kept meeting colliders of a disabled body: the knocked-out passenger's own upright body held the
    ragdoll in the air. Disabled bodies' colliders (upright bodies, broken objects, idle pieces and ragdoll parts) now
    also leave every collision group.
  - A panicking passenger who shoved a suitcase and then turned was "hit" by it and knocked out, and that chained
    through the cabin. Only launched things knock out now (thrown, punched, a flying knocked-out passenger, or what
    those hit), and the speed must be high on its own and relative to the passenger (two tests).
  - Walking back to the seat oscillated at the seat line; passengers could only be grabbed from in front (the seat
    back hid the torso); objects in the aisle always won the target over passengers.
- `/code-review` (medium) found four problems, all fixed with tests:
  - a passenger grabbed again within the throw grace got their collisions back while held (the grace end overwrote
    the held groups);
  - the ragdoll cap could freeze a ragdoll in mid-air (quality changed the game): only ragdolls lying still freeze
    now, the count may stay over the cap until one lies still, and the check runs after every step;
  - a running passenger's shove could push the player into a seat block and counted as walking for guide step 1: the
    shove now comes before the movement step and its collision pass, and is not counted;
  - parts of one passenger not joined to each other (arm and leg, arm and head) collided and kicked apart at the
    knock-out: a Rapier contact filter hook now drops every contact between parts of the same passenger.
- `npm run check` passes; `npm run test:browser` 41/41 (fresh-profile run, SwiftShader; not device or performance
  evidence). The S1 smoke step that walks 3 m now holds the stick longer, and the guide check after the passenger throw
  walks first, since step 1 has to finish before the throw can count.
- Screenshots in a scripted session: passengers seated calmly; a punched passenger flies with X eyes and stars; the
  thrown passenger lands in the aisle and gets up; the cabin panics (all faces visible, no page errors).

## 남은 것 / Open
- **Play check (deferred):** "승객 날리는 게 웃긴가" on the phone, together with S1's "던지는 손맛". The user asked to
  run every planned Sprint first and check at the end: "현재 계획되어있는 부분 다 진행해줘 마지막에 확인할게 자러간다".
- Passengers walk the aisle around each other only by shoving (no crowding or queueing yet; S6 crew and crowding).
- Ragdoll and character art are first versions; tuning waits for the play check.
