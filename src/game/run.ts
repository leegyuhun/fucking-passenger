// The game: walk the economy cabin, switch 1st/3rd person, turn the phone (S0); grab, throw and hit loose and breakable
// things (S1); passengers who get surprised, panic, run, get knocked out, fly as ragdolls and get up again (S2).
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
const NOISE_OF_EVENT: NoiseKind[] = [];
NOISE_OF_EVENT[EV_BREAK] = 'break'; NOISE_OF_EVENT[EV_KNOCKOUT] = 'knockOut'; NOISE_OF_EVENT[EV_LAND] = 'land';

/** Read-only state for browser checks (tests/browser/smoke.mjs). */
export interface DebugSnapshot {
  frame: number; mode: ViewMode; orientation: Orientation; x: number; y: number; z: number; yawDeg: number;
  cameraDistance: number; pulled: boolean; camera: { x: number; y: number; z: number }; cabin: { halfWidth: number; length: number; height: number }; faded: number; avatarOpacity: number; tutorial: string; save: string; layout: ControlLayout;
  objects: { count: number; held: number; target: number; targetType: string; broken: number; thrown: number; pieces: number };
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
  const playerView = buildCharacter(app, scene.root, cc, cc.player, 'player', true);
  // Passengers own their materials so one hiding the player can turn see-through on its own.
  const npcViews = npcs.map((n) => buildCharacter(app, scene.root, cc, npcsConfig.looks[n.look], `passenger-${n.id}`, true));
  const npcAlpha = new Float32Array(npcs.length).fill(1);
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
  const guide = installTutorialCard(doc, tutorialConfig, { distanceWalked: () => walked, throws: () => people.thrown, binsOpened: () => 0, slips: () => 0, bestCombo: () => 0 },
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
  let time = 0, target = -1, arcCount = 0, hitCooldown = 0, punchT = Infinity, throwT = Infinity, holding = false;
  app.on('update', (dt: number) => {
    frame++;
    if (takePress(input, 'view')) setMode(toggleView(mode));
    if (takePress(input, 'situation')) hud.toast(HUD_TEXT.later('상황 행동'));
    takeLook(input, drag);
    dragLook(look, drag.dx, drag.dy, inputConfig.look.touchDegPerPx, cameraConfig);
    moveAxes(input, axes);
    wishFromInput(axes.x, axes.y, look.yaw, wish);
    // Standing passengers shove the player first, so the step's collision pass keeps them out of seats and walls,
    // and a shove never counts as walking (guide step 1).
    pushOutOfNpcs(body, movementConfig.radius, npcs, NPC_PUSH_RADIUS);
    const px = body.x, pz = body.z;
    stepBody(body, wish, takePress(input, 'jump'), dt, movementConfig, cabin.solids, cabin.height);
    const moved = Math.hypot(body.x - px, body.z - pz);
    walked += moved; stride += moved;

    if (mode === 'third') {
      followHeading(look, body.heading, wish.magnitude > 0, dt, cameraConfig);
      thirdPersonPose(body, look, orientation, cameraConfig, cabin.cameraBlockers, pose);
      markOccluders(pose, body, cameraConfig, cabin.faders, occluding, focusPoint());
      avatarAlpha = avatarOpacity(pose.distance, cameraConfig);
    } else {
      body.heading = look.yaw;
      firstPersonPose(body, look, prefs.fovDeg, cameraConfig, pose);
      occluding.fill(0);
      avatarAlpha = 1;
    }
    fadedCount = 0;
    for (const p of cabin.faders) {
      const a = fadeToward(opacity[p.id], occluding[p.id] === 1, dt, cameraConfig);
      opacity[p.id] = a; if (a < 1) fadedCount++;
      const m = scene.fadeMaterials[p.id]; if (m) setOpacity(m, a);
    }
    interact(dt);
    passengers(dt);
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
    hud.update(dt);
    guide.update(dt);
  });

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
    for (let e = 0; e < world.eventCount; e++) { const i = world.eventAt(e); noise.add(NOISE_OF_EVENT[world.eventKind[i]], world.eventX[i], world.eventZ[i]); }
    world.clearEvents();
    noise.step(dt);
    for (const n of npcs) {
      const i = n.id;
      // The physics world knocked them out (an impact, a grab): the ragdoll has taken over.
      if (people.out[i] && n.state !== 'out') knockOut(n);
      if (n.state === 'out') { people.torso(i, tmp); n.x = tmp.x; n.z = tmp.z; }
      noise.sample(n.x, n.z, heard);
      const speed = people.held === i ? Infinity : people.torsoSpeed[i];
      if (updateNpc(n, dt, heard, speed, geo, npcsConfig) === NPC_GET_UP) getUp(i);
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
        const t = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.grab.reach, ic.grab.coneDeg, cabin.solids, targetWeight);
        if (t < 0) hud.toast(HUD_TEXT.nothingToGrab);
        else if (t < world.count) world.grab(t);
        else { people.grab(t - world.count); noise.add('hit', body.x, body.z); }
      }
    }
    if (takePress(input, 'hit') && hitCooldown <= 0) {
      hitCooldown = ic.hit.cooldownSeconds; punchT = 0;
      const t = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.hit.reach, ic.hit.coneDeg, cabin.solids, targetWeight);
      if (t >= 0 && t < world.count) {
        const m = world.mass(t);
        world.hit(t, hitImpulse(reachYaw, ic, impulse), hitDeltaV(ic, m), hitImpulseScale(ic, m), launch);
        noise.add('hit', targetPos[t * 3], targetPos[t * 3 + 2]);
      } else if (t >= 0) {
        people.knockOut(t - world.count, punchKnock(reachYaw, npcsConfig.knockout, vel), launch);
        noise.add('hit', targetPos[t * 3], targetPos[t * 3 + 2]);
      }
    }
    const carrying = people.held >= 0;
    if (world.held >= 0 || carrying) {
      // 3rd person: while holding, the character faces the aim, so the arc and the throw start in front of it.
      if (!first) body.heading = aimYaw;
      eye.x = pose.x; eye.y = pose.y; eye.z = pose.z;
      holdPoint(first, body.x, body.y, body.z, body.heading, eye, pose.yaw, pose.pitch, ic, cabin.solids, hold, carrying ? ic.holdPassenger : ic.hold);
      const yaw = first ? pose.yaw : body.heading;
      if (carrying) people.setHold(hold.x, hold.y, hold.z, yaw); else world.setHold(hold.x, hold.y, hold.z, yaw);
      throwVelocity(aimYaw, aimPitch, carrying ? npcs[people.held].type.weight : world.types[world.held].weight, ic, vel);
      arcCount = throwArc(hold.x, hold.y, hold.z, vel, physicsConfig.gravity, cabin.height, cabin.solids, ic, arc, carrying ? passengerReach : arcMargin[world.held]);
      target = -1;
    } else {
      arcCount = 0;
      target = pickTarget(cx, cy, cz, reachYaw, targetPos, usable, targets, ic.grab.reach, ic.grab.coneDeg, cabin.solids, targetWeight);
    }
    if (holding !== world.holding()) { holding = world.holding(); hud.setHolding(holding); }
  }

  (window as unknown as { __fp: { snapshot(): DebugSnapshot; object(i: number): unknown; npc(i: number): unknown; parts(i: number): number[]; place(x: number, z: number, yawDeg: number): void } }).__fp = {
    snapshot: () => ({
      frame, mode, orientation, x: body.x, y: body.y, z: body.z, yawDeg: look.yaw * DEG, cameraDistance: pose.distance, pulled: pose.pulled,
      camera: { x: pose.x, y: pose.y, z: pose.z }, cabin: { halfWidth: cabin.halfWidth, length: cabin.length, height: cabin.height },
      faded: fadedCount, avatarOpacity: avatarAlpha, tutorial: guide.step(), save: opened.status, layout,
      objects: { count: world.count, held: world.held, target, targetType: target < 0 ? '' : target < world.count ? world.types[target].id : 'passenger', broken: world.broken, thrown: world.thrown, pieces: world.activePieces() },
      npcs: {
        count: npcs.length, held: people.held, out: npcs.filter((n) => n.state === 'out').length, surprised: npcs.filter((n) => n.state === 'surprised').length,
        panic: npcs.filter((n) => n.state === 'panic').length, thrown: people.thrown, knockouts: npcs.reduce((a, n) => a + n.knockouts, 0), ragdolls: people.activeRagdolls(),
      },
    }),
    object: (i: number) => ({ type: world.types[i].id, state: world.state[i], x: world.pos[i * 3], y: world.pos[i * 3 + 1], z: world.pos[i * 3 + 2] }),
    /** Checks only: put the player somewhere (aisle, facing yawDeg). */
    place: (x: number, z: number, yawDeg: number) => { body.x = x; body.z = z; body.heading = look.yaw = yawDeg / DEG; },
    parts: (i: number) => Array.from(i < 0 ? playerPos : people.partPos.subarray(i * PART_COUNT * 3, (i + 1) * PART_COUNT * 3), (v) => +v.toFixed(2)),
    npc: (i: number) => { const n = npcs[i]; people.torso(i, tmp); return { type: n.type.id, state: n.state, seated: n.seated, out: people.out[i], x: tmp.x, y: tmp.y, z: tmp.z }; },
  };
  app.once('destroy', () => { world.dispose(); disposeInput(); disposeSettings(); hud.dispose(); guide.dispose(); removeEventListener('resize', relayout); });
}
