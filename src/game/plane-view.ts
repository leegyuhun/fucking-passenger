// The rest of the plane on screen (S5, PRD 11 look): cockpit instruments (screens, the autopilot light that turns red
// when it lets go, yokes that lean with the roll), the galley oven and coffee machine, toilet lids, the cargo hold's
// cargo net, and the oxygen masks that drop over every row with the first breach; S7: the emergency exit doors, the
// escape slide that blows up in the cabin, the engine fire outside. Presentation only.
import { Color, Entity, MeshInstance, StandardMaterial, type Application, type GraphicsDevice, type Mesh } from 'playcanvas';
import { hex, MeshBuilder } from './mesh-kit';
import type { Cabin, CabinConfig } from '../sim/cabin';
import { batchStatic } from './scene';

// Presentation sizes (m), colours and timings.
const YOKE = { column: 0.05, h: 0.22, bar: 0.32, grip: 0.06 }, SCREEN = { w: 0.32, h: 0.2, t: 0.02 }, LAMP = 0.07;
const OVEN = { w: 0.5, h: 0.42, d: 0.04, y: 1.15 }, MASK = { size: 0.1, tube: 0.012, drop: 0.55, seconds: 0.5, sway: 0.15, swayHz: 1.3 };
const EXIT = { w: 0.75, frame: 0.05, sign: { w: 0.3, h: 0.12 } }, SLIDE = { tube: 0.32, segments: 4 }, FIRE = { x: 4.2, y: 0.2, z: 5, size: 0.9, flickerHz: 9 };
const NET = { bar: 0.03 }, BLANKET = { w: 0.9, t: 0.05, d: 0.8, hang: 0.9, restY: 1.0 };
const C = {
  screen: '#3dd6ff', screen2: '#7bd389', panel: '#11151f', yoke: '#22223b', grip: '#e63946', on: '#7bd389', off: '#ff3b30',
  exit: '#e63946', exitDoor: '#dfe3ea', sign: '#7bd389', fire: '#ff7b00', fire2: '#ffd23f', oven: '#c9ced8', ovenGlass: '#22223b', coffee: '#e63946', lid: '#f2f2f2', mask: '#ffd23f', tube: '#f5f5f5', net: '#ffb703',
};
const DEG = 180 / Math.PI;

