// The game: walk the economy cabin, switch 1st/3rd person, turn the phone (S0); grab, throw and hit loose and breakable
// things (S1); passengers who get surprised, panic, run, get knocked out, fly as ragdolls and get up again (S2); the
// rules engine, liquids and slipping, overhead bins and the situation button (S3); the chaos score, combo, indirect
// damage, pop-ups, sound and the slow-motion replay of a long chain (S4); the whole plane (cockpit to cargo hold),
// autopilot and tilt, turbulence and cabin pressure (S5); the suppression gauge, crew and security coming after the
// player, the round's end, highlights and the result screen (S6).
// Wires the pure sim (movement, camera, layout, input, interaction, passengers) and the physics world to PlayCanvas and
// the DOM. The frame loop allocates nothing of its own (the physics engine returns small vectors when read).
import { Application } from 'playcanvas';
import { buildCabin } from '../sim/cabin';
import { avatarOpacity, dragLook, sphereBlocks, fadeToward, firstPersonPose, followHeading, initialView, markOccluders, newLook, newPose, orientationOf, thirdPersonPose, toggleView, type Orientation, type ViewMode } from '../sim/camera';
import { moveAxes, newInput, takeLook, takePress } from '../sim/input';
import { controlLayout, type ControlLayout, type Insets } from '../sim/layout';
import { newBody, stepBody, wishFromInput } from '../sim/movement';
import { hitDeltaV, hitImpulse, hitImpulseScale, holdPoint, pickTarget, swing, throwArc, throwPitch, throwVelocity } from '../sim/interact';
import { halfHeight, placeObjects, reachRadius } from '../sim/objects';
import { blendParts, characterReach, flail, HEAD, hipHeight, newPose as newBodyPose, PART_COUNT, seatPose, standPose, startle } from '../sim/character';
import { ARMS_MASK, JOINT_FLOATS, jointsFromPose, mixJoints, partsFromJoints } from '../sim/rig';
import { Animator, clipSet } from '../sim/animator';
import { cockpitGeometry, planeGeometry, flying, inSeat, faceOf, knockOut, NoiseField, npcGeometry, NPC_GET_UP, placeNpcs, punchKnock, pushOutOfNpcs, standUpAt, updateNpc, type NoiseKind } from '../sim/npc';
import { BROKEN, EV_BREAK, EV_GONE, EV_KNOCKOUT, EV_LAND, initPhysics, PhysicsWorld, RESTING } from '../physics/world';
import { RuleBook, situationLabel, type Rule, type Verb } from '../sim/rules';
import { Puddles, slips, slipSpin, slipVelocity } from '../sim/liquid';
import { pickSituation } from '../sim/situation';
import { Rng } from '../sim/rng';
import type { Box } from '../sim/geom';
import { rulesConfig } from '../data/rules';
import { liquidsConfig } from '../data/liquids';
import { binsConfig } from '../data/bins';
import { buildFixturesView } from './fixtures-view';
import { Score, type ScoreEvent, type Scored } from '../sim/scoring';
import { ReplayBuffer, type Track } from '../sim/replay';
import { scoringConfig } from '../data/scoring';
import { installScoreHud, SCORE_TEXT } from './score-hud';
import { installSfx } from './sfx';
import { Breaches, Flight } from '../sim/flight';
import { flightConfig } from '../data/flight';
import { fixturesConfig } from '../data/fixtures';
import { buildPlaneView } from './plane-view';
import type { Fixture } from '../sim/cabin';
import { HighlightPicker, Round, Suppression, type RoundEnd } from '../sim/suppression';
import { suppressionConfig } from '../data/suppression';
import { roundConfig } from '../data/round';
import { mixPlacements, MissionTracker, newStats, rollStart } from '../sim/start';
import { startConfig } from '../data/start';
import { missionsConfig } from '../data/missions';
import { BigEvents, type BigEvent } from '../sim/events';
import { eventsConfig } from '../data/events';
import { CARD_TEXT, installRoundCards } from './round-cards';
import { topCard } from '../sim/card-slot';
import { installResultScreen } from './result-screen';
import { Vec3 as PcVec3 } from 'playcanvas';
import type { Part } from '../sim/objects';
import type { Face } from '../sim/npc';
import { nextOption, nextQuality, type QualityLevel } from '../sim/quality';
import { cabinConfig } from '../data/cabin';
import { characterConfig as cc } from '../data/character';
import { npcsConfig } from '../data/npcs';
import { cameraConfig } from '../data/camera';
import { controlsConfig } from '../data/controls';
import { inputConfig } from '../data/input';
import { interactionConfig as ic } from '../data/interaction';
import { objectsConfig } from '../data/objects';
import { physicsConfig } from '../data/physics';
import { movementConfig } from '../data/movement';
import { qualityConfig } from '../data/quality';
import { tutorialConfig } from '../data/tutorial';
import { browserStore, buildChannel, defaultSave, openSave, rememberTutorial, requestRestart, tutorialSeen, writeSave } from './save-store';
import { buildScene, setOpacity } from './scene';
import { buildObjectsView } from './objects-view';
import { buildCharacter, buildFpArms, fadeCharacter } from './character-view';
import { loadCharacters } from './character-models';
import { installHud, HUD_TEXT } from './hud';
import { installDomInput } from './input-dom';
import { installSettingsMenu } from './settings-menu';
import { installTutorialCard } from './tutorial-card';

const DEG = 180 / Math.PI, RAD = Math.PI / 180;
// Arm poses (degrees forward from hanging, metres for the 1st-person arms): presentation only.
// 1st-person arms (m): how far a punch and a throw push the right arm, how far holding lifts and pushes both.
const FP_PUNCH_M = 0.3, FP_HOLD_UP_M = 0.12, FP_HOLD_REACH_M = 0.1, FP_THROW_M = 0.25;
// Animation (S9): below this speed (m/s) the player stands; passengers start their steps this far apart (cycles);
// a sleeping passenger's head nods forward this far (radians).
// Checks only: the render resolution of `?lite=1`.
const LITE_PIXEL_RATIO = 0.35;
const MIN_WALK_SPEED = 0.15, ANIM_PHASE_STEP = 0.37, SLEEP_NOD = 0.35;
// A thrown passenger tumbles slower than a thrown object (share of throw.spin).
const PASSENGER_SPIN = 0.5;
// Panicking passengers run to this far from the end walls (m); standing passengers keep the player this far out.
const FLEE_MARGIN = 0.9, NPC_PUSH_RADIUS = 0.24;
// A spill from the aisle lands this share of the way from the aisle centre to its edge (it runs along the aisle).
const AISLE_SPILL_SHARE = 0.5;
const FACES: readonly Face[] = ['calm', 'sleep', 'surprised', 'panic', 'out'];
// Where a pop-up starts above an incident (m) and the event height when only x/z are known (m).
const POPUP_LIFT = 0.5, EVENT_Y = 0.9;
// The replay camera stays this far inside the cabin walls, floor and ceiling (m).
const REPLAY_MARGIN = 0.2, REPLAY_NEAR = 0.9;
const NOISE_OF_EVENT: NoiseKind[] = [];
NOISE_OF_EVENT[EV_BREAK] = 'break'; NOISE_OF_EVENT[EV_KNOCKOUT] = 'knockOut'; NOISE_OF_EVENT[EV_LAND] = 'land'; NOISE_OF_EVENT[EV_GONE] = 'breach';
// While the plane is tilted past flightConfig.launchDeg, loose things keep counting as launched for this long (s).
const TILT_LAUNCH_SECONDS = 0.5;
// Chain depths stop here (the physics chain is a byte). Upright passengers are knocked off their feet where the
// breach pulls at least this share of its full pull.
const MAX_DEPTH = 250, SUCTION_KNOCK_SHARE = 0.35;
// The blanket stays on the player this long before the highlights (s).
const BLANKET_HOLD_SECONDS = 0.8;
// S7: mixes the start seed away from the physics RNG's; parked animals wait this far under the floor (m); the state tag
// the yokes get with both pilots down; the object type a "bottles" mission counts.
const START_SEED_OFFSET = 7919, PARKED_Y = -5, UNMANNED_TAG = 'unmanned', BOTTLE_TYPE = 'bottle';
// A released animal: how fast it leaves its cage (m/s), how often it changes direction while running (s), how long
// it counts as launched (knocking people over), and how long the slide takes to blow up (s).
// Before the stampede animals run at this share of its speed, and sideways (across the narrow plane) at this share;
// the slide is this wide either side of the exit (m); a "calm" mission counts while the gauge never passed this.
const ANIMAL_CALM_SHARE = 0.55, ANIMAL_SIDEWAYS_SHARE = 0.5, SLIDE_HALF_WIDTH = 0.5, CALM_GAUGE = 0.5;
const ANIMAL_OUT_SPEED = 2.5, ANIMAL_TURN_SECONDS = 0.7, ANIMAL_LAUNCH_SECONDS = 0.6, SLIDE_INFLATE_SECONDS = 0.45;

/** Read-only state for browser checks (tests/browser/smoke.mjs). */
export interface DebugSnapshot {
  frame: number; mode: ViewMode; orientation: Orientation; x: number; y: number; z: number; yawDeg: number;
  cameraDistance: number; pulled: boolean; camera: { x: number; y: number; z: number }; cabin: { halfWidth: number; length: number; height: number; zMin: number; zMax: number }; faded: number; avatarOpacity: number; tutorial: string; save: string; layout: ControlLayout;
  objects: { count: number; held: number; target: number; targetType: string; broken: number; thrown: number; pieces: number };
  /** Situation button: its label ('' when nothing is near) and target kind; puddles on the floor, bins opened, slips. */
  situation: { label: string; kind: string; target: number }; puddles: number; binsOpened: number; slips: number;
  /** Chaos score: total, running and best combo, deepest chain, incidents; whether a replay is playing and how many ran. */
  score: { total: number; combo: number; bestCombo: number; deepest: number; incidents: number }; replaying: boolean; replays: number;
  /** The plane (S5): autopilot, attitude (deg), turbulence (0..1), the chain depth that tilted it; open breaches, oxygen
   *  masks down, things gone through a breach. */
  flight: { autopilot: boolean; roll: number; pitch: number; turbulence: number; chain: number }; breaches: number; masks: boolean; suckedOut: number;
  /** The round (S6): seconds left, how it ended, the ending phase, kept highlights, result shown; the gauge (0..1), its
   *  stage (-1 none), chasers, catches. */
  round: { left: number; end: string | null; phase: string; highlights: number; result: boolean }; gauge: number; stage: number; chasing: number; catches: number;
  /** S7: the start roll and mission progress; big events fired; animals out, cages opened; slide and fire on; the
   *  cards' text; passengers by type. */
  start: { weather: string; time: string; missions: string[]; done: boolean[] }; events: string[]; animalsOut: number; cagesOpened: number;
  slide: boolean; fire: boolean; cards: { start: string; banner: string }; types: Record<string, number>;
  /** Draw calls in the last frame and mesh instances in the scene (S8 quality pass). */
  render: { drawCalls: number; meshes: number };
  npcs: { count: number; held: number; out: number; surprised: number; panic: number; thrown: number; knockouts: number; ragdolls: number };
}

