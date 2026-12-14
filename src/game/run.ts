// The game: walk the economy cabin, switch 1st/3rd person, turn the phone (S0); grab, throw and hit loose and breakable
// things (S1). Wires the pure sim (movement, camera, layout, input, interaction) and the physics world to PlayCanvas and
// the DOM. The frame loop allocates nothing of its own (the physics engine returns small vectors when read).
import { Application } from 'playcanvas';
import { buildCabin } from '../sim/cabin';
import { avatarOpacity, dragLook, fadeToward, firstPersonPose, followHeading, initialView, markOccluders, newLook, newPose, orientationOf, thirdPersonPose, toggleView, type Orientation, type ViewMode } from '../sim/camera';
import { moveAxes, newInput, takeLook, takePress } from '../sim/input';
import { controlLayout, type ControlLayout, type Insets } from '../sim/layout';
import { newBody, stepBody, wishFromInput } from '../sim/movement';
import { hitDeltaV, hitImpulse, hitImpulseScale, holdPoint, pickTarget, swing, throwArc, throwPitch, throwVelocity } from '../sim/interact';
import { placeObjects, reachRadius } from '../sim/objects';
import { initPhysics, PhysicsWorld } from '../physics/world';
import { nextOption, nextQuality } from '../sim/quality';
import { cabinConfig } from '../data/cabin';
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
import { installHud, HUD_TEXT } from './hud';
import { installDomInput } from './input-dom';
import { installSettingsMenu } from './settings-menu';
import { installTutorialCard } from './tutorial-card';

const DEG = 180 / Math.PI;
// Arm poses (degrees forward from hanging, metres for the 1st-person arms): presentation only.
const ARM_HOLD_DEG = 70, ARM_PUNCH_DEG = 95, ARM_THROW_DEG = 140, FP_PUNCH_M = 0.2, FP_HOLD_UP_M = 0.06, FP_THROW_M = 0.16;

/** Read-only state for browser checks (tests/browser/smoke.mjs). */
export interface DebugSnapshot {
  frame: number; mode: ViewMode; orientation: Orientation; x: number; y: number; z: number; yawDeg: number;
  cameraDistance: number; pulled: boolean; camera: { x: number; y: number; z: number }; cabin: { halfWidth: number; length: number; height: number }; faded: number; avatarOpacity: number; tutorial: string; save: string; layout: ControlLayout;
  objects: { count: number; held: number; target: number; targetType: string; broken: number; thrown: number; pieces: number };
}

function safeInsets(doc: Document): Insets {
  const cs = getComputedStyle(doc.documentElement), px = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
  return { top: px('--safe-top'), right: px('--safe-right'), bottom: px('--safe-bottom'), left: px('--safe-left') };
}