function mat(hex: string, glow = 0): StandardMaterial {
  const n = parseInt(hex.slice(1), 16), c = new Color((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
  // The colour tints the models' white vertex colours (their soft bottom shade, src/game/mesh-kit.ts).
  const m = new StandardMaterial(); m.diffuse = c; m.diffuseVertexColor = true; m.gloss = 0.35; m.useMetalness = true; m.metalness = 0;
  if (glow > 0) { m.emissive = c; m.emissiveIntensity = glow; }
  m.update();
  return m;
}
// Bevels (S9 look pass): a corner radius of this share of the smallest side, at most BEVEL_MAX (m).
const BEVEL_SHARE = 0.25, BEVEL_MAX = 0.03, WHITE = hex('#ffffff');
type Shape = 'box' | 'cylinder' | 'cone' | 'sphere';
const meshes = new Map<string, Mesh>();
/** A bevelled model of this shape and size (built once per size, white: the material gives the colour). */
function shapeMesh(device: GraphicsDevice, type: Shape, sx: number, sy: number, sz: number): Mesh {
  const key = `${type}/${sx.toFixed(3)}/${sy.toFixed(3)}/${sz.toFixed(3)}`;
  let mesh = meshes.get(key);
  if (!mesh) {
    const b = new MeshBuilder(), r = Math.min(BEVEL_MAX, Math.min(sx, sy, sz) * BEVEL_SHARE);
    if (type === 'box') b.roundedBox(sx, sy, sz, WHITE, { radius: r });
    else if (type === 'cylinder') b.place(0, 0, 0, 0, 0, 0, 1, 1, sz / sx).cylinder(sx, sy, WHITE, { bevel: r / sx });
    else if (type === 'cone') b.place(0, 0, 0, 0, 0, 0, 1, 1, sz / sx).cone(sx, sy, WHITE);
    else b.sphere(sx, sy, sz, WHITE);
    mesh = b.build(device); meshes.set(key, mesh);
  }
  return mesh;
}
let device: GraphicsDevice;
function box(parent: Entity, m: StandardMaterial, sx: number, sy: number, sz: number, x: number, y: number, z: number, type: Shape = 'box'): Entity {
  const e = new Entity('plane-part');
  e.addComponent('render', { meshInstances: [new MeshInstance(shapeMesh(device, type, sx, sy, sz), m)], castShadows: false, receiveShadows: true });
  e.setLocalPosition(x, y, z); parent.addChild(e);
  return e;
}

export interface PlaneView {
  /** autopilot: its light; roll (deg): the yokes lean; masksT: seconds since the masks dropped (-1: still up). */
  update(autopilot: boolean, roll: number, masksT: number, time: number): void;
  /** The escape slide (S7) blown up from the exit at (x, z), toward the aisle: k 0..1 how far, k < 0 hides it. */
  setSlide(x: number, z: number, k: number, length: number, height: number, color: string): void;
  /** The engine fire seen through the windows (S7): on, and the time for the flicker. */
  setFire(on: boolean, time: number): void;
  /** The suppression blanket (S6) over (x, z): k 0 = high above, 1 = on the player; k < 0 hides it. */
  setBlanket(x: number, z: number, k: number): void;
}

export function buildPlaneView(app: Application, cabin: Cabin, c: CabinConfig, blanket: { color: string; dropHeight: number }): PlaneView {
  device = app.graphicsDevice;
  const root = new Entity('plane'); app.root.addChild(root);
  const m = Object.fromEntries(Object.entries(C).map(([k, v]) => [k, mat(v, k === 'screen' || k === 'screen2' || k === 'on' || k === 'off' || k === 'sign' || k === 'fire' || k === 'fire2' ? 0.9 : 0)])) as Record<keyof typeof C, StandardMaterial>;
  // Cockpit: screens on the console top, a lamp for the autopilot, and the yokes.
  const consoleZ = cabin.zMin + c.consoleDepth, top = c.consoleHeight;
  for (const x of [-1.05, -0.45, 0.45, 1.05]) {
    const s = box(root, m.panel, SCREEN.w + 0.04, SCREEN.h + 0.04, SCREEN.t, x, top + SCREEN.h / 2 + 0.05, consoleZ - 0.35);
    s.setLocalEulerAngles(-20, 0, 0);
    box(root, Math.abs(x) > 0.8 ? m.screen2 : m.screen, SCREEN.w, SCREEN.h, SCREEN.t, x, top + SCREEN.h / 2 + 0.05, consoleZ - 0.34).setLocalEulerAngles(-20, 0, 0);
  }
  const lampOn = box(root, m.on, LAMP, LAMP / 2, LAMP, 0, top + LAMP / 4, consoleZ - 0.15, 'cylinder');
  const lampOff = box(root, m.off, LAMP, LAMP / 2, LAMP, 0, top + LAMP / 4, consoleZ - 0.15, 'cylinder'); lampOff.enabled = false;
  const yokes: Entity[] = [];
  for (const f of cabin.fixtures) {
    if (f.kind !== 'yoke') continue;
    const g = new Entity('yoke'); g.setLocalPosition(f.x, f.y - YOKE.h / 2, f.z); root.addChild(g);
    box(g, m.yoke, YOKE.column, YOKE.h, YOKE.column, 0, 0, 0);
    box(g, m.yoke, YOKE.bar, YOKE.column, YOKE.column, 0, YOKE.h / 2, 0);
    for (const s of [-1, 1]) box(g, m.grip, YOKE.grip, YOKE.grip * 2, YOKE.grip, s * YOKE.bar / 2, YOKE.h / 2 + YOKE.grip / 2, 0);
    yokes.push(g);
  }
  // Galley: an oven and a coffee machine in the cabinets' front faces.
  const [g0, g1] = cabin.zones.galley, ovenX = cabin.halfWidth - c.counterDepth - OVEN.d / 2;
  for (const side of [-1, 1]) {
    box(root, m.oven, OVEN.d, OVEN.h, OVEN.w, side * ovenX, OVEN.y + OVEN.h / 2, (g0 + g1) / 2 - 0.4);
    box(root, m.ovenGlass, OVEN.d + 0.005, OVEN.h * 0.6, OVEN.w * 0.75, side * ovenX, OVEN.y + OVEN.h / 2, (g0 + g1) / 2 - 0.4);
    box(root, m.coffee, OVEN.d, OVEN.h * 0.7, OVEN.w * 0.6, side * ovenX, OVEN.y + OVEN.h * 0.35, (g0 + g1) / 2 + 0.45);
  }
  // Toilets: a lid on each bowl.
  for (const p of cabin.parts) if (p.kind === 'toilet') {
    const b = p.box;
    box(root, m.lid, b.x1 - b.x0 + 0.02, 0.03, (b.z1 - b.z0) * 0.8, (b.x0 + b.x1) / 2, b.y1 + 0.015, b.z0 + (b.z1 - b.z0) * 0.45);
  }
  // Cargo hold: a cargo net across the back.
  const k1 = cabin.zones.cargo[1];
  for (let x = -cabin.halfWidth + 0.3; x < cabin.halfWidth; x += 0.35) box(root, m.net, NET.bar, c.cabinHeight - 0.3, NET.bar, x, (c.cabinHeight - 0.3) / 2, k1 - 0.6);
  for (let y = 0.4; y < c.cabinHeight - 0.3; y += 0.4) box(root, m.net, cabin.halfWidth * 2 - 0.4, NET.bar, NET.bar, 0, y, k1 - 0.6);
  // Oxygen masks: one per row and side over the seats, hidden until they drop.
  const masks: Entity[] = [];
  for (const z of cabin.rowZ) for (const side of [-1, 1]) {
    const g = new Entity('mask'); g.setLocalPosition(side * (c.aisleWidth / 2 + c.seatWidth), c.cabinHeight - c.binHeight, z + c.seatDepth / 2); g.enabled = false; root.addChild(g);
    box(g, m.tube, MASK.tube, MASK.drop, MASK.tube, 0, -MASK.drop / 2, 0, 'cylinder');
    box(g, m.mask, MASK.size, MASK.size * 0.8, MASK.size, 0, -MASK.drop, 0, 'cone');
    masks.push(g);
  }
  // Emergency exits: a pale door with a red frame and a green EXIT sign above.
  for (const f of cabin.fixtures) {
    if (f.kind !== 'exit') continue;
    const side = Math.sign(f.x), x = side * (cabin.halfWidth - 0.02);
    box(root, m.exit, 0.03, c.doorHeight + EXIT.frame, EXIT.w + EXIT.frame * 2, x, (c.doorHeight + EXIT.frame) / 2, f.z);
    box(root, m.exitDoor, 0.04, c.doorHeight - EXIT.frame, EXIT.w, x - side * 0.01, c.doorHeight / 2, f.z);
    box(root, m.grip, 0.06, 0.05, 0.25, x - side * 0.04, f.y, f.z);
    box(root, m.sign, 0.04, EXIT.sign.h, EXIT.sign.w, x - side * 0.01, c.doorHeight + EXIT.frame + EXIT.sign.h, f.z);
  }
  // The escape slide: fat yellow tubes, scaled out from the door as it blows up.
  const slide = new Entity('slide'); slide.enabled = false; root.addChild(slide);
  let slideMat: StandardMaterial | null = null;
  // Engine fire: flames outside both sides, seen through the windows.
  const fires: Entity[] = [];
  for (const s of [-1, 1]) {
    const g = new Entity('fire'); g.setLocalPosition(s * FIRE.x, FIRE.y, FIRE.z); g.enabled = false; root.addChild(g);
    box(g, m.fire, FIRE.size, FIRE.size * 1.6, FIRE.size, 0, FIRE.size * 0.6, 0, 'cone');
    box(g, m.fire2, FIRE.size * 0.6, FIRE.size, FIRE.size * 0.6, 0, FIRE.size * 0.4, 0, 'cone');
    fires.push(g);
  }
  // The blanket thrown over the player when the round is lost: a big soft slab with a fold.
  const cloth = new Entity('blanket'); cloth.enabled = false; root.addChild(cloth);
  const clothMat = mat(blanket.color);
  box(cloth, clothMat, BLANKET.w, BLANKET.t, BLANKET.d, 0, 0, 0);
  for (const s of [-1, 1]) box(cloth, clothMat, BLANKET.t, BLANKET.hang, BLANKET.d, s * BLANKET.w / 2, -BLANKET.hang / 2, 0);
  // Everything placed straight on the root never moves again (the lamps toggle): static batch (S8).
  for (const e of root.children) if (e.name === 'plane-part' && e !== lampOn && e !== lampOff) batchStatic(app, e as Entity);
  let shownOn = true, masksShown = false;
  return {
    setSlide(x, z, k, length, height, color) {
      slide.enabled = k >= 0;
      if (k < 0) return;
      if (!slideMat) {
        slideMat = mat(color);
        const seg = length / SLIDE.segments;
        for (let i = 0; i < SLIDE.segments; i++) {
          const y = height * (1 - (i + 0.5) / SLIDE.segments);
          for (const s of [-1, 1]) box(slide, slideMat, SLIDE.tube, seg, SLIDE.tube, (i + 0.5) * seg, y, s * 0.45, 'cylinder').setLocalEulerAngles(0, 0, 90);
          box(slide, slideMat, seg, 0.08, 0.9, (i + 0.5) * seg, y - SLIDE.tube / 2, 0);
        }
      }
      const e = Math.min(1, k);
      slide.setLocalPosition(x, 0, z); slide.setLocalEulerAngles(0, x > 0 ? 180 : 0, 0);
      slide.setLocalScale(Math.max(0.05, e), 0.3 + 0.7 * e, 1);
    },
    setFire(on, time) {
      for (const g of fires) {
        if (g.enabled !== on) g.enabled = on;
        if (on) { const f = 1 + 0.15 * Math.sin(time * FIRE.flickerHz * 2 * Math.PI); g.setLocalScale(f, 1 + 0.25 * Math.sin(time * FIRE.flickerHz * 3.7), f); }
      }
    },
    setBlanket(x, z, k) {
      cloth.enabled = k >= 0;
      if (k < 0) return;
      const e = Math.min(1, k), y = BLANKET.restY + (1 - e * e) * blanket.dropHeight;
      cloth.setLocalPosition(x, y, z); cloth.setLocalEulerAngles(0, (1 - e) * 90, (1 - e) * 25);
    },
    update(autopilot, roll, masksT, time) {
      if (autopilot !== shownOn) { shownOn = autopilot; lampOn.enabled = autopilot; lampOff.enabled = !autopilot; }
      for (const y of yokes) y.setLocalEulerAngles(0, 0, -roll * 0.8);
      if (masksT < 0) { if (masksShown) { masksShown = false; for (const g of masks) g.enabled = false; } return; }
      if (!masksShown) { masksShown = true; for (const g of masks) g.enabled = true; }
      const k = Math.min(1, masksT / MASK.seconds);
      for (let i = 0; i < masks.length; i++) {
        masks[i].setLocalScale(1, Math.max(0.01, k), 1);
        masks[i].setLocalEulerAngles(Math.sin(time * MASK.swayHz * 2 * Math.PI + i) * MASK.sway * DEG, 0, 0);
      }
    },
  };
}