/** Two #rrggbb tints multiplied (the time of day's sky through the weather's). */
function mulHex(a: string, b: string): string {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((x >> s) & 255) * ((y >> s) & 255) / 255);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

function safeInsets(doc: Document): Insets {
  const cs = getComputedStyle(doc.documentElement), px = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
  return { top: px('--safe-top'), right: px('--safe-right'), bottom: px('--safe-bottom'), left: px('--safe-left') };
}

export async function runGame(app: Application, canvas: HTMLCanvasElement): Promise<void> {
  await initPhysics();
  const doc = document, cabin = buildCabin(cabinConfig), scene = buildScene(app, cabin, cabinConfig);
  // Character models and their clips (S9): loaded once for every look the round can use.
  const characters = await loadCharacters(app, cc, [cc.player, ...npcsConfig.looks]), clips = clipSet(cc.animation, characters.clips);
  // The round's start (S7): weather, time of day, the passenger mix and three missions, from a clock seed.
  // Checks only: `?start=data` keeps the data's own start (first weather and time of day, the passengers as placed).
  const dataStart = new URLSearchParams(location.search).get('start') === 'data';
  // Checks only (S9): `?lite=1` renders at a small resolution without image-based light, so the browser checks in a
  // software renderer keep their frame rate. Only the picture changes.
  const lite = new URLSearchParams(location.search).get('lite') === '1';
  if (lite) scene.setIbl(false);
  const startRng = new Rng(Date.now() + START_SEED_OFFSET), start = rollStart(startConfig, missionsConfig, startRng);
  if (dataStart) { start.weather = startConfig.weather[0]; start.time = startConfig.time[0]; }
  const npcSetup = dataStart ? npcsConfig : { ...npcsConfig, placements: mixPlacements(npcsConfig.placements, start.time.mix, startRng) };
  const placed = placeObjects(cabin, cabinConfig, objectsConfig);
  // The animals in the cages wait out of the world until let out: one per cage, and enough for the stampede.
  const cages = placed.filter((o) => o.type.release).map((o) => o.id), animals: number[] = [];
  for (let k = 0; k < (cages.length ? Math.max(cages.length, eventsConfig.events.stampede.animals) : 0); k++) {
    const type = objectsConfig.types[placed[cages[k % cages.length]].type.release!.animal];
    animals.push(placed.length); placed.push({ id: placed.length, type, x: 0, y: PARKED_Y, z: 0, yaw: 0 });
  }
  const npcs = placeNpcs(cabin, cabinConfig, npcSetup, cc.torso.depth), geo = npcGeometry(cabin, cabinConfig, FLEE_MARGIN);
  const cockpitGeo = cockpitGeometry(cabin, cabinConfig, FLEE_MARGIN / 2), geoOf = (i: number) => (npcs[i].cockpit ? cockpitGeo : npcs[i].staff || npcs[i].chasing ? planeGeo : geo);
  const planeGeo = planeGeometry(cabin, cabinConfig, FLEE_MARGIN / 2);
  const noise = new NoiseField(npcsConfig.noise);
  const store = browserStore(), channel = buildChannel();
  const opened = openSave(store, channel, () => defaultSave(qualityConfig.default, cameraConfig.firstPerson.fovDefault));
  const prefs = opened.save.prefs, persist = () => writeSave(store, channel, opened);
  const startQ = qualityConfig.levels[prefs.quality];
  const world = new PhysicsWorld(cabin, placed, movementConfig, physicsConfig, { seconds: startQ.debrisSeconds, max: startQ.debrisMax }, {
    shape: cc, count: npcs.length, ragdollMax: startQ.ragdollMax, ragdoll: npcsConfig.ragdoll, restSpeed: npcsConfig.rest.speed,
    landSpeed: npcsConfig.landSpeed, knockout: npcsConfig.knockout,
  });
  const people = world.people!;
  for (const a of animals) world.park(a);
  const objectsView = buildObjectsView(app, placed, physicsConfig.piecePool, ic.throw.arcPoints);
  // Rules (S3): what each verb or event does to a thing follows from its tags (data/rules.json). A liquid container
  // still holding liquid carries its `liquid` tag; once empty, rules see its tags without it.
  const rules = new RuleBook(rulesConfig), puddles = new Puddles(liquidsConfig), rng = new Rng(Date.now());
  const liquidKinds = [...new Set(placed.filter((o) => o.type.liquid).map((o) => o.type.liquid!.color))];
  const full = new Uint8Array(placed.length).map((_, i) => (placed[i].type.liquid ? 1 : 0));
  // What rules see of each object now: an emptied container loses `liquid`, an opened cage `cage`.
  const liveTags = placed.map((o) => [...o.type.tags]);
  const tagsOf = (i: number): readonly string[] => liveTags[i];
  const dropTag = (i: number, t: string) => { const k = liveTags[i].indexOf(t); if (k >= 0) liveTags[i].splice(k, 1); };
  const aisleHalf = cabinConfig.aisleWidth / 2, doors = cabin.binDoors, doorT = new Float32Array(doors.length).fill(-1);
  const fixtures = buildFixturesView(app, doors, binsConfig, liquidsConfig.pool, liquidKinds.length ? liquidKinds : ['#6b3d1c']);
  let binsOpened = 0, slipCount = 0;
  // The plane (S5): autopilot and tilt, turbulence, breaches; the cockpit, galley, toilets and hold on screen.
  // The weather sets how often turbulence comes and how strong it is.
  const flight = new Flight({ ...flightConfig, turbulence: { ...flightConfig.turbulence, meanGapSeconds: flightConfig.turbulence.meanGapSeconds * start.weather.turbulenceGapScale, strength: start.weather.turbulenceStrength } }), breaches = new Breaches(flightConfig.breach), planeView = buildPlaneView(app, cabin, cabinConfig, roundConfig.blanket);
  // The round (S6): the gauge, the clock, chasers' catches, the best moments kept for the end.
  // Time of day and weather on screen; the start card (S7).
  scene.setMood(start.time.ambient, mulHex(start.time.sky, start.weather.sky));
  const gauge = new Suppression(suppressionConfig), round = new Round(roundConfig), picker = new HighlightPicker(roundConfig.highlights);
  const ending = { phase: 'play' as 'play' | 'event' | 'blanket' | 'highlights' | 'result', t: 0, end: null as RoundEnd | null, slots: [] as number[], next: 0 };
  let catches = 0, shoveT = 0;
  // S7: mission progress, the big events, the cards; animals let out, the slide, the engine fire.
  const stats = newStats();
  let missions = new MissionTracker(start.missions);
  const doneNow: number[] = [], bigEvents = new BigEvents(eventsConfig);
  const cards = installRoundCards(document, () => document.querySelector<HTMLElement>('#score .goals'));
  let animalsOut = 0, cagesOpened = 0, gaugePeak = 0, tiltCount = 0, breachCount = 0, fireOn = false, eventEnd: BigEvent | null = null;
  const animalT = new Float32Array(placed.length), slide = { on: false, t: 0, x: 0, z: 0 };
  let moveSolids: readonly { box: Box }[] = cabin.solids;
  const unmannedTags = [...fixturesConfig.yoke.tags, UNMANNED_TAG];
  cards.start(CARD_TEXT.conditions(start.weather.name, start.time.name), start.missions.map((m) => m.text), startConfig.cardSeconds);
  const landingSite = eventsConfig.landingSites[Math.floor(startRng.next() * eventsConfig.landingSites.length)];
  const gravity = { x: 0, y: 0, z: 0 }, pullV = { x: 0, y: 0, z: 0 };
  // What the suction drags along: things the rules give `pull` for the suction event.
  const pullable = new Uint8Array(placed.length);
  for (let i = 0; i < placed.length; i++) rules.apply('suction', placed[i].type.tags, (r: Rule) => { if (r.effects.includes('pull')) pullable[i] = 1; });
  const windowBroken = new Uint8Array(cabin.fixtures.length), outBefore = new Uint8Array(npcs.length);
  let tilted = false, lurching = false, masksT = -1, skyT = 0, suckedOut = 0;
  const suckField = (x: number, y: number, z: number, out: { x: number; y: number; z: number }) => breaches.pull(x, y, z, out);
  // Score (S4): incidents, pop-ups, sound; and the replay buffer of what was on screen (FR-10).
  const score = new Score(scoringConfig), scored: Scored = { points: 0, combo: 0, comboMultiplier: 1, indirectMultiplier: 1, depth: 1 };
  const scoreHud = installScoreHud(document, scoringConfig), sfx = installSfx(document), screenPt = new PcVec3(), worldPt = new PcVec3();
  let slowMoReadyAt = 0, replays = 0, autoReplay = true;
  const replay = { active: false, t: 0, end: 0, angle: 0, x: 0, y: 0, z: 0, pending: false, speed: 1, buf: null as ReplayBuffer | null, label: '' };
  // Throw arcs and the hold point also stop at closed bin doors (rebuilt when one opens).
  let solids: readonly { box: Box }[] = [...cabin.solids, ...doors];
  const playerView = buildCharacter(app, scene.root, characters, cc, cc.player, 'player');
  // Passengers own their materials so one hiding the player can turn see-through on its own.
  const npcViews = npcs.map((n) => buildCharacter(app, scene.root, characters, cc, npcsConfig.looks[n.look], `passenger-${n.id}`));
  const fpArms = buildFpArms(characters, cc, cc.player, scene.camera);
  // Animation (S9): one animator per character; passengers start at different points of their step.
  const playerAnim = new Animator(clips, cc.animation), npcAnims = npcs.map((n) => new Animator(clips, cc.animation, (n.id * ANIM_PHASE_STEP) % 1));
  const lastStride = new Float32Array(npcs.length), armsJ = new Float32Array(JOINT_FLOATS);
  for (const a of npcAnims) a.update(0, 'idle', 0, false);
  playerAnim.update(0, 'idle', 0, false);
  const npcAlpha = new Float32Array(npcs.length).fill(1);
  // Slipping: where each passenger was last frame (their walking speed) and how long they cannot slip again.
  const lastX = new Float32Array(npcs.length), lastZ = new Float32Array(npcs.length), slipGrace = new Float32Array(npcs.length);
  for (const n of npcs) { lastX[n.id] = n.x; lastZ[n.id] = n.z; }
  // Pose scratch: the player's parts, every passenger's drawn parts, and the ragdoll snapshot a get-up blends from.
  const bodyPose = newBodyPose(), playerPos = new Float32Array(PART_COUNT * 3), playerRot = new Float32Array(PART_COUNT * 4);
  const npcPos = new Float32Array(npcs.length * PART_COUNT * 3), npcRot = new Float32Array(npcs.length * PART_COUNT * 4);
  const snapPos = new Float32Array(npcPos.length), snapRot = new Float32Array(npcRot.length);
  for (const n of npcs) { posePassenger(n.id, 0); people.placeUpright(n.id, npcPos, npcRot); }
  // Replay tracks: everything the views draw, recorded at a fixed rate; playback reads into twins of the same arrays.
  const faceIdx = new Uint8Array(npcs.length), starOn = new Uint8Array(npcs.length);
  const liveTracks: Track[] = [
    { kind: 'vec', src: world.pos }, { kind: 'quat', src: world.rot }, { kind: 'byte', src: world.state },
    { kind: 'vec', src: world.piecePos }, { kind: 'quat', src: world.pieceRot }, { kind: 'vec', src: world.pieceScale }, { kind: 'ref', src: world.piecePart },
    { kind: 'vec', src: people.partPos }, { kind: 'quat', src: people.partRot }, { kind: 'vec', src: playerPos }, { kind: 'quat', src: playerRot },
    { kind: 'byte', src: faceIdx }, { kind: 'byte', src: starOn }, { kind: 'vec', src: doorT },
  ];
  const replayBuf = new ReplayBuffer(scoringConfig.replay.seconds, scoringConfig.replay.sampleHz, liveTracks);
  // Highlight slots (S6): copies of the replay buffer taken just after the round's best moments, and where they were.
  const highlightBufs = Array.from({ length: roundConfig.highlights.count }, () => new ReplayBuffer(scoringConfig.replay.seconds, scoringConfig.replay.sampleHz, liveTracks));
  const highlightAt = new Float32Array(roundConfig.highlights.count * 3), lastIncident = { x: 0, y: 0, z: 0 };
  const results = installResultScreen(document, () => location.reload());
  const twins = liveTracks.map((t) => (t.kind === 'byte' ? new Uint8Array(t.src.length) : t.kind === 'ref' ? new Array<unknown>(t.src.length).fill(null) : new Float32Array(t.src.length)));
  const rFrame = {
    pos: twins[0] as Float32Array, rot: twins[1] as Float32Array, state: twins[2] as Uint8Array,
    piecePos: twins[3] as Float32Array, pieceRot: twins[4] as Float32Array, pieceScale: twins[5] as Float32Array, piecePart: twins[6] as (Part | null)[],
  };
  const rPartPos = twins[7] as Float32Array, rPartRot = twins[8] as Float32Array, rPlayerPos = twins[9] as Float32Array, rPlayerRot = twins[10] as Float32Array;
  const rFace = twins[11] as Uint8Array, rStar = twins[12] as Uint8Array, rDoorT = twins[13] as Float32Array;
  let orientation = orientationOf(innerWidth, innerHeight);
  const first = initialView(prefs.view, orientation, cameraConfig);
  let mode: ViewMode = first.mode;
  if (first.persist) { prefs.view = mode; persist(); }

  const input = newInput(inputConfig.stick.radiusCssPx, inputConfig.stick.deadZone);
  const body = newBody(cabin.spawn.x, cabin.spawn.z, cabin.spawn.heading), look = newLook(cabin.spawn.heading);
  const pose = newPose(), axes = { x: 0, y: 0 }, wish = { x: 0, z: 0, magnitude: 0 }, drag = { dx: 0, dy: 0 };
  const occluding = new Uint8Array(cabin.parts.length), opacity = new Float32Array(cabin.parts.length).fill(1);
  const doorOcc = new Uint8Array(cabin.binDoors.length), doorAlpha = new Float32Array(cabin.binDoors.length).fill(1);
  const pc = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hud = installHud(doc, input, pc);
  let layout = controlLayout(innerWidth, innerHeight, safeInsets(doc), controlsConfig);
  const showStick = () => { const s = input.stick; hud.showStick(s.pointer !== null, s.anchorX, s.anchorY, s.x * s.radius, s.y * s.radius); };
  const disposeInput = installDomInput({
    canvas, input, layout: () => layout, edgeMarginCssPx: inputConfig.stick.edgeMarginCssPx,
    mouseToTouchLook: inputConfig.look.mouseDegPerPx / inputConfig.look.touchDegPerPx,
    onActivity: () => hud.hideHint(), onStick: showStick,
  });

  const applyQuality = () => {
    const q = qualityConfig.levels[prefs.quality];
    app.graphicsDevice.maxPixelRatio = lite ? LITE_PIXEL_RATIO : Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    scene.setRender({ shadows: q.shadows, shadowSize: q.shadowSize, postFx: q.postFx });
    objectsView.setShadows(q.shadows);
    playerView.setShadows(q.shadows); for (const v of npcViews) v.setShadows(q.shadows);
    world.setDebris(q.debrisSeconds, q.debrisMax);
    people.setRagdollMax(q.ragdollMax);
    scene.setViewDistance(q.viewDistance);
    app.resizeCanvas(innerWidth, innerHeight);
  };
  const setMode = (m: ViewMode) => { mode = m; prefs.view = m; persist(); hud.setView(m); };
  applyQuality(); hud.setView(mode);

  let walked = 0;
  // Guide step 2 counts thrown passengers (broadest signal: any throw of a passenger, however it flies).
  // Step 3 counts bins the player opened; step 4 counts anyone slipping (broadest signal: any slip, whoever spilled).
  const guide = installTutorialCard(doc, tutorialConfig, { distanceWalked: () => walked, throws: () => people.thrown, binsOpened: () => binsOpened, slips: () => slipCount, bestCombo: () => score.bestCombo },
    tutorialSeen(store, channel) || opened.status === 'loaded' || opened.status === 'migrated', () => rememberTutorial(store, channel));
  const disposeSettings = installSettingsMenu(doc, {
    quality: () => prefs.quality, cycleQuality: () => { prefs.quality = nextQuality(prefs.quality); persist(); applyQuality(); },
    view: () => mode, toggleView: () => setMode(toggleView(mode)),
    fov: () => prefs.fovDeg, cycleFov: () => { prefs.fovDeg = nextOption(cameraConfig.firstPerson.fovOptions, prefs.fovDeg); persist(); },
    shake: () => prefs.shake, toggleShake: () => { prefs.shake = !prefs.shake; persist(); },
    replayGuide: () => guide.replay(),
    requestRestart: () => requestRestart(store, channel),
    reload: () => location.reload(),
  });
  const relayout = () => {
    app.resizeCanvas(innerWidth, innerHeight);
    // The controls follow the part of the page that is actually visible (a mobile toolbar can cover the bottom).
    const vw = visualViewport?.width ?? innerWidth, vh = Math.min(innerHeight, visualViewport?.height ?? innerHeight);
    orientation = orientationOf(vw, vh);
    layout = controlLayout(vw, vh, safeInsets(doc), controlsConfig);
    hud.layout(layout);
  };
  relayout();
  addEventListener('resize', relayout);
  visualViewport?.addEventListener('resize', relayout);
  screen.orientation?.addEventListener?.('change', relayout);

  let frame = 0, avatarAlpha = 1, fadedCount = 0, stride = 0;
  const cam = scene.camera;
  const arcMargin = placed.map((o) => reachRadius(o.type)), tops = placed.map((o) => halfHeight(o.type)), passengerReach = characterReach(cc);
  // Grab / hit targets: objects first (0 … count-1), then passengers (count …), positions refreshed every frame.
  const targets = world.count + npcs.length, targetPos = new Float32Array(targets * 3), usable = new Uint8Array(targets), arc = new Float32Array(ic.throw.arcPoints * 3);
  const targetWeight = new Float32Array(targets).fill(1).fill(ic.passengerPreference, world.count);
  const hold = { x: 0, y: 0, z: 0 }, vel = { x: 0, y: 0, z: 0 }, impulse = { x: 0, y: 0, z: 0 }, eye = { x: 0, y: 0, z: 0 }, focus = { x: 0, y: 0, z: 0 }, tmp = { x: 0, y: 0, z: 0 };
  const heard = { level: 0, x: 0, z: 0 }, marker = { x: 0, y: 0, z: 0 }, launch = npcsConfig.knockout.launchSeconds;
  const spinV = { x: 0, y: 0, z: 0 }, ring = { x: 0, y: 0, z: 0, vertical: false };
  // Situation candidates: objects (0 …), bin doors (world.count …), passengers (after the doors); nearest points on the
  // floor plane, the verb each would get and its interest (0 = none).
  // Fixtures (S5: yokes, the autopilot, windows) come last.
  const doorBase = world.count, npcBase = doorBase + doors.length, sitCount = npcBase + npcs.length + cabin.fixtures.length;
  const sitX = new Float32Array(sitCount), sitZ = new Float32Array(sitCount), sitInterest = new Float32Array(sitCount);
  const sitVerb: (Verb | null)[] = new Array<Verb | null>(sitCount).fill(null);
  const fixBase = sitCount - cabin.fixtures.length;
  let sitTarget = -1, sitText = '';
  let time = 0, target = -1, arcCount = 0, hitCooldown = 0, punchT = Infinity, throwT = Infinity, holding = false;
  app.on('update', (dt: number) => {
    frame++;
    if (replay.active) { playReplay(dt); return; }
    if (ending.phase !== 'play' && ending.phase !== 'event') { endingFrame(dt); return; }
    // A big event that ends the round plays out live (S7) with the controls off, then the highlights.
    if (ending.phase === 'event') eventFrame(dt);
    if (takePress(input, 'view')) setMode(toggleView(mode));
    takeLook(input, drag);
    dragLook(look, drag.dx, drag.dy, inputConfig.look.touchDegPerPx, cameraConfig);
    moveAxes(input, axes);
    if (ending.phase === 'event') { axes.x = 0; axes.y = 0; }
    wishFromInput(axes.x, axes.y, look.yaw, wish);
    // Standing passengers shove the player first, so the step's collision pass keeps them out of seats and walls,
    // and a shove never counts as walking (guide step 1).
    pushOutOfNpcs(body, movementConfig.radius, npcs, NPC_PUSH_RADIUS);
    const px = body.x, pz = body.z;
    // On a puddle the player slides: the velocity only slowly follows the stick.
    let grip = body.grounded && puddles.slipperyAt(body.x, body.z) ? liquidsConfig.playerGrip : Infinity;
    // Just shoved by a chaser (S6): the shove carries the player off for a moment instead of being walked off at once.
    if (shoveT > 0) { shoveT -= dt; grip = liquidsConfig.playerGrip; }
    // A tilted plane and the suction of a breach push the player too (sliding, like on a puddle).
    if (body.grounded && flight.tilt() >= flightConfig.playerSlideDeg) {
      body.vx += gravity.x * flightConfig.playerShare * dt; body.vz += gravity.z * flightConfig.playerShare * dt; grip = liquidsConfig.playerGrip;
    }
    if (breaches.active() > 0) {
      breaches.pull(body.x, body.y + 1, body.z, pullV);
      if (pullV.x !== 0 || pullV.z !== 0) { body.vx += pullV.x * flightConfig.breach.playerShare * dt; body.vz += pullV.z * flightConfig.breach.playerShare * dt; grip = liquidsConfig.playerGrip; }
    }
    stepBody(body, wish, takePress(input, 'jump'), dt, movementConfig, moveSolids, cabin.height, grip);
    const moved = Math.hypot(body.x - px, body.z - pz);
    walked += moved; stride += moved;

    if (mode === 'third') {
      followHeading(look, body.heading, wish.magnitude > 0, dt, cameraConfig);
      thirdPersonPose(body, look, orientation, cameraConfig, cabin.cameraBlockers, pose);
      markOccluders(pose, body, cameraConfig, cabin.faders, occluding, focusPoint());
      markOccluders(pose, body, cameraConfig, cabin.binDoors, doorOcc, focusPoint());
      avatarAlpha = avatarOpacity(pose.distance, cameraConfig);
    } else {
      body.heading = look.yaw;
      firstPersonPose(body, look, prefs.fovDeg, cameraConfig, pose);
      occluding.fill(0); doorOcc.fill(0);
      avatarAlpha = 1;
    }
    fadedCount = 0;
    for (const p of cabin.faders) {
      const a = fadeToward(opacity[p.id], occluding[p.id] === 1, dt, cameraConfig);
      opacity[p.id] = a; if (a < 1) fadedCount++;
      const m = scene.fadeMaterials[p.id]; if (m) setOpacity(m, a);
    }
    for (let k = 0; k < doorAlpha.length; k++) {
      const a = fadeToward(doorAlpha[k], doorOcc[k] === 1 && !world.doorOpen[k], dt, cameraConfig);
      if (a !== doorAlpha[k]) { doorAlpha[k] = a; fixtures.setDoorOpacity(k, a); }
      if (a < 1) fadedCount++;
    }
    interact(dt);
    situation();
    passengers(dt);
    puddles.step(dt);
    fadePassengers(dt);
    fadeCharacter(playerView, mode === 'third' ? avatarAlpha : 1);
    posePlayer(dt, dt > 0 ? moved / dt : 0);
    fpArms.root.enabled = mode === 'first';
    cam.setLocalPosition(pose.x, pose.y, pose.z);
    // The camera leans with part of the roll; turbulence shakes it (unless shake is off in the settings).
    const shake = prefs.shake ? 1 : 0;
    cam.setLocalEulerAngles((pose.pitch + flight.shake(0) * shake) * DEG, (pose.yaw + flight.shake(1) * shake) * DEG, flight.cameraRoll() * DEG);
    if (cam.camera && cam.camera.fov !== pose.fovDeg) cam.camera.fov = pose.fovDeg;
    world.setPlayer(body.x, body.y, body.z);
    plane(dt);
    world.advance(dt);
    for (const n of npcs) npcViews[n.id].setParts(people.partPos, people.partRot, n.id * PART_COUNT);
    const showMarker = markerAt();
    objectsView.update(world, showMarker, marker.x, marker.y, marker.z, arc, arcCount, time, pose, mode === 'third' ? cameraConfig.thirdPerson.nearFade : 0);
    for (let k = 0; k < doorT.length; k++) if (doorT[k] >= 0) doorT[k] += dt;
    fixtures.update(doorT, puddles, ringAt(), time);
    if (masksT >= 0) masksT += dt;
    skyT += dt * flightConfig.cloudSpeed;
    scene.setSky(skyT, flight.roll);
    planeView.update(flight.autopilot, flight.roll, masksT, time);
    hud.update(dt);
    guide.update(dt);
    score.step(dt);
    scoreHud.setScore(score.total); scoreHud.setCombo(score.combo, score.comboMultiplier(), score.comboLeft / scoringConfig.comboSeconds);
    scoreHud.update(dt);
    replayBuf.record(time);
    if (replay.pending) startReplay();
    keepHighlight(time);
    s7(dt);
    gauge.step(dt);
    const st = gauge.stage();
    scoreHud.setGauge(gauge.value, st >= 0 ? suppressionConfig.stages[st].name : '');
    scoreHud.setTime(round.left(), round.left() <= roundConfig.warnSeconds);
    const end = ending.phase === 'play' ? round.step(dt, gauge.full()) : null;
    if (end) startEnding(end);
    eventOver();
  });

  /** One incident scores (PRD 5): points × indirect × combo, a pop-up where it happened, a rising "뿅"; a chain deep
   *  enough asks for the slow-motion replay. */
  function incident(kind: ScoreEvent, depth: number, x: number, y: number, z: number): void {
    if (kind === 'tilt') tiltCount++;
    score.add(kind, depth, scored);
    gauge.add(kind); picker.scored(scored.points, time);
    lastIncident.x = x; lastIncident.y = y; lastIncident.z = z;
    const c = scoringConfig;
    worldPt.set(x, y + POPUP_LIFT, z);
    if (cam.camera) {
      cam.camera.worldToScreen(worldPt, screenPt);
      if (screenPt.z > 0) scoreHud.popup(screenPt.x, screenPt.y, scored.points, c.events[kind].label, scored.indirectMultiplier > 1 ? c.indirectLabel.replace('{n}', String(scored.indirectMultiplier)) : '', scored.depth >= c.slowMo.minDepth);
    }
    sfx.score(scored.combo);
    if (autoReplay && scored.depth >= c.slowMo.minDepth && time >= slowMoReadyAt && !replay.active) { replay.pending = true; replay.x = x; replay.y = y; replay.z = z; }
  }

  /** The round is over (S6): suppressed → the blanket drops over the player first; then the highlights, then the
   *  result screen. The game stands still from here. */
  function startEnding(end: RoundEnd): void {
    ending.end = end; ending.t = 0;
    keepHighlight(Infinity);   // the moment that ended the round is still waiting for its capture delay
    ending.phase = end === 'suppressed' ? 'blanket' : eventEnd ? 'event' : 'highlights';
    if (ending.phase === 'event') return;
    hud.setSituation(null); fixtures.update(doorT, puddles, null, time);
    if (ending.phase === 'highlights') { ending.slots = picker.order(); ending.next = 0; nextHighlight(); }
  }
  /** Copies the replay buffer into a highlight slot when the picker says a captured moment is due. */
  function keepHighlight(at: number): void {
    const slot = picker.due(at);
    if (slot >= 0) { highlightBufs[slot].copyFrom(replayBuf); highlightAt[slot * 3] = lastIncident.x; highlightAt[slot * 3 + 1] = lastIncident.y; highlightAt[slot * 3 + 2] = lastIncident.z; }
  }
  /** The live part of an ending big event: no controls; after its seconds, the highlights. */
  function eventFrame(dt: number): void {
    ending.t += dt;
    takePress(input, 'grab'); takePress(input, 'hit'); takePress(input, 'jump'); takePress(input, 'situation'); takePress(input, 'view');
    replay.pending = false;
    if (eventEnd === 'parachute') playerView.root.enabled = false;
  }
  /** At the end of a frame (after the play code, which would undo the replay's set-up): the event is over, the
   *  highlights start. */
  function eventOver(): void {
    if (ending.phase !== 'event' || ending.t < eventsConfig.events[eventEnd!].seconds) return;
    playerView.root.enabled = true; hud.setSituation(null);
    ending.phase = 'highlights'; ending.slots = picker.order(); ending.next = 0; nextHighlight();
  }
  function endingFrame(dt: number): void {
    ending.t += dt;
    takePress(input, 'grab'); takePress(input, 'hit'); takePress(input, 'jump'); takePress(input, 'view'); takeLook(input, drag);
    if (ending.phase === 'blanket') {
      planeView.setBlanket(body.x, body.z, ending.t / roundConfig.blanket.seconds);
      if (ending.t >= roundConfig.blanket.seconds + BLANKET_HOLD_SECONDS) { planeView.setBlanket(0, 0, -1); ending.phase = 'highlights'; ending.slots = picker.order(); ending.next = 0; nextHighlight(); }
    }
    takePress(input, 'situation');
    scoreHud.update(dt); hud.update(dt); updateCards(dt);
  }
  /** Plays the next kept highlight, best first; after the last, the result screen. */
  function nextHighlight(): void {
    while (ending.next < ending.slots.length) {
      const s = ending.slots[ending.next++], buf = highlightBufs[s];
      if (buf.size < 2) continue;
      replay.x = highlightAt[s * 3]; replay.y = highlightAt[s * 3 + 1]; replay.z = highlightAt[s * 3 + 2];
      playBuffer(buf, buf.oldest, roundConfig.highlights.playSpeed, SCORE_TEXT.highlight(ending.next, ending.slots.length));
      return;
    }
    ending.phase = 'result';
    results.show({
      ending: roundConfig.endings[ending.end ?? 'timeUp'].replace('{site}', landingSite), score: score.total, bestCombo: score.bestCombo, deepest: score.deepest,
      knockouts: npcs.reduce((a, n) => a + n.knockouts, 0), broken: world.broken - suckedOut, gone: suckedOut,
      missions: start.missions.map((m, k) => ({ text: m.text, done: missions.done[k] })),
      events: [...bigEvents.fired].map((e) => eventsConfig.events[e].name),
    });
  }

  /** A bonus pop-up (a mission, a big event) over (x, y, z), when it is in front of the camera. */
  function popupAt(x: number, y: number, z: number, points: number, label: string): void {
    worldPt.set(x, y + POPUP_LIFT, z);
    if (!cam.camera) return;
    cam.camera.worldToScreen(worldPt, screenPt);
    if (screenPt.z > 0) scoreHud.popup(screenPt.x, screenPt.y, points, label, '', true);
  }
  /** What rules see of fixture f: its tags, and `unmanned` on a yoke while both pilots are down. */
  function fixTags(f: Fixture, unmanned = pilotsDown()): readonly string[] { return f.kind === 'yoke' && unmanned ? unmannedTags : fixturesConfig[f.kind].tags; }
  /** Both pilots are down (knocked out or getting up): nobody holds the yokes. */
  function pilotsDown(): boolean {
    let pilots = 0, down = 0;
    for (const n of npcs) if (n.cockpit) { pilots++; if (n.state === 'out' || n.state === 'up') down++; }
    return pilots > 0 && down === pilots;
  }
  /** A big event happens (S7): its bonus and banner, once a round; one that ends the round plays out first. */
  function fireEvent(e: BigEvent, x: number, y: number, z: number): void {
    if (ending.phase !== 'play' || !bigEvents.fire(e)) return;
    const spec = eventsConfig.events[e];
    score.bonus(spec.bonus); popupAt(x, y, z, spec.bonus, spec.name);
    cards.banner(spec.name, e === 'engineFire' ? eventsConfig.engineFire.announcement : e === 'emergencyLanding' ? landingSite : CARD_TEXT.bonus(spec.bonus), eventsConfig.bannerSeconds);
    sfx.crash(); noise.add('breach', x, z);
    if (e === 'emergencyLanding' || e === 'parachute' || e === 'slide' || e === 'engineFire') stats[e] = 1;
    if (e === 'engineFire') { fireOn = true; flight.startTurbulence(eventsConfig.engineFire.turbulence, spec.seconds); }
    if (e === 'emergencyLanding' || e === 'separation') flight.startTurbulence(1, spec.seconds);
    if (e === 'stampede') for (const a of animals) if (world.state[a] === BROKEN && animalT[a] === 0) letOut(a, cabin.zones.cargo[0] + 1, depthNow());
    if (spec.ends) { eventEnd = e; startEnding(e as RoundEnd); }
  }
  const depthNow = () => Math.min(MAX_DEPTH, flight.chain + 1);
  /** An animal comes in at the cage (or the hold's door) and starts running. */
  function letOut(a: number, z: number, depth: number, x = 0): void {
    const ang = rng.next() * Math.PI * 2;
    world.unpark(a, x, 0.4, z, { x: Math.cos(ang) * ANIMAL_OUT_SPEED, y: 1, z: Math.sin(ang) * ANIMAL_OUT_SPEED }, ANIMAL_LAUNCH_SECONDS, depth);
    animalT[a] = ANIMAL_TURN_SECONDS; animalsOut++;
  }
  /** A cage is opened: its animal comes out and runs; the cage is empty. */
  function releaseCage(i: number, depth: number): void {
    const rel = placed[i].type.release!;
    dropTag(i, 'cage'); objectsView.setParts(i, rel.firstPart, rel.lastPart, false); cagesOpened++; stats.cagesOpened = cagesOpened;
    const a = animals.find((k) => world.state[k] === BROKEN && animalT[k] === 0 && placed[k].type.id === rel.animal);
    if (a !== undefined) letOut(a, world.pos[i * 3 + 2], depth, world.pos[i * 3]);
  }
  /** The escape slide blows up from an exit, across the aisle: it knocks over whoever is in the way and blocks it. */
  function deploySlide(f: Fixture): void {
    const s = eventsConfig.slide, dir = -Math.sign(f.x), x1 = f.x + dir * s.length;
    slide.on = true; slide.t = 0; slide.x = f.x; slide.z = f.z;
    moveSolids = [...cabin.solids, { box: { x0: Math.min(f.x, x1), y0: 0, z0: f.z - SLIDE_HALF_WIDTH, x1: Math.max(f.x, x1), y1: s.height, z1: f.z + SLIDE_HALF_WIDTH } }];
    for (const n of npcs) {
      if (n.state === 'out' || Math.abs(n.z - f.z) > SLIDE_HALF_WIDTH * 2 || (n.x - f.x) * dir < 0 || (n.x - f.x) * dir > s.length) continue;
      vel.x = dir * s.knockSpeed; vel.y = s.knockSpeed / 2; vel.z = Math.sign(n.z - f.z || 1) * s.knockSpeed / 2;
      people.knockOut(n.id, vel, launch, 2); knockOut(n);
    }
    fireEvent('slide', f.x, f.y, f.z);
  }
  /** S7 each frame: animals running, the slide and the fire on screen, the events that build up, mission progress. */
  function s7(dt: number): void {
    for (const a of animals) {
      if (animalT[a] === 0 || world.state[a] !== RESTING) continue;
      if ((animalT[a] -= dt) > 0) continue;
      animalT[a] = ANIMAL_TURN_SECONDS * (0.5 + rng.next());
      const ang = rng.next() * Math.PI * 2, sp = eventsConfig.events.stampede.speed * (bigEvents.fired.has('stampede') ? 1 : ANIMAL_CALM_SHARE);
      world.run(a, Math.cos(ang) * sp * ANIMAL_SIDEWAYS_SHARE, Math.sin(ang) * sp, ANIMAL_LAUNCH_SECONDS, 2);
    }
    // The slide blows up, blocks the aisle for a while, then sags away (the way back is open again).
    if (slide.on) {
      slide.t += dt;
      const s = eventsConfig.slide, k = Math.min(slide.t / SLIDE_INFLATE_SECONDS, (s.seconds - slide.t) / SLIDE_INFLATE_SECONDS);
      planeView.setSlide(slide.x, slide.z, k, s.length, s.height, s.color);
      if (k < 0) { slide.on = false; moveSolids = cabin.solids; }
    }
    planeView.setFire(fireOn, time);
    const built = bigEvents.watch(breachCount, tiltCount, cagesOpened, cages.length);
    if (built) fireEvent(built, body.x, body.y + EVENT_Y, body.z);
    // Mission stats.
    gaugePeak = Math.max(gaugePeak, gauge.value);
    let pilotsOut = 0, crewOut = 0, securityOut = 0;
    for (const n of npcs) {
      if (n.cockpit && (n.state === 'out' || n.state === 'up')) pilotsOut++;
      if (n.knockouts > 0 && n.type.tags.includes('crew')) crewOut++;
      if (n.knockouts > 0 && n.type.tags.includes('security')) securityOut++;
    }
    stats.pilotsOut = Math.max(stats.pilotsOut, pilotsOut); stats.crewOut = crewOut; stats.securityOut = securityOut;
    stats.broken = world.broken - suckedOut; stats.knockouts = npcs.reduce((a, n) => a + n.knockouts, 0);
    stats.binsOpened = binsOpened; stats.suckedOut = suckedOut; stats.slips = slipCount; stats.bestCombo = score.bestCombo; stats.deepest = score.deepest;
    stats.calmScore = gaugePeak < CALM_GAUGE ? score.total : 0; stats.masks = masksT >= 0 ? 1 : 0; stats.passengersThrown = people.thrown;
    stats.reachedCargo = Math.max(stats.reachedCargo, body.z >= cabin.zones.cargo[0] ? 1 : 0); stats.tilts = tiltCount;
    for (const k of missions.check(stats, doneNow)) {
      const m = start.missions[k];
      score.bonus(m.bonus); popupAt(body.x, body.y + EVENT_Y, body.z, m.bonus, CARD_TEXT.missionDone);
      cards.banner(CARD_TEXT.missionDone, `${m.text}  ${CARD_TEXT.bonus(m.bonus)}`, eventsConfig.bannerSeconds);
    }
    scoreHud.setMissions(missions.count(), start.missions.length);
    updateCards(dt);
  }
  /** One card at a time (src/sim/card-slot.ts): banner, then the guide, then the start card. The control hint steps
   *  aside while the guide or a banner shows. */
  function updateCards(dt: number): void {
    const banner = cards.bannerOn(), guiding = guide.active();
    const top = topCard({ banner, guide: guiding, missions: cards.startWaiting() });
    guide.cover(guiding && top !== 'guide');
    cards.update(dt, top !== 'missions' && top !== null);
    hud.setHintCovered(guiding || banner);
  }

  /** Slow-motion replay (PRD 5): the last replaySeconds again at `speed`, from a 3rd-person camera orbiting the
   *  incident; the game waits meanwhile. */
  function startReplay(): void {
    replay.pending = false;
    if (replayBuf.size < 2 || ending.phase !== 'play') return;
    const c = scoringConfig.slowMo;
    playBuffer(replayBuf, replayBuf.newest - c.replaySeconds, c.speed, SCORE_TEXT.replay);
    slowMoReadyAt = time + c.cooldownSeconds; replays++;
  }
  /** Plays `buf` from `from` to its end at `speed` around replay.x/y/z, with the replay tag `label`. */
  function playBuffer(buf: ReplayBuffer, from: number, speed: number, label: string): void {
    replay.buf = buf; replay.speed = speed; replay.label = label;
    replay.active = true; replay.end = buf.newest; replay.t = Math.max(buf.oldest, from);
    replay.angle = look.yaw;
    scoreHud.setReplay(true, label);
    fpArms.root.enabled = false;
    playerView.setFirstPerson(false);
    fadeCharacter(playerView, 1);
  }
  function playReplay(dt: number): void {
    const c = scoringConfig.slowMo;
    replay.t += dt * replay.speed;
    // A tap on the big button skips it.
    if (replay.t >= replay.end || takePress(input, 'situation')) {
      replay.active = false; scoreHud.setReplay(false);
      if (ending.phase === 'highlights') nextHighlight();
      return;
    }
    replay.buf!.read(replay.t, twins);
    objectsView.update(rFrame, false, 0, 0, 0, arc, 0, time, pose);
    for (const n of npcs) {
      const v = npcViews[n.id];
      v.setParts(rPartPos, rPartRot, n.id * PART_COUNT); v.setFace(FACES[rFace[n.id]]); v.updateStars(rStar[n.id] === 1, replay.t);
    }
    playerView.setParts(rPlayerPos, rPlayerRot, 0);
    fixtures.update(rDoorT, puddles, null, replay.t);
    replay.angle += c.orbitDegPerSecond * RAD * dt;
    const m = REPLAY_MARGIN;
    // The camera swings along the aisle (the cabin is too narrow to circle): x stays over the aisle.
    const x = Math.max(-aisleHalf - m, Math.min(aisleHalf + m, replay.x + Math.sin(replay.angle) * c.distance));
    const y = Math.max(m, Math.min(cabin.height - m, replay.y + c.height));
    const z = Math.max(cabin.zMin + m, Math.min(cabin.zMax - m, replay.z + Math.cos(replay.angle) * c.distance));
    cam.setLocalPosition(x, y, z); cam.lookAt(replay.x, replay.y, replay.z);
    // Heads right at the camera turn see-through.
    for (const n of npcs) {
      const k = (n.id * PART_COUNT + 1) * 3, near = Math.hypot(rPartPos[k] - x, rPartPos[k + 1] - y, rPartPos[k + 2] - z) < REPLAY_NEAR;
      const a = near ? cameraConfig.thirdPerson.fadeOpacity : 1;
      if (a !== npcAlpha[n.id]) { npcAlpha[n.id] = a; fadeCharacter(npcViews[n.id], a); }
    }
    // Presses and look drags during the replay are dropped (nothing fires or jumps afterwards by surprise).
    takeLook(input, drag);
    takePress(input, 'grab'); takePress(input, 'hit'); takePress(input, 'situation'); takePress(input, 'jump'); takePress(input, 'view');
    scoreHud.update(dt); hud.update(dt);
  }

  /** Carries out the rules of `trigger` on object i at (x, z): puddles (a slip in one happens at chain `depth`),
   *  emptying. */
  function onObject(trigger: string, i: number, x: number, z: number, depth: number): number {
    return rules.apply(trigger, tagsOf(i), (r: Rule) => {
      for (const e of r.effects) {
        if (e === 'puddle' && full[i]) puddles.add(clampX(x), clampZ(z), placed[i].type.liquid!.amount, liquidKinds.indexOf(placed[i].type.liquid!.color), depth);
        else if (e === 'empty') { full[i] = 0; dropTag(i, 'liquid'); objectsView.setContents(i, false); }
        else if (e === 'release') releaseCage(i, depth);
        else if (e === 'escape') {
          if (breaches.active() > 0) fireEvent('parachute', body.x, body.y + EVENT_Y, body.z);
          else hud.toast(CARD_TEXT.noWayOut);
        }
      }
      if (r.noise) noise.add(r.noise, x, z);
    });
  }
  /** Carries out the rules of `trigger` on passenger i (knocked out flying at v, tumbling at w). True when any applied. */
  /** chain: what the flying passenger knocks over happens at this depth. */
  function onPerson(trigger: string, i: number, v: { x: number; y: number; z: number }, w: { x: number; y: number; z: number } | null, chain: number): boolean {
    const n = npcs[i];
    return rules.apply(trigger, n.type.tags, (r: Rule) => {
      for (const e of r.effects) {
        if (e !== 'knockOut') continue;
        people.knockOut(i, v, launch, chain);
        if (w) people.spin(i, w);
        if (n.state !== 'out') knockOut(n);
      }
      if (r.noise) noise.add(r.noise, n.x, n.z);
    }) > 0;
  }
  /** Carries out the rules of `trigger` on bin door k (bins.tags): opening it, tipping the luggage out. */
  function onBin(trigger: string, k: number): number {
    const d = doors[k];
    return rules.apply(trigger, binsConfig.tags, (r: Rule) => {
      for (const e of r.effects) {
        if (e === 'open' && world.openDoor(k)) { doorT[k] = 0; binsOpened++; incident('binOpen', 1, d.x, (d.y0 + d.y1) / 2, (d.z0 + d.z1) / 2); solids = [...cabin.solids, ...doors.filter((x) => !world.doorOpen[x.id])]; }
        else if (e === 'dropContents') world.tipOut(k, binsConfig.outSpeed, binsConfig.outUp, launch, 2);
      }
      if (r.noise) noise.add(r.noise, d.x, (d.z0 + d.z1) / 2);
    });
  }
  const clampX = (x: number) => Math.max(-cabin.halfWidth + liquidsConfig.radius / 2, Math.min(cabin.halfWidth - liquidsConfig.radius / 2, x));
  const clampZ = (z: number) => Math.max(cabin.zMin + liquidsConfig.radius / 2, Math.min(cabin.zMax - liquidsConfig.radius / 2, z));

  /** Carries out the rules of `trigger` on fixture f (S5): bank the plane, switch the autopilot off, break a window. */
  function onFixture(trigger: string, f: Fixture): number {
    return rules.apply(trigger, fixTags(f), (r: Rule) => {
      for (const e of r.effects) {
        if (e === 'bank') flight.yank(f.x < 0 ? -1 : 1, 1, rng);
        else if (e === 'autopilotOff') flight.disengage(1, rng);
        // A window breaks only while a breach slot is free (a broken window always pulls).
        else if (e === 'emergencyLanding') fireEvent('emergencyLanding', f.x, f.y, f.z);
        else if (e === 'deploySlide' && !slide.on) deploySlide(f);
        else if (e === 'breach' && !windowBroken[f.id] && !breaches.full()) {
          windowBroken[f.id] = 1; breaches.open(f.x, f.y, f.z, 1); breachCount++;
          if (f.part >= 0) scene.breakWindow(f.part);
          if (f.kind === 'window') stats.windowsBroken++;
          if (masksT < 0) masksT = 0;
          incident('breach', 1, f.x, f.y, f.z); sfx.crash();
        }
      }
      if (r.noise) noise.add(r.noise, f.x, f.z);
    });
  }

  /** The plane's systems for this frame (S5): the autopilot holds while a pilot flies; with nobody flying it drifts
   *  into a bank. Gravity follows the tilt; a hard tilt launches loose things and throws standing passengers over;
   *  turbulence kicks things up; breaches pull things (and people) toward them. */
  function plane(dt: number): void {
    let pilots = 0;
    for (const n of npcs) if (flying(n)) pilots++;
    const kicks = flight.step(dt, pilots, rng);
    flight.gravity(physicsConfig.gravity, gravity);
    world.setGravity(gravity.x, gravity.y, gravity.z);
    const tilt = flight.tilt(), depth = Math.min(MAX_DEPTH, flight.chain + 1);
    if (tilt >= flightConfig.launchDeg) {
      if (!tilted) incident('tilt', depth, body.x, body.y + EVENT_Y, body.z);
      world.launchLoose(TILT_LAUNCH_SECONDS, depth);
    }
    tilted = tilt >= flightConfig.launchDeg;
    // A lurch (the tilt passing stumbleDeg, strong turbulence starting) throws everyone standing over.
    const lurch = tilt >= flightConfig.stumbleDeg || flight.turbulence >= flightConfig.turbulence.stumbleAt;
    if (lurch && !lurching) {
      for (const n of npcs) {
        if (inSeat(n) || n.state === 'out' || n.state === 'up' || people.held === n.id) continue;
        const s = Math.hypot(gravity.x, gravity.z) || 1;
        vel.x = gravity.x / s * npcsConfig.knockout.hitSpeed * 0.5; vel.z = gravity.z / s * npcsConfig.knockout.hitSpeed * 0.5; vel.y = npcsConfig.knockout.hitUp * 0.5;
        if (onPerson('lurch', n.id, vel, null, depth + 1)) incident('knockOut', depth, n.x, EVENT_Y, n.z);
      }
    }
    lurching = lurch;
    if (kicks > 0) world.kick(kicks, flightConfig.turbulence.kickSpeed * flight.turbulence, rng);
    breaches.step(dt);
    if (breaches.active() === 0) return;
    let bd = 1;
    for (let s = 0; s < breaches.left.length; s++) if (breaches.left[s] > 0) bd = Math.max(bd, breaches.depth[s]);
    world.suck(dt, pullable, Math.min(MAX_DEPTH, bd + 1), suckField);
    for (const n of npcs) {
      const i = n.id;
      if (people.held === i || n.cockpit) continue;
      people.torso(i, tmp);
      breaches.pull(tmp.x, tmp.y, tmp.z, pullV);
      if (pullV.x === 0 && pullV.y === 0 && pullV.z === 0) continue;
      if (n.state === 'out') { pullV.x *= dt; pullV.y *= dt; pullV.z *= dt; people.push(i, pullV); continue; }
      // Close to the hole the pull takes them off their feet.
      if (Math.hypot(pullV.x, pullV.y, pullV.z) < flightConfig.breach.pull * SUCTION_KNOCK_SHARE || n.state === 'up') continue;
      const s = Math.hypot(pullV.x, pullV.y, pullV.z);
      vel.x = pullV.x / s * npcsConfig.knockout.hitSpeed; vel.y = npcsConfig.knockout.hitUp * 0.5; vel.z = pullV.z / s * npcsConfig.knockout.hitSpeed;
      posePassenger(i, time); people.setPose(i, npcPos, npcRot);
      if (onPerson('suction', i, vel, null, Math.min(MAX_DEPTH, bd + 2))) incident('knockOut', Math.min(MAX_DEPTH, bd + 1), n.x, EVENT_Y, n.z);
    }
  }

  /** The situation button (PRD 3.1): the most interesting thing nearby a situation verb applies to; a held liquid
   *  container comes first (spill it where you stand). A press carries the verb out through the rules. */
  function situation(): void {
    const facing = mode === 'first' ? look.yaw : body.heading;
    let pick = -1;
    if (world.held >= 0) {
      const v = rules.situationVerb(tagsOf(world.held));
      sitVerb[world.held] = v;
      if (v) pick = world.held;
    } else if (people.held < 0) {
      for (let i = 0; i < world.count; i++) {
        const v = world.state[i] === RESTING ? rules.situationVerb(tagsOf(i)) : null;
        sitVerb[i] = v; sitInterest[i] = v ? v.situation!.interest : 0;
        sitX[i] = world.pos[i * 3]; sitZ[i] = world.pos[i * 3 + 2];
      }
      const binVerb = rules.situationVerb(binsConfig.tags);
      for (let k = 0; k < doors.length; k++) {
        const c = doorBase + k, d = doors[k];
        sitVerb[c] = world.doorOpen[k] ? null : binVerb; sitInterest[c] = sitVerb[c] ? binVerb!.situation!.interest : 0;
        sitX[c] = d.x; sitZ[c] = Math.max(d.z0, Math.min(d.z1, body.z));
      }
      for (const n of npcs) {
        const c = npcBase + n.id, v = n.state === 'out' ? null : rules.situationVerb(n.type.tags);
        sitVerb[c] = v; sitInterest[c] = v ? v.situation!.interest : 0; sitX[c] = n.x; sitZ[c] = n.z;
      }
      // With both pilots down the yokes are free (the `unmanned` state: an emergency landing, S7).
      const unmanned = pilotsDown();
      for (const f of cabin.fixtures) {
        const c = fixBase + f.id, v = windowBroken[f.id] ? null : rules.situationVerb(fixTags(f, unmanned));
        sitVerb[c] = v; sitInterest[c] = v ? v.situation!.interest : 0; sitX[c] = f.x; sitZ[c] = f.z;
      }
      pick = pickSituation(body.x, body.z, facing, sitX, sitZ, sitInterest, sitCount, ic.situation);
    }
    sitTarget = pick;
    const text = pick < 0 ? '' : situationLabel(sitVerb[pick]!, pick < doorBase ? placed[pick].type.name : pick < npcBase ? binsConfig.name : pick < fixBase ? npcs[pick - npcBase].type.name : fixturesConfig[cabin.fixtures[pick - fixBase].kind].name);
    if (text !== sitText) { sitText = text; hud.setSituation(text || null); }
    if (!takePress(input, 'situation')) return;
    if (pick < 0) { hud.toast(HUD_TEXT.nothingNear); return; }
    const verb = sitVerb[pick]!.id;
    if (pick < doorBase) {
      // A held container is poured onto the floor in front of the player; one standing somewhere is tipped over where
      // it stands. Either way, from the aisle the liquid runs along the aisle (the puddle stays between the seat
      // blocks, where people walk).
      const held = pick === world.held;
      let fx = held ? body.x - Math.sin(facing) * liquidsConfig.spillReach : world.pos[pick * 3];
      const fz = held ? body.z - Math.cos(facing) * liquidsConfig.spillReach : world.pos[pick * 3 + 2];
      if (Math.abs(body.x) <= aisleHalf) fx = Math.max(-aisleHalf, Math.min(aisleHalf, fx)) * AISLE_SPILL_SHARE;
      if (onObject(verb, pick, fx, fz, 2) > 0 && verb === 'spill') incident('spill', 1, fx, EVENT_Y, fz);
    } else if (pick < npcBase) onBin(verb, pick - doorBase);
    else if (pick >= fixBase) onFixture(verb, cabin.fixtures[pick - fixBase]);
    else onPerson(verb, pick - npcBase, punchKnock(facing, npcsConfig.knockout, vel), null, 2);
  }

  /** Where the situation highlight goes: around the held or aimed thing, or on the bin door. */
  function ringAt(): typeof ring | null {
    const p = sitTarget;
    if (p < 0) return null;
    if (p < doorBase) {
      ring.x = world.pos[p * 3]; ring.y = world.pos[p * 3 + 1] + tops[p]; ring.z = world.pos[p * 3 + 2]; ring.vertical = false;
    } else if (p < npcBase) {
      const d = doors[p - doorBase];
      ring.x = d.x - d.side * 0.02; ring.y = (d.y0 + d.y1) / 2; ring.z = sitZ[p]; ring.vertical = true;
    } else if (p >= fixBase) {
      const f = cabin.fixtures[p - fixBase];
      ring.x = f.x; ring.y = f.y; ring.z = f.z; ring.vertical = f.kind === 'window';
      if (ring.vertical) ring.x -= Math.sign(f.x) * 0.03;
    } else {
      people.head(p - npcBase, ring); ring.y += cc.headRadius; ring.vertical = false;
    }
    return ring;
  }

  /** What the camera keeps visible besides the player: the held thing, else the grab target (last frame's). */
  function focusPoint(): { x: number; y: number; z: number } | null {
    if (people.held >= 0) return people.torso(people.held, focus);
    const i = world.held >= 0 ? world.held : target;
    if (i < 0) return null;
    focus.x = targetPos[i * 3]; focus.y = targetPos[i * 3 + 1]; focus.z = targetPos[i * 3 + 2];
    return focus;
  }

  /** Where the grab marker floats: over the target object, or over the target passenger's head. */
  function markerAt(): boolean {
    if (target < 0) return false;
    if (target < world.count) {
      if (world.state[target] !== RESTING) return false;
      marker.x = world.pos[target * 3]; marker.y = world.pos[target * 3 + 1] + tops[target]; marker.z = world.pos[target * 3 + 2];
    } else {
      people.head(target - world.count, marker); marker.y += cc.headRadius;
    }
    return true;
  }

  /** Passengers for this frame: noise in, state machine, poses for the upright ones, get-up blends, faces, stars. */
  function passengers(dt: number): void {
    for (let e = 0; e < world.eventCount; e++) {
      const i = world.eventAt(e), kind = world.eventKind[i], o = world.eventObj[i];
      const ex = world.eventX[i], ez = world.eventZ[i], depth = world.eventDepth[i];
      noise.add(NOISE_OF_EVENT[kind], ex, ez);
      if (kind === EV_BREAK && o >= 0) { incident('break', depth, ex, world.pos[o * 3 + 1], ez); sfx.crash(); onObject('break', o, ex, ez, depth + 1); }
      else if (kind === EV_KNOCKOUT) incident('knockOut', depth, ex, EVENT_Y, ez);
      else if (kind === EV_GONE) {
        suckedOut++; incident('suckedOut', depth, ex, EVENT_Y, ez);
        // Something heavy out of the window goes into an engine (S7).
        if (o >= 0) rules.apply('suckedOut', tagsOf(o), (r: Rule) => { if (r.effects.includes('engineFire')) fireEvent('engineFire', ex, EVENT_Y, ez); });
      }
      if (kind === EV_BREAK && o >= 0 && placed[o].type.id === BOTTLE_TYPE) stats.brokenBottles++;
    }
    world.clearEvents();
    noise.step(dt);
    for (const n of npcs) {
      const i = n.id;
      // The physics world knocked them out (an impact, a grab): the ragdoll has taken over.
      if (people.out[i] && n.state !== 'out') knockOut(n);
      // Someone just went down: rules for the knocked out (a pilot on the yoke: the autopilot lets go, one step on).
      if (n.state === 'out' && !outBefore[i]) rules.apply('knockedOut', n.type.tags, (r: Rule) => {
        for (const e of r.effects) if (e === 'autopilotOff' && flight.disengage(Math.min(MAX_DEPTH, people.chain[i]), rng)) noise.add('lurch', n.x, n.z);
      });
      outBefore[i] = n.state === 'out' ? 1 : 0;
      if (n.state === 'out') { people.torso(i, tmp); n.x = tmp.x; n.z = tmp.z; }
      noise.sample(n.x, n.z, heard);
      lastX[i] = n.x; lastZ[i] = n.z;
      // Animation: sitting, walking at the speed of this frame's steps, or standing.
      const stepSpeed = dt > 0 ? (n.stride - lastStride[i]) / dt : 0;
      lastStride[i] = n.stride;
      if (n.state !== 'out') npcAnims[i].update(dt, inSeat(n) ? 'sit' : n.moving > 0 ? 'walk' : 'idle', stepSpeed, false);
      // From their stage of the gauge on, they come after the player (S6); a chaser that reaches them catches them.
      const from = n.type.chaseFrom;
      n.chasing = from !== null && gauge.value >= from && people.held !== i;
      n.targetX = body.x; n.targetZ = body.z;
      if (n.chasing && n.state === 'calm' && n.holdT <= 0 && Math.hypot(n.x - body.x, n.z - body.z) < suppressionConfig.catch.radius) {
        gauge.caught(); catches++; n.holdT = suppressionConfig.catch.cooldownSeconds;
        const d = Math.hypot(body.x - n.x, body.z - n.z) || 1, push = suppressionConfig.catch.push;
        body.vx += (body.x - n.x) / d * push; body.vz += (body.z - n.z) / d * push;
        shoveT = suppressionConfig.catch.shoveSeconds;   // (no noise: a chaser must not startle itself out of the chase)
      }
      if (updateNpc(n, dt, heard, people.held === i ? Infinity : people.torsoSpeed[i], geoOf(i), npcsConfig, rng) === NPC_GET_UP) getUp(i);
      // A walker stepping on a puddle slips (rules: slip + person), feet first and tumbling back. Their speed is what
      // this frame's walk moved them.
      if (slipGrace[i] > 0) slipGrace[i] -= dt;
      const speed = dt > 0 ? Math.hypot(n.x - lastX[i], n.z - lastZ[i]) / dt : 0;
      if (!inSeat(n) && (n.state === 'calm' || n.state === 'panic') && people.held !== i && slips(puddles, n.x, n.z, speed, slipGrace[i], liquidsConfig)) {
        posePassenger(i, time); people.setPose(i, npcPos, npcRot);
        slipVelocity(n.yaw, speed, liquidsConfig, vel); slipSpin(n.yaw, liquidsConfig, spinV);
        const depth = puddles.depth[puddles.at(n.x, n.z)];
        if (onPerson('slip', i, vel, spinV, depth + 1)) { slipCount++; incident('slip', depth, n.x, EVENT_Y, n.z); }
      }
      if (n.state !== 'out') { posePassenger(i, time); people.setPose(i, npcPos, npcRot); }
      const v = npcViews[i];
      const face = faceOf(n), stars = n.state === 'out' || n.state === 'up';
      v.setFace(face); faceIdx[i] = FACES.indexOf(face);
      v.updateStars(stars, time); starOn[i] = stars ? 1 : 0;
    }
  }

  /** 3rd person: a passenger between the camera and the player (or the thing being aimed at) turns see-through. */
  function fadePassengers(dt: number): void {
    const third = mode === 'third', f = third ? focusPoint() : null, keep = people.held >= 0 ? people.held : target - world.count;
    const px = body.x, py = body.y + cameraConfig.thirdPerson.pivotHeight, pz = body.z, torsoR = cc.torso.width / 2;
    for (const n of npcs) {
      const i = n.id;
      let hide = false;
      if (third) {
        // In the way of the player (or of the thing aimed at), or right under the camera; the passenger being aimed at
        // stays solid unless it is the one right under the camera.
        for (let part = 0; part < 2 && !hide; part++) {
          if (part === 0) people.head(i, tmp); else people.torso(i, tmp);
          const r = part === 0 ? cc.headRadius : torsoR;
          hide = (i !== keep && (sphereBlocks(pose, px, py, pz, tmp.x, tmp.y, tmp.z, r + cameraConfig.thirdPerson.peopleClearance) || (f !== null && sphereBlocks(pose, f.x, f.y, f.z, tmp.x, tmp.y, tmp.z, r))))
            || Math.hypot(tmp.x - pose.x, tmp.y - pose.y, tmp.z - pose.z) < r + cameraConfig.thirdPerson.peopleNearFade;
        }
      }
      const a = fadeToward(npcAlpha[i], hide, dt, cameraConfig);
      if (a !== npcAlpha[i]) { npcAlpha[i] = a; fadeCharacter(npcViews[i], a); }
    }
  }

  /** A sleeping passenger's head nods forward (joints in place). */
  function nod(j: Float32Array): void {
    const h = HEAD * 4, a = -SLEEP_NOD / 2, sx = Math.sin(a), cw = Math.cos(a);
    const x = j[h], y = j[h + 1], z = j[h + 2], w = j[h + 3];
    // j_head = j_head × Rx(-SLEEP_NOD)
    j[h] = w * sx + x * cw; j[h + 1] = y * cw + z * sx; j[h + 2] = z * cw - y * sx; j[h + 3] = w * cw - x * sx;
  }

  /** Draw transforms of upright passenger i (and, while getting up, the blend from where the ragdoll lay). */
  function posePassenger(i: number, t: number): void {
    const n = npcs[i];
    if (inSeat(n)) seatPose(cc, n.seatX, n.cushion, n.seatZ, n.yaw, bodyPose);
    else standPose(cc, n.x, n.y, n.z, n.yaw, n.stride, n.moving, bodyPose);
    // The clip pose (src/sim/animator.ts, advanced once a frame in passengers()); surprise and panic throw the arms up.
    const j = npcAnims[i].joints;
    if (n.state === 'surprised' || n.state === 'panic') {
      if (n.state === 'surprised') startle(bodyPose); else flail(bodyPose, t + i);
      mixJoints(j, jointsFromPose(bodyPose, armsJ), 1, armsJ, ARMS_MASK);
    } else armsJ.set(j);
    if (faceOf(n) === 'sleep') nod(armsJ);
    partsFromJoints(cc, bodyPose.x, bodyPose.y + (inSeat(n) ? 0 : npcAnims[i].lift), bodyPose.z, bodyPose.yaw, armsJ, npcPos, npcRot, i * PART_COUNT);
    if (n.state === 'up') blendParts(snapPos, snapRot, npcPos, npcRot, 1 - Math.max(0, n.timer) / npcsConfig.getUpSeconds, npcPos, npcRot, i * PART_COUNT);
  }

  /** Passenger i stands up where the ragdoll lies, facing where its head was. */
  function getUp(i: number): void {
    const b = i * PART_COUNT;
    for (let k = b * 3; k < (b + PART_COUNT) * 3; k++) snapPos[k] = people.partPos[k];
    for (let k = b * 4; k < (b + PART_COUNT) * 4; k++) snapRot[k] = people.partRot[k];
    const j = b * 4, qx = snapRot[j], qy = snapRot[j + 1], qz = snapRot[j + 2], qw = snapRot[j + 3];
    // The torso's up axis, flattened: the way the head points while lying.
    const ux = 2 * (qx * qy - qw * qz), uz = 2 * (qy * qz + qw * qx);
    const yaw = Math.hypot(ux, uz) > 1e-3 ? Math.atan2(-ux, -uz) : npcs[i].yaw;
    // They stand up in the zone where they lie (the doors between zones are open since S5).
    const z = snapPos[b * 3 + 2], zs = cabin.zones;
    standUpAt(npcs[i], snapPos[b * 3], z, yaw, z < zs.cockpit[1] ? cockpitGeo : z >= zs.economy[0] && z <= zs.economy[1] ? geo : planeGeo);
    slipGrace[i] = liquidsConfig.slip.graceSeconds;
    people.recover(i);
    posePassenger(i, time);
    people.placeUpright(i, npcPos, npcRot);
  }

  /** The player's character from the clips (S9): standing, walking or running at the speed walked this frame, in the
   *  air, carrying with both arms; punch and throw play their moves. In 1st person the camera draws the arms. */
  function posePlayer(dt: number, speed: number): void {
    const motion = !body.grounded ? (body.vy > 0 ? 'jump' : 'fall') : speed > MIN_WALK_SPEED ? 'walk' : 'idle';
    const j = playerAnim.update(dt, motion, speed, holding);
    partsFromJoints(cc, body.x, body.y + hipHeight(cc) + playerAnim.lift, body.z, body.heading, j, playerPos, playerRot, 0);
    playerView.setParts(playerPos, playerRot, 0);
    const third = mode === 'third';
    playerView.setFirstPerson(!third);
    if (!third) {
      const punch = swing(punchT, ic.hit.swingSeconds), toss = swing(throwT, ic.throw.swingSeconds), held = holding ? 1 : 0;
      fpArms.pose(held * FP_HOLD_UP_M, held * FP_HOLD_REACH_M, Math.max(held * FP_HOLD_REACH_M, punch * FP_PUNCH_M, toss * FP_THROW_M));
    }
  }

  /** Grab / throw / hit for this frame (PRD 6.2: grab button and right click, hit button and left click). Targets are
   *  objects and passengers alike. */
  function interact(dt: number): void {
    time += dt; hitCooldown -= dt; punchT += dt; throwT += dt;
    const first = mode === 'first', reachYaw = first ? look.yaw : body.heading;
    const cx = body.x, cy = body.y + ic.chestHeight, cz = body.z;
    for (let i = 0; i < world.count; i++) {
      usable[i] = world.usable(i) ? 1 : 0;
      targetPos[i * 3] = world.pos[i * 3]; targetPos[i * 3 + 1] = world.pos[i * 3 + 1]; targetPos[i * 3 + 2] = world.pos[i * 3 + 2];
    }
    for (const n of npcs) {
      // Upright: aim at the head (it shows over the seat back); down: at the torso. A ragdoll in flight is not a target.
      const k = world.count + n.id, out = people.out[n.id] === 1;
      usable[k] = people.held === n.id || (out && people.torsoSpeed[n.id] > npcsConfig.knockout.minSpeed) ? 0 : 1;
      if (out) people.torso(n.id, tmp); else people.head(n.id, tmp);
      targetPos[k * 3] = tmp.x; targetPos[k * 3 + 1] = tmp.y; targetPos[k * 3 + 2] = tmp.z;
    }
    const aimYaw = first ? pose.yaw : look.yaw, aimPitch = throwPitch(first ? pose.pitch : look.pitch, ic);
    if (takePress(input, 'grab')) {
      if (world.held >= 0) {
        throwVelocity(aimYaw, aimPitch, world.types[world.held].weight, ic, vel);
        world.throwHeld(vel, ic.throw.spin, ic.throw.ignorePlayerSeconds, launch);
        noise.add('throw', body.x, body.z); throwT = 0; playerAnim.play('throw');
      } else if (people.held >= 0) {
        throwVelocity(aimYaw, aimPitch, npcs[people.held].type.weight, ic, vel);
        people.throwHeld(vel, ic.throw.spin * PASSENGER_SPIN, ic.throw.ignorePlayerSeconds, launch);
        noise.add('throw', body.x, body.z); throwT = 0; playerAnim.play('throw');
      } else {
        const t = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.grab.reach, ic.grab.coneDeg, solids, targetWeight);
        if (t < 0) hud.toast(HUD_TEXT.nothingToGrab);
        else if (t < world.count) world.grab(t);
        else { people.grab(t - world.count); noise.add('hit', body.x, body.z); }
      }
    }
    if (takePress(input, 'hit') && hitCooldown <= 0) {
      hitCooldown = ic.hit.cooldownSeconds; punchT = 0; playerAnim.play('punch');
      const t = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.hit.reach, ic.hit.coneDeg, solids, targetWeight);
      if (t >= 0 && t < world.count) {
        const m = world.mass(t);
        world.hit(t, hitImpulse(reachYaw, ic, impulse), hitDeltaV(ic, m), hitImpulseScale(ic, m), launch);
        noise.add('hit', targetPos[t * 3], targetPos[t * 3 + 2]);
      } else if (t >= 0) {
        const j = t - world.count, wasOut = people.out[j] === 1;
        if (onPerson('hit', j, punchKnock(reachYaw, npcsConfig.knockout, vel), null, 2) && !wasOut) incident('knockOut', 1, targetPos[t * 3], targetPos[t * 3 + 1], targetPos[t * 3 + 2]);
      }
    }
    const carrying = people.held >= 0;
    if (world.held >= 0 || carrying) {
      // 3rd person: while holding, the character faces the aim, so the arc and the throw start in front of it.
      if (!first) body.heading = aimYaw;
      eye.x = pose.x; eye.y = pose.y; eye.z = pose.z;
      holdPoint(first, body.x, body.y, body.z, body.heading, eye, pose.yaw, pose.pitch, ic, solids, hold, carrying ? ic.holdPassenger : ic.hold);
      const yaw = first ? pose.yaw : body.heading;
      if (carrying) people.setHold(hold.x, hold.y, hold.z, yaw); else world.setHold(hold.x, hold.y, hold.z, yaw);
      throwVelocity(aimYaw, aimPitch, carrying ? npcs[people.held].type.weight : world.types[world.held].weight, ic, vel);
      arcCount = throwArc(hold.x, hold.y, hold.z, vel, physicsConfig.gravity, cabin.height, solids, ic, arc, carrying ? passengerReach : arcMargin[world.held]);
      target = -1;
    } else {
      arcCount = 0;
      target = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.grab.reach, ic.grab.coneDeg, solids, targetWeight);
    }
    if (holding !== world.holding()) { holding = world.holding(); hud.setHolding(holding); }
  }

  (window as unknown as { __fp: { snapshot(): DebugSnapshot; object(i: number): unknown; npc(i: number): unknown; parts(i: number): number[]; place(x: number, z: number, yawDeg: number): void; puddle(i: number): unknown; replayNow(): void; autoReplay(on: boolean): void; suppress(v: number): void; timeLeft(s: number): void; setMissions(ids: string[]): void; knockOut(i: number): void; view(m: ViewMode): void; quality(q: QualityLevel): void; skipCards(): void; app: Application } }).__fp = {
    app,
    snapshot: () => ({
      frame, mode, orientation, x: body.x, y: body.y, z: body.z, yawDeg: look.yaw * DEG, cameraDistance: pose.distance, pulled: pose.pulled,
      camera: { x: pose.x, y: pose.y, z: pose.z }, cabin: { halfWidth: cabin.halfWidth, length: cabin.length, height: cabin.height, zMin: cabin.zMin, zMax: cabin.zMax },
      round: { left: round.left(), end: ending.end, phase: ending.phase, highlights: picker.order().length, result: results.visible() },
      gauge: gauge.value, stage: gauge.stage(), chasing: npcs.filter((n) => n.chasing).length, catches,
      start: { weather: start.weather.id, time: start.time.id, missions: start.missions.map((m) => m.id), done: [...missions.done] },
      events: [...bigEvents.fired], animalsOut, cagesOpened, slide: slide.on, fire: fireOn, cards: cards.shown(),
      render: { drawCalls: (app.stats as unknown as { drawCalls: { total: number } }).drawCalls.total, meshes: (app.stats as unknown as { scene: { meshInstances: number } }).scene.meshInstances },
      types: npcs.reduce((a, n) => { a[n.type.id] = (a[n.type.id] ?? 0) + 1; return a; }, {} as Record<string, number>),
      flight: { autopilot: flight.autopilot, roll: flight.roll, pitch: flight.pitch, turbulence: flight.turbulence, chain: flight.chain }, breaches: breaches.active(), masks: masksT >= 0, suckedOut,
      faded: fadedCount, avatarOpacity: avatarAlpha, tutorial: guide.step(), save: opened.status, layout,
      objects: { count: world.count, held: world.held, target, targetType: target < 0 ? '' : target < world.count ? world.types[target].id : 'passenger', broken: world.broken, thrown: world.thrown, pieces: world.activePieces() },
      situation: { label: sitText, kind: sitTarget < 0 ? '' : sitTarget < doorBase ? placed[sitTarget].type.id : sitTarget < npcBase ? 'bin' : sitTarget < fixBase ? 'passenger' : cabin.fixtures[sitTarget - fixBase].kind, target: sitTarget },
      puddles: puddles.active.reduce((a, x) => a + x, 0), binsOpened, slips: slipCount,
      score: { total: score.total, combo: score.combo, bestCombo: score.bestCombo, deepest: score.deepest, incidents: score.incidents }, replaying: replay.active, replays,
      npcs: {
        count: npcs.length, held: people.held, out: npcs.filter((n) => n.state === 'out').length, surprised: npcs.filter((n) => n.state === 'surprised').length,
        panic: npcs.filter((n) => n.state === 'panic').length, thrown: people.thrown, knockouts: npcs.reduce((a, n) => a + n.knockouts, 0), ragdolls: people.activeRagdolls(),
      },
    }),
    object: (i: number) => ({ type: world.types[i].id, state: world.state[i], x: world.pos[i * 3], y: world.pos[i * 3 + 1], z: world.pos[i * 3 + 2] }),
    /** Checks only: put the player somewhere (aisle, facing yawDeg). */
    place: (x: number, z: number, yawDeg: number) => { body.x = x; body.z = z; body.heading = look.yaw = yawDeg / DEG; },
    parts: (i: number) => Array.from(i < 0 ? playerPos : people.partPos.subarray(i * PART_COUNT * 3, (i + 1) * PART_COUNT * 3), (v) => +v.toFixed(2)),
    /** Checks only: play the slow-motion replay now, around the player. */
    /** Checks only: switch the automatic slow-motion replay off (sections that test other things). */
    autoReplay: (on: boolean) => { autoReplay = on; },
    /** Checks only: set the suppression gauge; set the seconds left in the round. */
    suppress: (v: number) => { gauge.value = v; },
    /** Checks only: the round's missions become these (by id). */
    setMissions: (ids: string[]) => { start.missions = ids.map((id) => missionsConfig.missions.find((m) => m.id === id)!); missions = new MissionTracker(start.missions); },
    /** Checks only: knock passenger i out where they are. */
    knockOut: (i: number) => { people.knockOut(i, { x: 0, y: 0, z: 0 }, 0, 2); knockOut(npcs[i]); },
    timeLeft: (s: number) => { round.elapsed = roundConfig.seconds - s; },
    /** Checks only (look screenshots): set the view, the quality level; hide the start card and the guide. */
    view: (m: ViewMode) => setMode(m),
    quality: (q: QualityLevel) => { prefs.quality = q; persist(); applyQuality(); },
    skipCards: () => { cards.hideAll(); guide.skip(); },
    replayNow: () => { replay.pending = true; replay.x = body.x; replay.y = body.y + EVENT_Y; replay.z = body.z; },
    puddle: (i: number) => ({ x: puddles.x[i], z: puddles.z[i], r: puddles.radius(i), active: puddles.active[i] }),
    npc: (i: number) => { const n = npcs[i]; people.torso(i, tmp); return { cockpit: n.cockpit, type: n.type.id, state: n.state, seated: n.seated, strolling: n.strolling, strollT: +n.strollT.toFixed(1), out: people.out[i], x: tmp.x, y: tmp.y, z: tmp.z, alpha: +npcAlpha[i].toFixed(2) }; },
  };
  app.once('destroy', () => { results.dispose(); cards.dispose(); world.dispose(); scoreHud.dispose(); sfx.dispose(); disposeInput(); disposeSettings(); hud.dispose(); guide.dispose(); removeEventListener('resize', relayout); visualViewport?.removeEventListener('resize', relayout); });
}
