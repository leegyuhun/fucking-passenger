// The game: walk the economy cabin, switch 1st/3rd person, turn the phone (S0); grab, throw and hit loose and breakable
// things (S1); passengers who get surprised, panic, run, get knocked out, fly as ragdolls and get up again (S2); the
// rules engine, liquids and slipping, overhead bins and the situation button (S3).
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
import { blendParts, characterReach, flail, newPose as newBodyPose, PART_COUNT, poseParts, seatPose, standPose, startle } from '../sim/character';
import { faceOf, knockOut, NoiseField, npcGeometry, NPC_GET_UP, placeNpcs, punchKnock, pushOutOfNpcs, standUpAt, updateNpc, type NoiseKind } from '../sim/npc';
import { EV_BREAK, EV_KNOCKOUT, EV_LAND, initPhysics, PhysicsWorld, RESTING } from '../physics/world';
import { RuleBook, situationLabel, type Rule, type Verb } from '../sim/rules';
import { Puddles, slips, slipSpin, slipVelocity } from '../sim/liquid';
import { pickSituation } from '../sim/situation';
import { Rng } from '../sim/rng';
import type { Box } from '../sim/geom';
import { rulesConfig } from '../data/rules';
import { liquidsConfig } from '../data/liquids';
import { binsConfig } from '../data/bins';
import { buildFixturesView } from './fixtures-view';
import { nextOption, nextQuality } from '../sim/quality';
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
import { buildCharacter, fadeCharacter } from './character-view';
import { installHud, HUD_TEXT } from './hud';
import { installDomInput } from './input-dom';
import { installSettingsMenu } from './settings-menu';
import { installTutorialCard } from './tutorial-card';

const DEG = 180 / Math.PI, RAD = Math.PI / 180;
// Arm poses (degrees forward from hanging, metres for the 1st-person arms): presentation only.
const ARM_HOLD_DEG = 70, ARM_PUNCH_DEG = 95, ARM_THROW_DEG = 140, FP_PUNCH_M = 0.2, FP_HOLD_UP_M = 0.06, FP_THROW_M = 0.16;
// A thrown passenger tumbles slower than a thrown object (share of throw.spin).
const PASSENGER_SPIN = 0.5;
// Panicking passengers run to this far from the end walls (m); standing passengers keep the player this far out.
const FLEE_MARGIN = 0.9, NPC_PUSH_RADIUS = 0.24;
// A spill from the aisle lands this share of the way from the aisle centre to its edge (it runs along the aisle).
const AISLE_SPILL_SHARE = 0.5;
const NOISE_OF_EVENT: NoiseKind[] = [];
NOISE_OF_EVENT[EV_BREAK] = 'break'; NOISE_OF_EVENT[EV_KNOCKOUT] = 'knockOut'; NOISE_OF_EVENT[EV_LAND] = 'land';

/** Read-only state for browser checks (tests/browser/smoke.mjs). */
export interface DebugSnapshot {
  frame: number; mode: ViewMode; orientation: Orientation; x: number; y: number; z: number; yawDeg: number;
  cameraDistance: number; pulled: boolean; camera: { x: number; y: number; z: number }; cabin: { halfWidth: number; length: number; height: number }; faded: number; avatarOpacity: number; tutorial: string; save: string; layout: ControlLayout;
  objects: { count: number; held: number; target: number; targetType: string; broken: number; thrown: number; pieces: number };
  /** Situation button: its label ('' when nothing is near) and target kind; puddles on the floor, bins opened, slips. */
  situation: { label: string; kind: string; target: number }; puddles: number; binsOpened: number; slips: number;
  npcs: { count: number; held: number; out: number; surprised: number; panic: number; thrown: number; knockouts: number; ragdolls: number };
}

function safeInsets(doc: Document): Insets {
  const cs = getComputedStyle(doc.documentElement), px = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
  return { top: px('--safe-top'), right: px('--safe-right'), bottom: px('--safe-bottom'), left: px('--safe-left') };
}