export async function runGame(app: Application, canvas: HTMLCanvasElement): Promise<void> {
  await initPhysics();
  const doc = document, cabin = buildCabin(cabinConfig), scene = buildScene(app, cabin);
  const placed = placeObjects(cabin, cabinConfig, objectsConfig);
  const store = browserStore(), channel = buildChannel();
  const opened = openSave(store, channel, () => defaultSave(qualityConfig.default, cameraConfig.firstPerson.fovDefault));
  const prefs = opened.save.prefs, persist = () => writeSave(store, channel, opened);
  const startQ = qualityConfig.levels[prefs.quality];
  const world = new PhysicsWorld(cabin, placed, movementConfig, physicsConfig, { seconds: startQ.debrisSeconds, max: startQ.debrisMax });
  const objectsView = buildObjectsView(app, placed, physicsConfig.piecePool, ic.throw.arcPoints);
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
    world.setDebris(q.debrisSeconds, q.debrisMax);
    app.resizeCanvas(innerWidth, innerHeight);
  };
  const setMode = (m: ViewMode) => { mode = m; prefs.view = m; persist(); hud.setView(m); };
  applyQuality(); hud.setView(mode);

  let walked = 0;
  // Guide step 2 counts thrown passengers (broadest signal: any throw of a passenger); passengers arrive in S2.
  const guide = installTutorialCard(doc, tutorialConfig, { distanceWalked: () => walked, throws: () => 0, binsOpened: () => 0, slips: () => 0, bestCombo: () => 0 },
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

  let frame = 0, avatarAlpha = 1, fadedCount = 0;
  const cam = scene.camera, avatar = scene.avatar;
  const arcMargin = placed.map((o) => reachRadius(o.type));
  const usable = new Uint8Array(world.count), arc = new Float32Array(ic.throw.arcPoints * 3);
  const hold = { x: 0, y: 0, z: 0 }, vel = { x: 0, y: 0, z: 0 }, impulse = { x: 0, y: 0, z: 0 }, eye = { x: 0, y: 0, z: 0 }, focus = { x: 0, y: 0, z: 0 };
  let time = 0, target = -1, arcCount = 0, hitCooldown = 0, punchT = Infinity, throwT = Infinity, holding = false;
  app.on('update', (dt: number) => {
    frame++;
    if (takePress(input, 'view')) setMode(toggleView(mode));
    if (takePress(input, 'situation')) hud.toast(HUD_TEXT.later('상황 행동'));
    takeLook(input, drag);
    dragLook(look, drag.dx, drag.dy, inputConfig.look.touchDegPerPx, cameraConfig);
    moveAxes(input, axes);
    wishFromInput(axes.x, axes.y, look.yaw, wish);
    const px = body.x, pz = body.z;
    stepBody(body, wish, takePress(input, 'jump'), dt, movementConfig, cabin.solids, cabin.height);
    walked += Math.hypot(body.x - px, body.z - pz);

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
    for (const m of avatar.materials) setOpacity(m, mode === 'third' ? avatarAlpha : 1);
    avatar.root.setLocalPosition(body.x, body.y, body.z);
    avatar.root.setLocalEulerAngles(0, body.heading * DEG, 0);
    avatar.head.enabled = mode === 'third';
    for (const a of avatar.arms) a.enabled = mode === 'third';
    poseArms();
    scene.fpArms.enabled = mode === 'first';
    cam.setLocalPosition(pose.x, pose.y, pose.z);
    cam.setLocalEulerAngles(pose.pitch * DEG, pose.yaw * DEG, 0);
    if (cam.camera && cam.camera.fov !== pose.fovDeg) cam.camera.fov = pose.fovDeg;
    world.setPlayer(body.x, body.y, body.z);
    world.advance(dt);
    objectsView.update(world, target, arc, arcCount, time, pose);
    hud.update(dt);
    guide.update(dt);
  });

  /** What the camera keeps visible besides the player: the held thing, else the grab target (last frame's). */
  function focusPoint(): { x: number; y: number; z: number } | null {
    const i = world.held >= 0 ? world.held : target;
    if (i < 0) return null;
    focus.x = world.pos[i * 3]; focus.y = world.pos[i * 3 + 1]; focus.z = world.pos[i * 3 + 2];
    return focus;
  }

  /** Grab / throw / hit for this frame (PRD 6.2: grab button and right click, hit button and left click). */
  function interact(dt: number): void {
    time += dt; hitCooldown -= dt; punchT += dt; throwT += dt;
    const first = mode === 'first', reachYaw = first ? look.yaw : body.heading;
    const cx = body.x, cy = body.y + ic.chestHeight, cz = body.z;
    for (let i = 0; i < world.count; i++) usable[i] = world.usable(i) ? 1 : 0;
    const aimYaw = first ? pose.yaw : look.yaw, aimPitch = throwPitch(first ? pose.pitch : look.pitch, ic);
    if (takePress(input, 'grab')) {
      const held = world.held;
      if (held >= 0) {
        throwVelocity(aimYaw, aimPitch, world.types[held].weight, ic, vel);
        world.throwHeld(vel, ic.throw.spin, ic.throw.ignorePlayerSeconds);
        throwT = 0;
      } else {
        const t = pickTarget(cx, cy, cz, reachYaw, world.pos, usable, world.count, ic.grab.reach, ic.grab.coneDeg, cabin.solids);
        if (t >= 0) world.grab(t); else hud.toast(HUD_TEXT.nothingToGrab);
      }
    }
    if (takePress(input, 'hit') && hitCooldown <= 0) {
      hitCooldown = ic.hit.cooldownSeconds; punchT = 0;
      const t = pickTarget(cx, cy, cz, reachYaw, world.pos, usable, world.count, ic.hit.reach, ic.hit.coneDeg, cabin.solids);
      if (t >= 0) {
        const m = world.mass(t);
        world.hit(t, hitImpulse(reachYaw, ic, impulse), hitDeltaV(ic, m), hitImpulseScale(ic, m));
      }
    }
    if (world.held >= 0) {
      // 3rd person: while holding, the character faces the aim, so the arc and the throw start in front of it.
      if (!first) body.heading = aimYaw;
      eye.x = pose.x; eye.y = pose.y; eye.z = pose.z;
      holdPoint(first, body.x, body.y, body.z, body.heading, eye, pose.yaw, pose.pitch, ic, cabin.solids, hold);
      world.setHold(hold.x, hold.y, hold.z, first ? pose.yaw : body.heading);
      throwVelocity(aimYaw, aimPitch, world.types[world.held].weight, ic, vel);
      arcCount = throwArc(hold.x, hold.y, hold.z, vel, physicsConfig.gravity, cabin.height, cabin.solids, ic, arc, arcMargin[world.held]);
      target = -1;
    } else {
      arcCount = 0;
      target = pickTarget(cx, cy, cz, reachYaw, world.pos, usable, world.count, ic.grab.reach, ic.grab.coneDeg, cabin.solids);
    }
    if (holding !== world.held >= 0) { holding = world.held >= 0; hud.setHolding(holding); }
  }

  /** Arms: forward while holding, a punch swing on the right arm, an overhead swing when throwing. */
  function poseArms(): void {
    const punch = swing(punchT, ic.hit.swingSeconds), toss = swing(throwT, ic.throw.swingSeconds), held = holding ? 1 : 0;
    if (mode === 'third') {
      avatar.arms[0].setLocalEulerAngles(held * ARM_HOLD_DEG, 0, 0);
      avatar.arms[1].setLocalEulerAngles(Math.max(held * ARM_HOLD_DEG, punch * ARM_PUNCH_DEG, toss * ARM_THROW_DEG), 0, 0);
    } else {
      scene.fpSides[0].setLocalPosition(0, held * FP_HOLD_UP_M, 0);
      scene.fpSides[1].setLocalPosition(0, held * FP_HOLD_UP_M, -Math.max(punch * FP_PUNCH_M, toss * FP_THROW_M));
    }
  }

  (window as unknown as { __fp: { snapshot(): DebugSnapshot; object(i: number): unknown } }).__fp = {
    snapshot: () => ({
      frame, mode, orientation, x: body.x, y: body.y, z: body.z, yawDeg: look.yaw * DEG, cameraDistance: pose.distance, pulled: pose.pulled,
      camera: { x: pose.x, y: pose.y, z: pose.z }, cabin: { halfWidth: cabin.halfWidth, length: cabin.length, height: cabin.height },
      faded: fadedCount, avatarOpacity: avatarAlpha, tutorial: guide.step(), save: opened.status, layout,
      objects: { count: world.count, held: world.held, target, targetType: target >= 0 ? world.types[target].id : '', broken: world.broken, thrown: world.thrown, pieces: world.activePieces() },
    }),
    object: (i: number) => ({ type: world.types[i].id, state: world.state[i], x: world.pos[i * 3], y: world.pos[i * 3 + 1], z: world.pos[i * 3 + 2] }),
  };
  app.once('destroy', () => { world.dispose(); disposeInput(); disposeSettings(); hud.dispose(); guide.dispose(); removeEventListener('resize', relayout); });
}
