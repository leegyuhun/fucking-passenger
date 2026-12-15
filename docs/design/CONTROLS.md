# Controls and camera

Current behaviour (S0, S1) and the rules later Sprints keep. Numbers live in `data/input.json`, `data/camera.json`,
`data/controls.json`, `data/movement.json` and `data/interaction.json`; the logic is pure (`src/sim/input.ts`,
`src/sim/camera.ts`, `src/sim/layout.ts`, `src/sim/movement.ts`, `src/sim/interact.ts`) and unit-tested.

## Views (PRD 6.1)

| | 1st person | 3rd person |
|---|---|---|
| Camera | at the eyes (`firstPerson.eyeHeight`), looks where the player looks | behind and above the character on an orbit (`thirdPerson.<orientation>.distance`, `pitchDeg`), over the right shoulder (`shoulder`, S1: the big head no longer hides what is right in front), aimed a little above it (`lookLiftDeg`) so the character stands low on screen with the way ahead visible. S9: far enough back (4.4 m portrait, 4.2 m landscape, a shallow pitch under the 2.4 m ceiling) that the character takes at most a third of the screen height |
| Body | head hidden; own arms (the player's model, drawn smaller this close to the eye) at the bottom corners, reaching forward for a punch or a throw, lifted while carrying | whole character, animated (idle, walk / run by speed, jump, fall, carry, punch, throw) |
| Heading | the body faces the look direction | the body turns toward where it walks; after `followDelaySeconds` without a manual look, while moving, the camera swings behind it (`followRate`) |
| FOV | player setting (`fovOptions`, default `fovDefault`) | fixed `thirdPerson.fovDeg` |

- **Switching:** the view button (top right) or `V` switches at once. Yaw is kept, so the player looks the same way.
- **Default:** the first start picks portrait → 3rd person, landscape → 1st person (`camera.defaults`, also asserted by
  `tools/check_data.mjs`) and saves that choice; afterwards the saved choice wins whatever the orientation. Restart
  ("처음부터 하기") erases it, so the orientation default applies again.
- **Walls (3rd person):** a line from the pivot (`pivotHeight` above the feet) to the wanted camera position is tested
  against the walls, bulkheads, floor and ceiling grown by `wallMargin`; the camera stops at the first hit, never closer
  than `minDistance`. Closer than `avatarFadeStart` the character fades, fully hidden at `avatarFadeEnd`.
- **See-through (3rd person):** seats, seat backs and bins between the camera and the character's head or chest, or
  between the camera and the grab target / held object (S1), or within `nearFade` of the camera (S9: the camera never sits inside one and fills the screen with one colour), fade to `fadeOpacity` over `fadeSeconds` and come back the same way. Which parts block and which
  fade is a flag per cabin part (`src/sim/cabin.ts`): structure blocks, furniture fades. Passengers within `peopleClearance` of the line from the camera to the character (the narrow
  portrait view makes a head beside it look huge) or within `peopleNearFade` of the camera fade the same way; a loose object near the camera is hidden.

## Touch layout (PRD 6.2)

Computed by `controlLayout(width, height, safeArea, controls)`; every button at least `minTouchPx` (44), inside the safe
area, none overlapping (tested on 360×640 up to 1280×720 in both orientations). Turning the phone only re-runs the
layout: the game keeps running, the view does not change. S9: the layout uses the visible part of the page (a mobile
toolbar can cover the bottom) and keeps at least `minBottomInsetPx` under the bottom row even when the browser reports
no safe-area inset, so the jump button is never cut at the edge.

```
Portrait (one hand)                    Landscape (two hands)
┌──────────────────────[3인칭][설정]┐   ┌──────────────────────────────────[1인칭][설정]┐
│  look zone: drag to look around  │   │                  │ look zone: drag to look    │
│  (upper part, below the top bar) │   │                  │ (rest of the right side)   │
│                                  │   │ stick zone       │                            │
│                    [때리기][잡기] │   │ (lower left)     │             [때리기][잡기] │
│ stick zone         [점프][ 상황 ] │   │                  │             [점프][ 상황 ] │
└──────────────────────────────────┘   └───────────────────────────────────────────────┘
```

- **Floating stick:** a finger landing in the stick zone becomes the stick's centre (kept `edgeMarginCssPx` from the
  edges); dragging up to `radiusCssPx` gives full speed, inside `deadZone` nothing. Up to `runThreshold` the character
  walks with speed proportional to the stick, beyond it runs. A second finger in the stick zone does not steal it.