export async function runGame(app: Application, canvas: HTMLCanvasElement): Promise<void> {
  await initPhysics();
  const doc = document, cabin = buildCabin(cabinConfig), scene = buildScene(app, cabin, cc.player);
  const placed = placeObjects(cabin, cabinConfig, objectsConfig);
  const npcs = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth), geo = npcGeometry(cabin, cabinConfig, FLEE_MARGIN);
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
  const objectsView = buildObjectsView(app, placed, physicsConfig.piecePool, ic.throw.arcPoints);
  // Rules (S3): what each verb or event does to a thing follows from its tags (data/rules.json). A liquid container
  // still holding liquid carries its `liquid` tag; once empty, rules see its tags without it.
  const rules = new RuleBook(rulesConfig), puddles = new Puddles(liquidsConfig), rng = new Rng(Date.now());
  const liquidKinds = [...new Set(placed.filter((o) => o.type.liquid).map((o) => o.type.liquid!.color))];
  const full = new Uint8Array(placed.length).map((_, i) => (placed[i].type.liquid ? 1 : 0));
  const emptyTags = placed.map((o) => o.type.tags.filter((t) => t !== 'liquid'));
  const tagsOf = (i: number): readonly string[] => (full[i] ? placed[i].type.tags : emptyTags[i]);
  const aisleHalf = cabinConfig.aisleWidth / 2, doors = cabin.binDoors, doorT = new Float32Array(doors.length).fill(-1);
  const fixtures = buildFixturesView(app, doors, binsConfig, liquidsConfig.pool, liquidKinds.length ? liquidKinds : ['#6b3d1c']);
  let binsOpened = 0, slipCount = 0;
  // Throw arcs and the hold point also stop at closed bin doors (rebuilt when one opens).
  let solids: readonly { box: Box }[] = [...cabin.solids, ...doors];
  const playerView = buildCharacter(app, scene.root, cc, cc.player, 'player', true);
  // Passengers own their materials so one hiding the player can turn see-through on its own.
  const npcViews = npcs.map((n) => buildCharacter(app, scene.root, cc, npcsConfig.looks[n.look], `passenger-${n.id}`, true));
  const npcAlpha = new Float32Array(npcs.length).fill(1);
  // Slipping: where each passenger was last frame (their walking speed) and how long they cannot slip again.
  const lastX = new Float32Array(npcs.length), lastZ = new Float32Array(npcs.length), slipGrace = new Float32Array(npcs.length);
  for (const n of npcs) { lastX[n.id] = n.x; lastZ[n.id] = n.z; }
  // Pose scratch: the player's parts, every passenger's drawn parts, and the ragdoll snapshot a get-up blends from.
  const bodyPose = newBodyPose(), playerPos = new Float32Array(PART_COUNT * 3), playerRot = new Float32Array(PART_COUNT * 4);
  const npcPos = new Float32Array(npcs.length * PART_COUNT * 3), npcRot = new Float32Array(npcs.length * PART_COUNT * 4);
  const snapPos = new Float32Array(npcPos.length), snapRot = new Float32Array(npcRot.length);
  for (const n of npcs) { posePassenger(n.id, 0); people.placeUpright(n.id, npcPos, npcRot); }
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
    app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    if (scene.light.light) scene.light.light.castShadows = q.shadows;
    objectsView.setShadows(q.shadows);
    playerView.setShadows(q.shadows); for (const v of npcViews) v.setShadows(q.shadows);
    world.setDebris(q.debrisSeconds, q.debrisMax);
    people.setRagdollMax(q.ragdollMax);
    app.resizeCanvas(innerWidth, innerHeight);
  };
  const setMode = (m: ViewMode) => { mode = m; prefs.view = m; persist(); hud.setView(m); };
  applyQuality(); hud.setView(mode);

  let walked = 0;
  // Guide step 2 counts thrown passengers (broadest signal: any throw of a passenger, however it flies).
  // Step 3 counts bins the player opened; step 4 counts anyone slipping (broadest signal: any slip, whoever spilled).
  const guide = installTutorialCard(doc, tutorialConfig, { distanceWalked: () => walked, throws: () => people.thrown, binsOpened: () => binsOpened, slips: () => slipCount, bestCombo: () => 0 },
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
    orientation = orientationOf(innerWidth, innerHeight);
    layout = controlLayout(innerWidth, innerHeight, safeInsets(doc), controlsConfig);
    hud.layout(layout);
  };
  relayout();
  addEventListener('resize', relayout);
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
  const doorBase = world.count, npcBase = doorBase + doors.length, sitCount = npcBase + npcs.length;
  const sitX = new Float32Array(sitCount), sitZ = new Float32Array(sitCount), sitInterest = new Float32Array(sitCount);
  const sitVerb: (Verb | null)[] = new Array<Verb | null>(sitCount).fill(null);
  let sitTarget = -1, sitText = '';
  let time = 0, target = -1, arcCount = 0, hitCooldown = 0, punchT = Infinity, throwT = Infinity, holding = false;
  app.on('update', (dt: number) => {
    frame++;
    if (takePress(input, 'view')) setMode(toggleView(mode));
    takeLook(input, drag);
    dragLook(look, drag.dx, drag.dy, inputConfig.look.touchDegPerPx, cameraConfig);
    moveAxes(input, axes);
    wishFromInput(axes.x, axes.y, look.yaw, wish);
    // Standing passengers shove the player first, so the step's collision pass keeps them out of seats and walls,
    // and a shove never counts as walking (guide step 1).
    pushOutOfNpcs(body, movementConfig.radius, npcs, NPC_PUSH_RADIUS);
    const px = body.x, pz = body.z;
    // On a puddle the player slides: the velocity only slowly follows the stick.
    const grip = body.grounded && puddles.slipperyAt(body.x, body.z) ? liquidsConfig.playerGrip : Infinity;
    stepBody(body, wish, takePress(input, 'jump'), dt, movementConfig, cabin.solids, cabin.height, grip);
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
    }
    interact(dt);
    situation();
    passengers(dt);
    puddles.step(dt);
    fadePassengers(dt);
    fadeCharacter(playerView, mode === 'third' ? avatarAlpha : 1);
    posePlayer(wish.magnitude);
    scene.fpArms.enabled = mode === 'first';
    cam.setLocalPosition(pose.x, pose.y, pose.z);
    cam.setLocalEulerAngles(pose.pitch * DEG, pose.yaw * DEG, 0);
    if (cam.camera && cam.camera.fov !== pose.fovDeg) cam.camera.fov = pose.fovDeg;
    world.setPlayer(body.x, body.y, body.z);
    world.advance(dt);
    for (const n of npcs) npcViews[n.id].setParts(people.partPos, people.partRot, n.id * PART_COUNT);
    const showMarker = markerAt();
    objectsView.update(world, showMarker, marker.x, marker.y, marker.z, arc, arcCount, time, pose);
    for (let k = 0; k < doorT.length; k++) if (doorT[k] >= 0) doorT[k] += dt;
    fixtures.update(doorT, puddles, ringAt(), time);
    hud.update(dt);
    guide.update(dt);
  });

  /** Carries out the rules of `trigger` on object i at (x, z): puddles, emptying. */
  function onObject(trigger: string, i: number, x: number, z: number): number {
    return rules.apply(trigger, tagsOf(i), (r: Rule) => {
      for (const e of r.effects) {
        if (e === 'puddle' && full[i]) puddles.add(clampX(x), clampZ(z), placed[i].type.liquid!.amount, liquidKinds.indexOf(placed[i].type.liquid!.color));
        else if (e === 'empty') { full[i] = 0; objectsView.setContents(i, false); }
      }
      if (r.noise) noise.add(r.noise, x, z);
    });
  }
  /** Carries out the rules of `trigger` on passenger i (knocked out flying at v, tumbling at w). True when any applied. */
  function onPerson(trigger: string, i: number, v: { x: number; y: number; z: number }, w: { x: number; y: number; z: number } | null): boolean {
    const n = npcs[i];
    return rules.apply(trigger, n.type.tags, (r: Rule) => {
      for (const e of r.effects) {
        if (e !== 'knockOut') continue;
        people.knockOut(i, v, launch);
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
        if (e === 'open' && world.openDoor(k)) { doorT[k] = 0; binsOpened++; solids = [...cabin.solids, ...doors.filter((x) => !world.doorOpen[x.id])]; }
        else if (e === 'dropContents') world.tipOut(k, binsConfig.outSpeed, binsConfig.outUp, launch);
      }
      if (r.noise) noise.add(r.noise, d.x, (d.z0 + d.z1) / 2);
    });
  }
  const clampX = (x: number) => Math.max(-cabin.halfWidth + liquidsConfig.radius / 2, Math.min(cabin.halfWidth - liquidsConfig.radius / 2, x));
  const clampZ = (z: number) => Math.max(liquidsConfig.radius / 2, Math.min(cabin.length - liquidsConfig.radius / 2, z));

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
      pick = pickSituation(body.x, body.z, facing, sitX, sitZ, sitInterest, sitCount, ic.situation);
    }
    sitTarget = pick;
    const text = pick < 0 ? '' : situationLabel(sitVerb[pick]!, pick < doorBase ? placed[pick].type.name : pick < npcBase ? binsConfig.name : npcs[pick - npcBase].type.name);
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
      onObject(verb, pick, fx, fz);
    } else if (pick < npcBase) onBin(verb, pick - doorBase);
    else onPerson(verb, pick - npcBase, punchKnock(facing, npcsConfig.knockout, vel), null);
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
      noise.add(NOISE_OF_EVENT[kind], world.eventX[i], world.eventZ[i]);
      if (kind === EV_BREAK && o >= 0) onObject('break', o, world.eventX[i], world.eventZ[i]);
    }
    world.clearEvents();
    noise.step(dt);
    for (const n of npcs) {
      const i = n.id;
      // The physics world knocked them out (an impact, a grab): the ragdoll has taken over.
      if (people.out[i] && n.state !== 'out') knockOut(n);
      if (n.state === 'out') { people.torso(i, tmp); n.x = tmp.x; n.z = tmp.z; }
      noise.sample(n.x, n.z, heard);
      lastX[i] = n.x; lastZ[i] = n.z;
      if (updateNpc(n, dt, heard, people.held === i ? Infinity : people.torsoSpeed[i], geo, npcsConfig, rng) === NPC_GET_UP) getUp(i);
      // A walker stepping on a puddle slips (rules: slip + person), feet first and tumbling back. Their speed is what
      // this frame's walk moved them.
      if (slipGrace[i] > 0) slipGrace[i] -= dt;
      const speed = dt > 0 ? Math.hypot(n.x - lastX[i], n.z - lastZ[i]) / dt : 0;
      if (!n.seated && (n.state === 'calm' || n.state === 'panic') && people.held !== i && slips(puddles, n.x, n.z, speed, slipGrace[i], liquidsConfig)) {
        posePassenger(i, time); people.setPose(i, npcPos, npcRot);
        slipVelocity(n.yaw, speed, liquidsConfig, vel); slipSpin(n.yaw, liquidsConfig, spinV);
        if (onPerson('slip', i, vel, spinV)) slipCount++;
      }
      if (n.state !== 'out') { posePassenger(i, time); people.setPose(i, npcPos, npcRot); }
      const v = npcViews[i];
      v.setFace(faceOf(n));
      v.updateStars(n.state === 'out' || n.state === 'up', time);
    }
  }

  /** 3rd person: a passenger between the camera and the player (or the thing being aimed at) turns see-through. */
  function fadePassengers(dt: number): void {
    const third = mode === 'third', f = third ? focusPoint() : null, keep = people.held >= 0 ? people.held : target - world.count;
    const px = body.x, py = body.y + cameraConfig.thirdPerson.pivotHeight, pz = body.z, torsoR = cc.torso.width / 2;
    for (const n of npcs) {
      const i = n.id;
      let hide = false;
      if (third && i !== keep) {
        for (let part = 0; part < 2 && !hide; part++) {
          if (part === 0) people.head(i, tmp); else people.torso(i, tmp);
          const r = part === 0 ? cc.headRadius : torsoR;
          hide = sphereBlocks(pose, px, py, pz, tmp.x, tmp.y, tmp.z, r) || (f !== null && sphereBlocks(pose, f.x, f.y, f.z, tmp.x, tmp.y, tmp.z, r));
        }
      }
      const a = fadeToward(npcAlpha[i], hide, dt, cameraConfig);
      if (a !== npcAlpha[i]) { npcAlpha[i] = a; fadeCharacter(npcViews[i], a); }
    }
  }

  /** Draw transforms of upright passenger i (and, while getting up, the blend from where the ragdoll lay). */
  function posePassenger(i: number, t: number): void {
    const n = npcs[i];
    if (n.seated) seatPose(cc, n.seatX, n.cushion, n.seatZ, n.yaw, bodyPose);
    else standPose(cc, n.x, n.y, n.z, n.yaw, n.stride, n.moving, bodyPose);
    if (n.state === 'surprised') startle(bodyPose);
    else if (n.state === 'panic') flail(bodyPose, t + i);
    poseParts(cc, bodyPose, npcPos, npcRot, i * PART_COUNT);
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
    standUpAt(npcs[i], snapPos[b * 3], snapPos[b * 3 + 2], yaw, geo);
    slipGrace[i] = liquidsConfig.slip.graceSeconds;
    people.recover(i);
    posePassenger(i, time);
    people.placeUpright(i, npcPos, npcRot);
  }

  /** The player's character: walking legs and arms, arms forward while holding, punch and throw swings. */
  function posePlayer(moving: number): void {
    standPose(cc, body.x, body.y, body.z, body.heading, stride, body.grounded ? Math.min(1, moving) : 0, bodyPose);
    const punch = swing(punchT, ic.hit.swingSeconds), toss = swing(throwT, ic.throw.swingSeconds), held = holding ? 1 : 0;
    if (held) bodyPose.armL = ARM_HOLD_DEG * RAD;
    bodyPose.armR = Math.max(bodyPose.armR, held * ARM_HOLD_DEG * RAD, punch * ARM_PUNCH_DEG * RAD, toss * ARM_THROW_DEG * RAD);
    poseParts(cc, bodyPose, playerPos, playerRot, 0);
    playerView.setParts(playerPos, playerRot, 0);
    const third = mode === 'third';
    playerView.parts[1].enabled = third; playerView.parts[2].enabled = third; playerView.parts[3].enabled = third;
    if (!third) {
      scene.fpSides[0].setLocalPosition(0, held * FP_HOLD_UP_M, 0);
      scene.fpSides[1].setLocalPosition(0, held * FP_HOLD_UP_M, -Math.max(punch * FP_PUNCH_M, toss * FP_THROW_M));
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
        noise.add('throw', body.x, body.z); throwT = 0;
      } else if (people.held >= 0) {
        throwVelocity(aimYaw, aimPitch, npcs[people.held].type.weight, ic, vel);
        people.throwHeld(vel, ic.throw.spin * PASSENGER_SPIN, ic.throw.ignorePlayerSeconds, launch);
        noise.add('throw', body.x, body.z); throwT = 0;
      } else {
        const t = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.grab.reach, ic.grab.coneDeg, solids, targetWeight);
        if (t < 0) hud.toast(HUD_TEXT.nothingToGrab);
        else if (t < world.count) world.grab(t);
        else { people.grab(t - world.count); noise.add('hit', body.x, body.z); }
      }
    }
    if (takePress(input, 'hit') && hitCooldown <= 0) {
      hitCooldown = ic.hit.cooldownSeconds; punchT = 0;
      const t = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.hit.reach, ic.hit.coneDeg, solids, targetWeight);
      if (t >= 0 && t < world.count) {
        const m = world.mass(t);
        world.hit(t, hitImpulse(reachYaw, ic, impulse), hitDeltaV(ic, m), hitImpulseScale(ic, m), launch);
        noise.add('hit', targetPos[t * 3], targetPos[t * 3 + 2]);
      } else if (t >= 0) {
        onPerson('hit', t - world.count, punchKnock(reachYaw, npcsConfig.knockout, vel), null);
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

  (window as unknown as { __fp: { snapshot(): DebugSnapshot; object(i: number): unknown; npc(i: number): unknown; parts(i: number): number[]; place(x: number, z: number, yawDeg: number): void; puddle(i: number): unknown } }).__fp = {
    snapshot: () => ({
      frame, mode, orientation, x: body.x, y: body.y, z: body.z, yawDeg: look.yaw * DEG, cameraDistance: pose.distance, pulled: pose.pulled,
      camera: { x: pose.x, y: pose.y, z: pose.z }, cabin: { halfWidth: cabin.halfWidth, length: cabin.length, height: cabin.height },
      faded: fadedCount, avatarOpacity: avatarAlpha, tutorial: guide.step(), save: opened.status, layout,
      objects: { count: world.count, held: world.held, target, targetType: target < 0 ? '' : target < world.count ? world.types[target].id : 'passenger', broken: world.broken, thrown: world.thrown, pieces: world.activePieces() },
      situation: { label: sitText, kind: sitTarget < 0 ? '' : sitTarget < doorBase ? placed[sitTarget].type.id : sitTarget < npcBase ? 'bin' : 'passenger', target: sitTarget },
      puddles: puddles.active.reduce((a, x) => a + x, 0), binsOpened, slips: slipCount,
      npcs: {
        count: npcs.length, held: people.held, out: npcs.filter((n) => n.state === 'out').length, surprised: npcs.filter((n) => n.state === 'surprised').length,
        panic: npcs.filter((n) => n.state === 'panic').length, thrown: people.thrown, knockouts: npcs.reduce((a, n) => a + n.knockouts, 0), ragdolls: people.activeRagdolls(),
      },
    }),
    object: (i: number) => ({ type: world.types[i].id, state: world.state[i], x: world.pos[i * 3], y: world.pos[i * 3 + 1], z: world.pos[i * 3 + 2] }),
    /** Checks only: put the player somewhere (aisle, facing yawDeg). */
    place: (x: number, z: number, yawDeg: number) => { body.x = x; body.z = z; body.heading = look.yaw = yawDeg / DEG; },
    parts: (i: number) => Array.from(i < 0 ? playerPos : people.partPos.subarray(i * PART_COUNT * 3, (i + 1) * PART_COUNT * 3), (v) => +v.toFixed(2)),
    puddle: (i: number) => ({ x: puddles.x[i], z: puddles.z[i], r: puddles.radius(i), active: puddles.active[i] }),
    npc: (i: number) => { const n = npcs[i]; people.torso(i, tmp); return { type: n.type.id, state: n.state, seated: n.seated, strolling: n.strolling, strollT: +n.strollT.toFixed(1), out: people.out[i], x: tmp.x, y: tmp.y, z: tmp.z }; },
  };
  app.once('destroy', () => { world.dispose(); disposeInput(); disposeSettings(); hud.dispose(); guide.dispose(); removeEventListener('resize', relayout); });
}
