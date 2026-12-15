// The plane's inside on screen (S5 look, S9 look pass, PRD 11): the cabin models (src/game/cabin-models.ts), a sky
// with clouds going by in every window, the lights and the camera. Rendering: ACES tone mapping and sRGB output, image
// based ambient light from a small procedural cabin environment (bright ceiling, warm walls, darker carpet), a soft
// shadowed key light from above, and on the high quality level a post-processing frame with SSAO and 4× MSAA.
// Presentation only: positions come from sim.
import {
  ADDRESS_REPEAT, BLEND_NONE, BLEND_NORMAL, CameraFrame, Color, EnvLighting, Entity, FOG_LINEAR, GAMMA_SRGB, LAYERID_SKYBOX, PIXELFORMAT_RGBA8,
  SHADOW_PCF3_32F, SHADOW_PCF5_32F, SSAOTYPE_LIGHTING, SSAOTYPE_NONE, StandardMaterial, Texture, TONEMAP_ACES, Vec2, type Application,
} from 'playcanvas';
import type { Cabin, CabinConfig } from '../sim/cabin';
import { buildCabinModels } from './cabin-models';

// The sky texture (px) and its clouds; the broken window's dark.
const SKY_PX = 128, CLOUDS = 7, BROKEN_RGB = [0.08, 0.1, 0.16];
// Lights: the key light from the ceiling (slightly toward the tail so seats cast onto the aisle), a warm fill, and how
// bright the image-based ambient is at day. Exposure lifts the image after ACES.
// elevationDeg: how high the sun stands above the horizon (a directional light shines along its -y axis, so the entity
// is tilted by 90° - elevation).
const RIGHT_ANGLE_DEG = 90;
const KEY = { intensity: 1.25, elevationDeg: 62, yawDeg: 18, shadowDistance: 16, normalOffsetBias: 0.06, bias: 0.15 };
// Without image-based light (checks only): a flat warm ambient of about the same brightness.
const FLAT_AMBIENT = [0.7, 0.66, 0.62];
const FILL = { intensity: 0.55, range: 26 }, AMBIENT = 1.05, EXPOSURE = 1.25;
// The procedural environment cube (px per face) and the prefiltered atlas made from it.
const ENV_PX = 32, ENV_ATLAS_PX = 256, ENV_SAMPLES = 128;
// SSAO on the high level (CameraFrame units).
const SSAO = { radius: 0.5, intensity: 0.55, samples: 10, power: 1.4, scale: 0.75 }, MSAA_SAMPLES = 4;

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

/** What the quality level asks of the renderer. */
export interface RenderQuality { shadows: boolean; shadowSize: number; postFx: boolean }

