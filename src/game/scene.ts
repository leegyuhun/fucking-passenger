// The plane's inside (S5 look, PRD 11): the parts from src/sim/cabin.ts as bright low-poly boxes with seat headrests
// and armrests, warm ceiling light strips, a sky with clouds going by in every window, the lights and the camera with
// 1st-person arms. Presentation only: positions come from sim.
import { ADDRESS_REPEAT, Application, FOG_LINEAR, BLEND_NONE, BLEND_NORMAL, Color, Entity, PIXELFORMAT_RGBA8, StandardMaterial, Texture, Vec2 } from 'playcanvas';
import type { Cabin, PartKind } from '../sim/cabin';
import type { Look } from '../sim/character';

const PALETTE: Record<PartKind, [number, number, number]> = {
  floor: [0.33, 0.35, 0.62], ceiling: [0.96, 0.95, 0.9], wall: [0.95, 0.91, 0.8], bulkhead: [0.84, 0.8, 0.74],
  seat: [0.16, 0.55, 0.72], seatBack: [0.13, 0.46, 0.64], bin: [0.86, 0.87, 0.9], window: [0.62, 0.85, 1],
  tile: [0.78, 0.8, 0.84], deck: [0.42, 0.45, 0.5], partition: [0.93, 0.88, 0.76], counter: [0.82, 0.84, 0.88],
  cabinet: [0.9, 0.9, 0.93], console: [0.2, 0.24, 0.32], toilet: [1, 1, 1], sink: [0.85, 0.9, 0.95], mirror: [0.75, 0.9, 1],
};

// Art sizes (m): headrest, its cloth cover, armrests; ceiling light strips; the sky texture (px) and its clouds.
const HEADREST = { h: 0.24, d: 0.06, inset: 0.05 }, ARM = { w: 0.05, h: 0.2, d: 0.75 };
const STRIP = { w: 0.12, h: 0.02, inset: 0.35 }, SKY_PX = 128, CLOUDS = 7;
const ARM_RGB: [number, number, number] = [0.32, 0.34, 0.42];
const STRIP_RGB: [number, number, number] = [1, 0.86, 0.62], BROKEN_RGB: [number, number, number] = [0.08, 0.1, 0.16];

function material(rgb: [number, number, number], emissive = false): StandardMaterial {
  const m = new StandardMaterial();
  m.diffuse = new Color(rgb[0], rgb[1], rgb[2]);
  if (emissive) { m.emissive = new Color(rgb[0], rgb[1], rgb[2]); m.emissiveIntensity = 0.9; }
  m.gloss = 0.25; m.useMetalness = true; m.metalness = 0;
  m.update();
  return m;
}

function boxEntity(name: string, mat: StandardMaterial, sx: number, sy: number, sz: number, shadows: boolean): Entity {
  const e = new Entity(name);
  e.addComponent('render', { type: 'box', material: mat, castShadows: shadows, receiveShadows: true });
  e.setLocalScale(sx, sy, sz);
  return e;
}

// Static batching (S8 quality pass, NFR-01): cabin geometry that never moves, fades or changes material is merged per
// material into a few meshes, in cells this big (m) so frustum culling still drops what is behind the camera.
const STATIC_CELL_M = 4;
// The haze at the end of the view distance: the cabin's warm beige, from this share of the distance on.
const HAZE_RGB = [0.84, 0.8, 0.74], HAZE_START = 0.5;
const staticGroups = new WeakMap<Application, number>();
/** The static batch group of this app (created once); entities in it must never move, fade or swap material. */
export function staticBatchGroup(app: Application): number {
  let id = staticGroups.get(app);
  if (id === undefined) { id = app.batcher.addGroup('cabin-static', false, STATIC_CELL_M).id; staticGroups.set(app, id); }
  return id;
}
/** Puts an entity's render into the static batch. */
export function batchStatic(app: Application, e: Entity): Entity {
  if (e.render) e.render.batchGroupId = staticBatchGroup(app);
  return e;
}

/** Sets a material's opacity (1 = opaque). Writes only on change. */
export function setOpacity(m: StandardMaterial, a: number): void {
  if (m.opacity === a) return;
  m.opacity = a; m.blendType = a < 1 ? BLEND_NORMAL : BLEND_NONE; m.depthWrite = a >= 1;
  m.update();
}

