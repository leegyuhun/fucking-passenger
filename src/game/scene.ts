// S0 placeholder scene: the economy cabin from src/sim/cabin.ts as flat-coloured low-poly boxes, a 2.5-head-tall
// passenger (big head, short body) and the camera with 1st-person arms. Presentation only: positions come from sim.
import { Application, BLEND_NONE, BLEND_NORMAL, Color, Entity, StandardMaterial } from 'playcanvas';
import type { Cabin, PartKind } from '../sim/cabin';

const PALETTE: Record<PartKind, [number, number, number]> = {
  floor: [0.33, 0.35, 0.62], ceiling: [0.96, 0.95, 0.9], wall: [0.95, 0.91, 0.8], bulkhead: [0.86, 0.36, 0.33],
  seat: [0.16, 0.55, 0.72], seatBack: [0.13, 0.46, 0.64], bin: [0.86, 0.87, 0.9], window: [0.62, 0.85, 1],
};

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

/** Sets a material's opacity (1 = opaque). Writes only on change. */
export function setOpacity(m: StandardMaterial, a: number): void {
  if (m.opacity === a) return;
  m.opacity = a; m.blendType = a < 1 ? BLEND_NORMAL : BLEND_NONE; m.depthWrite = a >= 1;
  m.update();
}

/** arms: shoulder pivots, left then right. */
export interface Avatar { root: Entity; head: Entity; arms: Entity[]; shirt: StandardMaterial; skin: StandardMaterial; /** Every material of the model (faded together). */ materials: StandardMaterial[] }
export interface SceneHandles {
  camera: Entity; light: Entity; avatar: Avatar; fpArms: Entity;
  /** 1st-person arm groups, left then right, at rest at the origin of fpArms (punch and hold move them). */
  fpSides: Entity[];
  /** Per-part material for the parts that fade (null for the others), indexed by part id. */
  fadeMaterials: (StandardMaterial | null)[];
}

function buildAvatar(root: Entity): Avatar {
  const shirt = material([1, 0.62, 0.18]), pants = material([0.24, 0.28, 0.45]), skin = material([1, 0.82, 0.66]);
  const a = new Entity('player');
  const add = (e: Entity, x: number, y: number, z: number) => { e.setLocalPosition(x, y, z); a.addChild(e); return e; };
  add(boxEntity('leg-l', pants, 0.17, 0.48, 0.2, true), -0.11, 0.24, 0);
  add(boxEntity('leg-r', pants, 0.17, 0.48, 0.2, true), 0.11, 0.24, 0);
  add(boxEntity('torso', shirt, 0.5, 0.52, 0.32, true), 0, 0.74, 0);
  // Arms hang from shoulder pivots so hit, hold and throw can swing them forward (rotation about x).
  const arms = [-1, 1].map((side) => {
    const pivot = add(new Entity(side < 0 ? 'shoulder-l' : 'shoulder-r'), side * 0.33, 0.99, 0);
    const arm = boxEntity(side < 0 ? 'arm-l' : 'arm-r', shirt, 0.13, 0.46, 0.15, true); arm.setLocalPosition(0, -0.23, 0); pivot.addChild(arm);
    const hand = boxEntity('hand', skin, 0.11, 0.1, 0.12, true); hand.setLocalPosition(0, -0.5, 0); pivot.addChild(hand);
    return pivot;
  });
  const head = new Entity('head'); head.addComponent('render', { type: 'sphere', material: skin, castShadows: true });
  head.setLocalScale(0.62, 0.6, 0.6); add(head, 0, 1.3, 0);
  // Face direction marker (nose) so the heading reads in 3rd person.
  const nose = boxEntity('nose', skin, 0.09, 0.09, 0.12, false); nose.setLocalPosition(0, 0, -0.5); head.addChild(nose);
  root.addChild(a);
  return { root: a, head, arms, shirt, skin, materials: [shirt, pants, skin] };
}

export function buildScene(app: Application, cabin: Cabin): SceneHandles {
  const root = new Entity('scene'); app.root.addChild(root);
  app.scene.ambientLight = new Color(0.62, 0.62, 0.66);
  const shared = new Map<PartKind, StandardMaterial>();
  const fadeMaterials: (StandardMaterial | null)[] = [];
  for (const p of cabin.parts) {
    const b = p.box;
    let m: StandardMaterial;
    if (p.fades) m = material(PALETTE[p.kind]);
    else { m = shared.get(p.kind) ?? material(PALETTE[p.kind], p.kind === 'window'); shared.set(p.kind, m); }
    fadeMaterials[p.id] = p.fades ? m : null;
    const e = boxEntity(`${p.kind}-${p.id}`, m, b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, p.kind === 'seat' || p.kind === 'seatBack');
    e.setLocalPosition((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    root.addChild(e);
  }
  const light = new Entity('sun');
  light.addComponent('light', { type: 'directional', color: new Color(1, 0.97, 0.9), intensity: 1.1, castShadows: false, shadowDistance: 14, shadowResolution: 1024, normalOffsetBias: 0.05 });
  light.setEulerAngles(55, 25, 0); root.addChild(light);
  const fill = new Entity('cabin-light');
  fill.addComponent('light', { type: 'omni', color: new Color(1, 0.93, 0.8), intensity: 0.6, range: cabin.length });
  fill.setLocalPosition(0, cabin.height - 0.3, cabin.length / 2); root.addChild(fill);

  const camera = new Entity('camera');
  camera.addComponent('camera', { clearColor: new Color(0.62, 0.82, 0.98), fov: 70, nearClip: 0.03, farClip: 80 });
  root.addChild(camera);
  const avatar = buildAvatar(root);
  // 1st-person arms: two sleeves low in the view, so the player sees their own body.
  const fpArms = new Entity('fp-arms'), fpSides: Entity[] = [];
  for (const side of [-1, 1]) {
    const g = new Entity(side < 0 ? 'fp-left' : 'fp-right');
    const sleeve = boxEntity('fp-sleeve', avatar.shirt, 0.07, 0.07, 0.26, false); sleeve.setLocalPosition(side * 0.24, -0.3, -0.34); sleeve.setLocalEulerAngles(14, -side * 10, 0); g.addChild(sleeve);
    const hand = boxEntity('fp-hand', avatar.skin, 0.07, 0.07, 0.07, false); hand.setLocalPosition(side * 0.22, -0.27, -0.49); g.addChild(hand);
    fpArms.addChild(g); fpSides.push(g);
  }
  camera.addChild(fpArms);
  return { camera, light, avatar, fpArms, fpSides, fadeMaterials };
}
