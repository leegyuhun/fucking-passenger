// S0 game: walk the economy cabin, switch 1st/3rd person, turn the phone. Wires the pure sim (movement, camera,
// layout, input) to PlayCanvas and the DOM. The frame loop allocates nothing.
import { Application } from 'playcanvas';
import { buildCabin } from '../sim/cabin';
import { avatarOpacity, dragLook, fadeToward, firstPersonPose, followHeading, initialView, markOccluders, newLook, newPose, orientationOf, thirdPersonPose, toggleView, type Orientation, type ViewMode } from '../sim/camera';
import { moveAxes, newInput, takeLook, takePress } from '../sim/input';
import { controlLayout, type ControlLayout, type Insets } from '../sim/layout';
import { newBody, stepBody, wishFromInput } from '../sim/movement';
import { nextOption, nextQuality } from '../sim/quality';
import { cabinConfig } from '../data/cabin';
import { cameraConfig } from '../data/camera';
import { controlsConfig } from '../data/controls';
import { inputConfig } from '../data/input';
import { movementConfig } from '../data/movement';
import { qualityConfig } from '../data/quality';
import { tutorialConfig } from '../data/tutorial';
import { browserStore, buildChannel, defaultSave, openSave, rememberTutorial, requestRestart, tutorialSeen, writeSave } from './save-store';
import { buildScene, setOpacity } from './scene';
import { installHud, HUD_TEXT } from './hud';
import { installDomInput } from './input-dom';
import { installSettingsMenu } from './settings-menu';
import { installTutorialCard } from './tutorial-card';

const DEG = 180 / Math.PI;

/** Read-only state for browser checks (tests/browser/smoke.mjs). */
export interface DebugSnapshot {
  frame: number; mode: ViewMode; orientation: Orientation; x: number; y: number; z: number; yawDeg: number;
  cameraDistance: number; pulled: boolean; camera: { x: number; y: number; z: number }; cabin: { halfWidth: number; length: number; height: number }; faded: number; avatarOpacity: number; tutorial: string; save: string; layout: ControlLayout;
}

function safeInsets(doc: Document): Insets {
  const cs = getComputedStyle(doc.documentElement), px = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
  return { top: px('--safe-top'), right: px('--safe-right'), bottom: px('--safe-bottom'), left: px('--safe-left') };
}

export function runGame(app: Application, canvas: HTMLCanvasElement): void {
  const doc = document, cabin = buildCabin(cabinConfig), scene = buildScene(app, cabin);
  const store = browserStore(), channel = buildChannel();
  const opened = openSave(store, channel, () => defaultSave(qualityConfig.default, cameraConfig.firstPerson.fovDefault));
  const prefs = opened.save.prefs, persist = () => writeSave(store, channel, opened);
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
    app.resizeCanvas(innerWidth, innerHeight);
  };
  const setMode = (m: ViewMode) => { mode = m; prefs.view = m; persist(); hud.setView(m); };
  applyQuality(); hud.setView(mode);

  let walked = 0;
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
  app.on('update', (dt: number) => {
    frame++;
    if (takePress(input, 'view')) setMode(toggleView(mode));
    if (takePress(input, 'grab')) hud.toast(HUD_TEXT.later('잡기·던지기'));
    if (takePress(input, 'hit')) hud.toast(HUD_TEXT.later('때리기'));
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
      markOccluders(pose, body, cameraConfig, cabin.faders, occluding);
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
    for (const m of avatar.materials) setOpacity(m, mode === 'third' ? avatarAlpha : 1);
    avatar.root.setLocalPosition(body.x, body.y, body.z);
    avatar.root.setLocalEulerAngles(0, body.heading * DEG, 0);
    avatar.head.enabled = mode === 'third';
    for (const a of avatar.arms) a.enabled = mode === 'third';
    scene.fpArms.enabled = mode === 'first';
    cam.setLocalPosition(pose.x, pose.y, pose.z);
    cam.setLocalEulerAngles(pose.pitch * DEG, pose.yaw * DEG, 0);
    if (cam.camera && cam.camera.fov !== pose.fovDeg) cam.camera.fov = pose.fovDeg;
    hud.update(dt);
    guide.update(dt);
  });

  (window as unknown as { __fp: { snapshot(): DebugSnapshot } }).__fp = {
    snapshot: () => ({
      frame, mode, orientation, x: body.x, y: body.y, z: body.z, yawDeg: look.yaw * DEG, cameraDistance: pose.distance, pulled: pose.pulled,
      camera: { x: pose.x, y: pose.y, z: pose.z }, cabin: { halfWidth: cabin.halfWidth, length: cabin.length, height: cabin.height },
      faded: fadedCount, avatarOpacity: avatarAlpha, tutorial: guide.step(), save: opened.status, layout,
    }),
  };
  app.once('destroy', () => { disposeInput(); disposeSettings(); hud.dispose(); guide.dispose(); removeEventListener('resize', relayout); });
}