export interface SceneHandles {
  root: Entity; camera: Entity; light: Entity; fpArms: Entity;
  /** 1st-person arm groups, left then right, at rest at the origin of fpArms (punch and hold move them). */
  fpSides: Entity[];
  /** Per-part material for the parts that fade (null for the others), indexed by part id. */
  fadeMaterials: (StandardMaterial | null)[];
  /** The sky in the windows: clouds go by (offset in texture widths) and tilt with the roll (degrees). */
  setSky(offset: number, rollDeg: number): void;
  /** The time of day and weather (S7): light level (1 = day) and the sky's tint. */
  setMood(ambient: number, sky: string): void;
  /** Quality (S8): the camera draws this far; the cabin fades into its haze over the last part. */
  setViewDistance(m: number): void;
  /** A window (cabin part id) breaks: dark, with the sky gone. */
  breakWindow(part: number): void;
}

/** A small sky texture: blue gradient with white puffy clouds, tiling sideways. */
function skyTexture(app: Application): Texture {
  const c = document.createElement('canvas'); c.width = SKY_PX; c.height = SKY_PX;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, SKY_PX); grad.addColorStop(0, '#5fb4ff'); grad.addColorStop(1, '#d4f0ff');
  g.fillStyle = grad; g.fillRect(0, 0, SKY_PX, SKY_PX);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < CLOUDS; i++) {
    // Fixed layout (no randomness in the look): spread across the width, lower half heavier.
    const x = (i * 0.37 % 1) * SKY_PX, y = SKY_PX * (0.35 + (i * 0.53 % 1) * 0.5), r = SKY_PX * (0.06 + (i % 3) * 0.025);
    for (const dx of [-1, 0, 1]) for (const [ox, oy, k] of [[0, 0, 1], [r * 0.9, r * 0.2, 0.75], [-r * 0.9, r * 0.25, 0.7]]) {
      g.beginPath(); g.arc(x + ox + dx * SKY_PX, y + oy, r * k, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new Texture(app.graphicsDevice, { width: SKY_PX, height: SKY_PX, format: PIXELFORMAT_RGBA8, addressU: ADDRESS_REPEAT, addressV: ADDRESS_REPEAT, mipmaps: false });
  t.setSource(c);
  return t;
}

// The sun's light at day (S7 scales it by the time of day).
const SUN_INTENSITY = 1.1;
const hexRgb = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

/** The cabin, lights and camera. The player's character is built by src/game/character-view.ts; the 1st-person arms
 *  wear the player's shirt and skin colours. */
export function buildScene(app: Application, cabin: Cabin, player: Look): SceneHandles {
  const root = new Entity('scene'); app.root.addChild(root);
  app.scene.ambientLight = new Color(0.66, 0.63, 0.6);
  const shared = new Map<PartKind, StandardMaterial>();
  const fadeMaterials: (StandardMaterial | null)[] = [];
  const sky = material(PALETTE.window, true);
  sky.emissiveMap = skyTexture(app); sky.diffuseMap = sky.emissiveMap; sky.emissiveIntensity = 1; sky.update();
  const broken = material(BROKEN_RGB), arm = material(ARM_RGB), strip = material(STRIP_RGB, true);
  // The seat next to the aisle (or a lone seat): its inner edge is the closest to x = 0 among seats of its block.
  const aisleSeat = (b: { x0: number; x1: number }) => Math.min(Math.abs(b.x0), Math.abs(b.x1)) < cabin.halfWidth / 3;
  const windowEntities = new Map<number, Entity>();
  const add = (name: string, m: StandardMaterial, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, shadows: boolean) => {
    const e = boxEntity(name, m, x1 - x0, y1 - y0, z1 - z0, shadows);
    e.setLocalPosition((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); root.addChild(e);
    return e;
  };
  for (const p of cabin.parts) {
    const b = p.box;
    let m: StandardMaterial;
    if (p.kind === 'window') m = sky;
    else if (p.fades) m = material(PALETTE[p.kind]);
    else { m = shared.get(p.kind) ?? material(PALETTE[p.kind], p.kind === 'mirror'); shared.set(p.kind, m); }
    fadeMaterials[p.id] = p.fades ? m : null;
    const seatish = p.kind === 'seat' || p.kind === 'seatBack';
    const e = add(`${p.kind}-${p.id}`, m, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1, seatish);
    if (p.kind === 'window') windowEntities.set(p.id, e);
    else if (!p.fades) batchStatic(app, e);
    // Seat details share the part's material, so they fade with it.
    // Kept to one headrest per seat and one armrest per seat block (on the aisle side): entity count is the phone's
    // cost here (NFR-01).
    if (p.kind === 'seatBack') add('headrest', m, b.x0 + HEADREST.inset, b.y1, b.z0 - HEADREST.d, b.x1 - HEADREST.inset, b.y1 + HEADREST.h, b.z1, true);
    if (p.kind === 'seat' && aisleSeat(b)) {
      const x = b.x0 < 0 ? b.x1 - ARM.w : b.x0;
      batchStatic(app, add('armrest', arm, x, b.y1, b.z0 + (b.z1 - b.z0) * (1 - ARM.d), x + ARM.w, b.y1 + ARM.h, b.z1, false));
    }
  }
  // Warm light strips along the ceiling on both sides, nose to tail.
  for (const side of [-1, 1]) {
    const x = side * (cabin.halfWidth - STRIP.inset - 0.6);
    batchStatic(app, add('light-strip', strip, x - STRIP.w / 2, cabin.height - STRIP.h, cabin.zMin + 0.3, x + STRIP.w / 2, cabin.height, cabin.zMax - 0.3, false));
  }
  const skyOffset = new Vec2();
  // The haze takes the cabin's light level (night is darker), and the same colour fills behind the view distance.
  let light01 = 1;
  const haze = () => {
    app.scene.fog.color = new Color(HAZE_RGB[0] * light01, HAZE_RGB[1] * light01, HAZE_RGB[2] * light01);
    camera.camera!.clearColor = app.scene.fog.color;   // past the view distance: the same haze, no cut
  };
  const light = new Entity('sun');
  light.addComponent('light', { type: 'directional', color: new Color(1, 0.97, 0.9), intensity: SUN_INTENSITY, castShadows: false, shadowDistance: 14, shadowResolution: 1024, normalOffsetBias: 0.05 });
  light.setEulerAngles(55, 25, 0); root.addChild(light);
  const fill = new Entity('cabin-light');
  fill.addComponent('light', { type: 'omni', color: new Color(1, 0.9, 0.74), intensity: 0.65, range: cabin.zMax - cabin.zMin });
  fill.setLocalPosition(0, cabin.height - 0.3, (cabin.zMin + cabin.zMax) / 2); root.addChild(fill);

  const camera = new Entity('camera');
  camera.addComponent('camera', { clearColor: new Color(0.62, 0.82, 0.98), fov: 70, nearClip: 0.03, farClip: 80 });
  root.addChild(camera);
  const shirt = material(hexRgb(player.shirt)), skin = material(hexRgb(player.skin));
  // 1st-person arms: two sleeves low in the view, so the player sees their own body.
  const fpArms = new Entity('fp-arms'), fpSides: Entity[] = [];
  for (const side of [-1, 1]) {
    const g = new Entity(side < 0 ? 'fp-left' : 'fp-right');
    const sleeve = boxEntity('fp-sleeve', shirt, 0.07, 0.07, 0.26, false); sleeve.setLocalPosition(side * 0.24, -0.3, -0.34); sleeve.setLocalEulerAngles(14, -side * 10, 0); g.addChild(sleeve);
    const hand = boxEntity('fp-hand', skin, 0.07, 0.07, 0.07, false); hand.setLocalPosition(side * 0.22, -0.27, -0.49); g.addChild(hand);
    fpArms.addChild(g); fpSides.push(g);
  }
  camera.addChild(fpArms);
  return {
    root, camera, light, fpArms, fpSides, fadeMaterials,
    setViewDistance(m) {
      camera.camera!.farClip = m;
      app.scene.fog.type = FOG_LINEAR; app.scene.fog.start = m * HAZE_START; app.scene.fog.end = m;
      haze();
    },
    setMood(ambient, tint) {
      const [r, g, b] = hexRgb(tint);
      light01 = ambient; haze();
      app.scene.ambientLight = new Color(0.66 * ambient, 0.63 * ambient, 0.6 * ambient);
      light.light!.intensity = SUN_INTENSITY * ambient;
      sky.emissive = new Color(r, g, b); sky.diffuse = new Color(r, g, b); sky.update();
    },
    setSky(offset, rollDeg) {
      skyOffset.set(offset % 1, 0);
      sky.emissiveMapOffset = skyOffset; sky.diffuseMapOffset = skyOffset;
      sky.emissiveMapRotation = rollDeg; sky.diffuseMapRotation = rollDeg;
      sky.update();
    },
    breakWindow(part) { const e = windowEntities.get(part); if (e?.render) e.render.material = broken; },
  };
}