export interface SceneHandles {
  root: Entity; camera: Entity; light: Entity;
  /** Per-part material for the parts that fade (null for the others), indexed by part id. */
  fadeMaterials: (StandardMaterial | null)[];
  /** The sky in the windows: clouds go by (offset in texture widths) and tilt with the roll (degrees). */
  setSky(offset: number, rollDeg: number): void;
  /** The time of day and weather (S7): light level (1 = day) and the sky's tint. */
  setMood(ambient: number, sky: string): void;
  /** Quality (S8): the camera draws this far; the cabin fades into its haze over the last part. */
  setViewDistance(m: number): void;
  /** Quality (S9): shadows (soft on the higher size), SSAO and MSAA post-processing. */
  setRender(q: RenderQuality): void;
  /** Image-based light on, or (checks only) a flat ambient colour instead. */
  setIbl(on: boolean): void;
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

/** The cabin as seen from the middle, as a cube map: a bright ceiling, warm cream walls (lighter at the top, a band of
 *  windows' sky blue), and a darker indigo carpet below. Prefiltered into the ambient light atlas. */
function cabinEnvironment(app: Application): Texture {
  const face = (kind: 'up' | 'down' | 'side') => {
    const c = document.createElement('canvas'); c.width = c.height = ENV_PX;
    const g = c.getContext('2d')!;
    if (kind === 'up') { g.fillStyle = '#fff6e6'; g.fillRect(0, 0, ENV_PX, ENV_PX); }
    else if (kind === 'down') { g.fillStyle = '#4a4f7a'; g.fillRect(0, 0, ENV_PX, ENV_PX); }
    else {
      const grad = g.createLinearGradient(0, 0, 0, ENV_PX);
      grad.addColorStop(0, '#fff1dc'); grad.addColorStop(0.45, '#efe2cb'); grad.addColorStop(0.5, '#bfe1ff'); grad.addColorStop(0.58, '#e8dcc6'); grad.addColorStop(1, '#6a6a86');
      g.fillStyle = grad; g.fillRect(0, 0, ENV_PX, ENV_PX);
    }
    return c;
  };
  const side = face('side');
  // Cube faces: +x, -x, +y, -y, +z, -z.
  const cube = new Texture(app.graphicsDevice, { cubemap: true, width: ENV_PX, height: ENV_PX, format: PIXELFORMAT_RGBA8, mipmaps: false });
  cube.setSource([side, side, face('up'), face('down'), side, side]);
  const lighting = EnvLighting.generateLightingSource(cube, { size: ENV_PX * 2 });
  const atlas = EnvLighting.generateAtlas(lighting, { size: ENV_ATLAS_PX, numReflectionSamples: ENV_SAMPLES, numAmbientSamples: ENV_SAMPLES * 4 });
  cube.destroy(); lighting.destroy();
  return atlas;
}

const hexRgb = (hex: string): [number, number, number] => { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

/** The cabin, lights and camera. Characters are built by src/game/character-view.ts. */
export function buildScene(app: Application, cabin: Cabin, cabinConfig: CabinConfig): SceneHandles {
  const root = new Entity('scene'); app.root.addChild(root);
  const envAtlas = cabinEnvironment(app);
  app.scene.envAtlas = envAtlas;
  app.scene.skyboxIntensity = AMBIENT; app.scene.exposure = EXPOSURE;
  const sky = new StandardMaterial();
  sky.emissiveMap = skyTexture(app); sky.diffuseMap = sky.emissiveMap; sky.emissive.set(1, 1, 1); sky.emissiveIntensity = 1; sky.useLighting = false; sky.update();
  const broken = new StandardMaterial(); broken.diffuse.set(BROKEN_RGB[0], BROKEN_RGB[1], BROKEN_RGB[2]); broken.update();
  const models = buildCabinModels(app, root, cabin, cabinConfig, sky, (e) => batchStatic(app, e));

  const skyOffset = new Vec2();
  const light = new Entity('key-light');
  light.addComponent('light', {
    type: 'directional', color: new Color(1, 0.97, 0.92), intensity: KEY.intensity, castShadows: false, shadowDistance: KEY.shadowDistance,
    shadowResolution: 1024, shadowType: SHADOW_PCF3_32F, normalOffsetBias: KEY.normalOffsetBias, shadowBias: KEY.bias,
  });
  light.setEulerAngles(RIGHT_ANGLE_DEG - KEY.elevationDeg, KEY.yawDeg, 0); root.addChild(light);
  const fill = new Entity('cabin-light');
  fill.addComponent('light', { type: 'omni', color: new Color(1, 0.9, 0.74), intensity: FILL.intensity, range: FILL.range });
  fill.setLocalPosition(0, cabin.height - 0.3, (cabin.zMin + cabin.zMax) / 2); root.addChild(fill);

  const camera = new Entity('camera');
  camera.addComponent('camera', { clearColor: new Color(0.62, 0.82, 0.98), fov: 70, nearClip: 0.05, farClip: 80 });
  const cc = camera.camera!;
  cc.toneMapping = TONEMAP_ACES; cc.gammaCorrection = GAMMA_SRGB;
  // The environment is only light: no sky box behind the cabin (the haze colour fills past the view distance).
  cc.layers = cc.layers.filter((id) => id !== LAYERID_SKYBOX);
  root.addChild(camera);
  let frame: CameraFrame | null = null;
  // The haze takes the cabin's light level (night is darker), and the same colour fills behind the view distance.
  let light01 = 1;
  const haze = () => {
    app.scene.fog.color = new Color(HAZE_RGB[0] * light01, HAZE_RGB[1] * light01, HAZE_RGB[2] * light01);
    cc.clearColor = app.scene.fog.color;   // past the view distance: the same haze, no cut
  };
  return {
    root, camera, light, fadeMaterials: models.fadeMaterials,
    setViewDistance(m) {
      cc.farClip = m;
      app.scene.fog.type = FOG_LINEAR; app.scene.fog.start = m * HAZE_START; app.scene.fog.end = m;
      haze();
    },
    setRender(q) {
      const l = light.light!;
      l.castShadows = q.shadows; l.shadowResolution = q.shadowSize;
      l.shadowType = q.postFx ? SHADOW_PCF5_32F : SHADOW_PCF3_32F;
      if (q.postFx && !frame) {
        frame = new CameraFrame(app, cc);
        frame.rendering.toneMapping = TONEMAP_ACES; frame.rendering.samples = MSAA_SAMPLES;
        frame.ssao.type = SSAOTYPE_LIGHTING; frame.ssao.radius = SSAO.radius; frame.ssao.intensity = SSAO.intensity;
        frame.ssao.samples = SSAO.samples; frame.ssao.power = SSAO.power; frame.ssao.scale = SSAO.scale; frame.ssao.blurEnabled = true;
        frame.update();
      } else if (!q.postFx && frame) {
        frame.ssao.type = SSAOTYPE_NONE; frame.destroy(); frame = null;
        cc.toneMapping = TONEMAP_ACES; cc.gammaCorrection = GAMMA_SRGB;
      }
    },
    setIbl(on) {
      app.scene.envAtlas = on ? envAtlas : null;
      app.scene.ambientLight = on ? new Color(0, 0, 0) : new Color(FLAT_AMBIENT[0], FLAT_AMBIENT[1], FLAT_AMBIENT[2]);
    },
    setMood(ambient, tint) {
      const [r, g, b] = hexRgb(tint);
      light01 = ambient; haze();
      app.scene.skyboxIntensity = AMBIENT * ambient;
      light.light!.intensity = KEY.intensity * ambient;
      sky.emissive = new Color(r, g, b); sky.update();
    },
    setSky(offset, rollDeg) {
      skyOffset.set(offset % 1, 0);
      sky.emissiveMapOffset = skyOffset; sky.diffuseMapOffset = skyOffset;
      sky.emissiveMapRotation = rollDeg; sky.diffuseMapRotation = rollDeg;
      sky.update();
    },
    breakWindow(part) { const e = models.windows.get(part); if (e?.render) e.render.meshInstances[0].material = broken; },
  };
}