- **Look drag:** a finger landing in the look zone turns the camera (`look.touchDegPerPx`); pitch is clamped to
  `camera.look`. Dragging right turns right, up looks up. On narrow phones the stick zone stops short of the button
  cluster.
- **Buttons** act on press (pointerdown), never start the stick or a look drag, and work with several fingers at once.
  - 상황 (situation, the big one): label and action follow the most interesting target nearby (S3); S0 shows "주변에 없음".
  - 잡기 / 던지기, 때리기, 점프: see [Grab, throw, hit](#grab-throw-hit-s1). Landscape gets 발차기 (kick) when kick exists.
  - Not built yet → a short toast says which Sprint brings it.
- The guide card sits in the upper middle under the top buttons; it never covers the stick, the cluster or the character.

## PC (PRD 6.2)

| Input | Action |
|---|---|
| W A S D / arrows | move (camera-relative) |
| mouse | look — click the game once to capture the pointer, Esc releases it; without capture, drag with the left button |
| left click (captured) | hit (the first click only captures the mouse) |
| right click | grab / throw (also before the mouse is captured) |
| E | situation action |
| Space | jump |
| V | switch 1st / 3rd person |

## Grab, throw, hit (S1)


- **Target:** the nearest loose thing within `grab.reach` of the chest (`chestHeight`) inside a horizontal cone
  (`grab.coneDeg`) around where the player faces (1st person: the view; 3rd person: the character's heading); things
  straight ahead win over things at the edge. A bobbing yellow arrow marks it (smaller when the camera is close).
- **잡기 / right click:** picks the marked thing up. It is carried in front of the chest (3rd person) or in front of and
  below the eye (1st person), pulled back toward the chest when it would sit inside a seat or wall. The button turns
  orange and reads **던지기**; white dots show the throw arc (`throw.arcPoints`, stopping at the first thing it hits).
- **던지기 (same button again):** throws along the view (yaw; pitch = look pitch + `throw.liftDeg`, clamped) at
  `throw.speed.light / normal / heavy` by the object's tags, tumbling (`throw.spin`). In 3rd person the character turns
  to the throw. The thrown thing passes through the player for `throw.ignorePlayerSeconds`. No hold or long press.
- **때리기 / left click:** punches the best target within `hit.reach` / `hit.coneDeg` with `hit.impulse` (a little lift,
  `hit.upFraction`); a breakable breaks when the punch changes its velocity by its break speed; light unbroken things
  are not sent faster than `hit.maxSpeed`. Cooldown `hit.cooldownSeconds`. The right arm swings either way.
- **Breaking:** any impact that changes a breakable's velocity by its `break.speed` in one physics step (apart from
  gravity) breaks it: a punch, a throw into a wall or another object, a fall from high enough (a fall off a seat does
  not). It is swapped for its pre-split pieces, which fly out and shrink away after the quality level's debris time.
- **Walking into things** shoves them aside (a kinematic capsule follows the player); the player is not blocked by them.

## Passengers (S2)

- **Targets too.** Passengers are grab and hit targets like objects: the marker floats over the head of the best one.
  A seated passenger is aimed at by the head (it shows over the seat back), one lying down by the torso; a passenger
  flying through the air is not a target.
- **잡기:** picks the passenger up by the torso (they are knocked out, arms and legs dangle). 3rd person: in front of
  the chest (`holdPassenger`); 1st person: lower, farther out and to the right (`firstSide`) so they do not fill the
  view. **던지기** throws them like an object (speed class from the passenger type's `weight`), tumbling slower.
- **때리기:** knocks the passenger out and sends them flying (`knockout.hitSpeed` forward, `hitUp` up); a punch on
  someone already down pushes them again.
- **Knock-out:** ragdoll, X eyes and three stars circling the head. Once the body has lain still (`rest`) for the
  type's `knockoutSeconds`, they get up where they lie (`getUpSeconds` blend), panic, and later walk back to their seat.
- **Impacts:** a thrown thing that hits an upright passenger knocks them out when it is at least `knockout.minSpeed`
  fast and speed × mass reaches `knockout.momentum` (a bottle or a thrown passenger does, a pillow does not).
- **Noise (소란도):** hits, breaks, knock-outs, throws and hard landings make noise that fades with distance and time.
  Each passenger type has its own thresholds: surprised (hands up, round eyes), then panic (arms waving, running up
  the aisle away from the noise). Sleepers barely react; cowards panic at a little.
- Standing passengers block the player; seated ones sit inside the seat block. In 3rd person a passenger between the
  camera and the player (or the marked / held thing) turns see-through.

## Situation button, liquids and bins (S3)

- **상황 (E on PC).** The big button names what it would do now ("커피포트 쏟기", "짐칸 열기") and glows; an orange
  ring marks the thing. It picks among everything within `interaction.situation.reach` that a situation verb applies
  to (verbs in `data/rules.json`): the more interesting verb wins at a similar spot, and what is in front wins over what
  is beside or behind (`src/sim/situation.ts`). A held liquid container comes first. Nothing near: "주변에 없음".
- **Rules, not scripts.** What a verb or event does to a thing follows from its tags (`rules.json`): spill or break +
  `liquid` → a puddle and the container is empty; open + `container` (the bins) → the door swings up and the luggage
  tips out toward the aisle (launched: it knocks out whoever sits below); hit or slip + `person` → knocked out.
- **Spill.** Pours onto the floor in front of the player; standing in the aisle, the puddle stays in the aisle where
  people walk. An empty pot is not offered again.
- **Puddles** spread, stay slippery for `liquids.lifeSeconds` and dry up. A walking or running passenger who steps in
  one slips: feet forward, tumbling back, knocked out (and launched, so they can knock others over). The player
  slides: on a puddle the stick only slowly steers (`liquids.playerGrip`).
- **Strolls.** Calm passengers (not sleepers) now and then walk to an end of the aisle and back to their seat, so a
  puddle in the aisle finds someone sooner or later.
- Guide step 3 counts bins the player opens; step 4 counts anyone slipping.

## Chaos score, combo and replay (S4)

- **Score** (top left). Every incident scores (`data/scoring.json`): 와장창 (something breaks), 기절 (someone is
  knocked out), 미끄덩 (someone slips), 짐칸 오픈, 쏟았다. A pop-up rises from where it happened with the points, what
  it was and, for indirect damage, "간접 피해 ×n".
- **Indirect damage.** What the player does directly is step 1 of a chain; what that sets off is step 2, and so on
  (a thrown suitcase hits a backpack: step 2; the backpack knocks someone out; their flying body knocks over a cart:
  step 3; a puddle the player spilled makes a slip step 2). Step 2 scores ×2, step 3 and deeper ×3.
- **Combo.** Incidents less than `comboSeconds` (3 s) apart build a combo; the pill shows "n콤보 ×m" with a bar for the
  time left. ×1, ×2 from 3, ×3 from 6, ×5 from 10. Each scoring blip sounds higher as the combo climbs.
- **Slow-motion replay.** A chain reaching step 4 replays its last 1.2 s at half speed from a camera swinging along the
  aisle, with a letterbox and "리플레이"; the game waits and presses are dropped meanwhile. At most one every
  `cooldownSeconds`.
- Guide step 5 completes on a 3 combo.

## The whole plane (S5)

- **Zones**, nose to tail: cockpit (two pilots, yokes, autopilot, console screens), galley (counters, meal carts, coffee
  pots), economy, two toilets, cargo hold (suitcases, pet cages, a golf bag, mysterious boxes). The doors between zones
  are open; passengers stay in economy, the pilots in the cockpit.
- **Situation button in the cockpit:** "조종간 꺾기" (the plane banks hard to that side with turbulence), "자동조종
  끄기". **By a window:** "창문 깨기".
- **Autopilot and tilt.** The autopilot flies while a pilot sits at the controls. Knocking a pilot out makes it let go
  (rules: `knockedOut` + `pilot`); with nobody flying the plane drifts into a 24–34° bank, nose a little down. A pilot
  back in the seat levels it after a moment, and the autopilot comes back on. A tilt past `launchDeg` scores 기우뚱!
  one step deeper in the chain than what caused it; loose things slide (and count as launched, so they knock people
  over), standing passengers fall (rules: `lurch` + `person`), the player slides, the camera leans with the roll.
- **Turbulence** comes now and then (and with a yanked yoke): the camera shakes (off with 화면 흔들림), loose things jump,
  strong turbulence throws standing passengers over.
- **Breaches.** A broken window pulls loose things and people toward it (rules: `suction`); things that reach it leave
  the plane (창밖으로!), people near it are knocked off their feet, the player is pulled. Oxygen masks drop over every
  row with the first breach. A breach lasts `breach.seconds`.

## The round, the gauge and the result (S6)

- **A round** lasts 5 minutes (`round.seconds`); the clock sits in the score pill and turns red for the last 30 s.
- **Suppression gauge** under the score (with its stage name). Every incident raises it (`suppression.rise`), each
  catch raises it more; after `quietSeconds` without trouble it sinks slowly.
- **Who comes after you.** From 25 % the two flight attendants, from 50 % the security officer, from 75 % ordinary
  passengers (cowards and sleepers never). They walk the whole plane to the player; one that reaches the player catches
  them (the gauge jumps, the player is shoved, that chaser waits a moment). Knock them out to buy time.
- **The end.** At 100 % a blanket drops over the player (제압당했다!); when the clock runs out the plane lands
  (착륙했다 — 운항 종료). Then the round's best moments (up to three, by points scored around them) replay — a tap on
  the big button skips one — and the result card shows the score, best combo, longest chain, knock-outs, broken things
  and things sent out of the window. "한 판 더" starts a new round.
- The guide card now sits below the score pill in portrait.

## Start, missions and big events (S7)

- **Start card** for `cardSeconds` (3 s): the weather and time of day, and the round's three missions; then it folds
  into the score pill's mission count. **One card at a time (S9):** a banner first, then the guide, then the start
  card, which waits (its time does not run) while the guide or a banner shows. The control hint steps aside while the
  guide or a banner shows. Banners are small, sit under the top row (never mid-screen) and last `bannerSeconds` (1.5 s). Night dims the cabin and puts more passengers to sleep; bumpy weather and storms bring turbulence
  more often and harder. The score pill counts missions done ("미션 1/3"); a finished mission shows a banner and its
  bonus.
- **Big events** (each once a round, a banner and a bonus):
  - 동물 대탈출 — open every pet cage in the hold (situation button "케이지 풀어주기"): the animals run loose and knock
    people over.
  - 슬라이드 대참사 — the emergency exit in front of the exit row ("비상구 열기"): the slide blows up across the aisle,
    knocks over whoever is there and lets the air out.
  - 엔진 화재 쇼 — something heavy sucked out of a broken window: flames outside, the captain's announcement, rough air.
  - 비상 착륙 — with both pilots down, a yoke offers "조종간 잡고 비상 착륙": ends the round (field, sea or highway).
  - 낙하산 탈출 — grab the parachute in the hold; with a window or the exit open, "낙하산 메고 뛰어내리기" ends the round.
  - 동체 분리 — enough breaches plus a hard tilt: the tail comes off and the round ends.
- An ending event plays out live for a few seconds with the controls off, then the highlights and the result card,
  which also lists the missions (☑ done) and the big events seen.

## Quality levels (S8)

The settings menu's 화질 switch (낮음 / 보통 / 높음) changes only how things look, never what happens:

| | 낮음 | 보통 | 높음 |
|---|---|---|---|
| pixel ratio (max) | 1 | 1.5 | 2 |
| shadows (soft, PCF) | off | on, 1024 px | on, 2048 px |
| SSAO + 4× MSAA (post frame) | off | off | on |
| debris lifetime / count | 3 s / 20 | 5 s / 40 | 8 s / 64 |
| ragdolls simulated at once | 4 | 7 | 12 |
| view distance (then a warm haze) | 10 m | 15 m | 40 m |

## Never stuck

Everything held (stick, keys, look drag, waiting presses) is released when the finger lifts or the pointer is
cancelled, the window loses focus (`blur`), the page is left (`pagehide`) or the tab is hidden (`visibilitychange`).
A long frame is clamped (`movement.maxDeltaSeconds`) so a resume never jumps the character through a seat.

## Movement in the cabin

The character is a cylinder (`radius`, `height`). Walls, bulkheads, seats, seat backs and bins are solid; the character
slides along them. It can jump (`jumpSpeed`, `gravity`), land on and walk over seat cushions (anything not higher than
`stepUp` above the feet counts as ground) and drop off again; the head stops at the ceiling.

## Playing on a phone

- **Always-on dev server (port 8089):** `deploy/install-dev-service.sh` installs `deploy/fucking-passenger-dev.service`, a
  systemd user service running `npm run dev:phone` (Vite on `0.0.0.0:8089`) from this working tree; it restarts on
  failure and survives logout and reboot. Code changes show up on reload. Status / restart:
  `systemctl --user status|restart fucking-passenger-dev`.
- **From anywhere:** the router forwards port 8089 and the host name is listed in `vite.allowed-hosts.local.json` (a JSON
  array, git-ignored), so the game opens at `http://<host name>:8089/`.
- **Same Wi-Fi only:** `http://<PC LAN address>:8089/`, or a one-off `npm run dev` on port 5173.
- The dev server saves under its own channel (`fucking-passenger-save-dev`), apart from built pages.
