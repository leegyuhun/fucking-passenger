// The 2.5-head cartoon character on screen (PRD 11), shared by the player and the passengers: a rounded shirt torso
// with shorts, a big head with eyes, pupils, brows, nose, mouth and hair, capsule arms with hands, legs with shoes.
// Faces per state (calm, sleeping, surprised, panic) and the knock-out look: X eyes and three yellow stars circling
// the head. Part transforms come from src/sim/character.ts (pose) or the ragdoll; no allocation per frame.
import { BLEND_NONE, BLEND_NORMAL, Color, CULLFACE_NONE, Entity, Mesh, MeshInstance, StandardMaterial, type Application, type GraphicsDevice } from 'playcanvas';
import { ARM_L, ARM_R, HEAD, LEG_L, LEG_R, PART_COUNT, TORSO, type CharacterConfig, type Look } from '../sim/character';
import type { Face } from '../sim/npc';

// Face and model proportions (fractions of the head radius / limb size): presentation only.
const EYE_X = 0.36, EYE_Y = 0.12, EYE_Z = -0.9, PUPIL = 0.17, BROW_Y = 0.46, MOUTH_Y = -0.42;
const STAR_COUNT = 3, STAR_SIZE = 0.13, STAR_ORBIT = 0.32, STAR_LIFT = 0.18, STAR_SPIN_HZ = 0.7;
/** Pilot's cap colours (S5). */
const CAP = { navy: '#1d2a44', gold: '#ffd23f' };
const INK = '#26202a', WHITE = '#ffffff', STAR = '#ffd60a', SHOE = '#3a2c2a';

const shared = new Map<string, StandardMaterial>();
function makeMaterial(hex: string, glow = 0): StandardMaterial {
  const n = parseInt(hex.slice(1), 16), c = new Color((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
  const m = new StandardMaterial();
  m.diffuse = c; m.gloss = 0.3; m.useMetalness = true; m.metalness = 0;
  if (glow > 0) { m.emissive = c; m.emissiveIntensity = glow; }
  m.update();
  return m;
}
/** Shared material per colour (passengers), or a private one (the player fades its own). */
function material(hex: string, own: StandardMaterial[] | null, glow = 0): StandardMaterial {
  if (own) { const m = makeMaterial(hex, glow); own.push(m); return m; }
  const key = `${hex}/${glow}`;
  let m = shared.get(key);
  if (!m) { m = makeMaterial(hex, glow); shared.set(key, m); }
  return m;
}

let starMesh: Mesh | null = null;
/** A flat five-pointed star, 1 across, facing +z (drawn from both sides). */
function star(device: GraphicsDevice): Mesh {
  if (starMesh) return starMesh;
  const pos: number[] = [0, 0, 0], nrm: number[] = [0, 0, 1], idx: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 === 0 ? 0.5 : 0.22;
    pos.push(Math.cos(a) * r, Math.sin(a) * r, 0); nrm.push(0, 0, 1);
  }
  for (let i = 0; i < 10; i++) idx.push(0, 1 + i, 1 + (i + 1) % 10);
  const m = new Mesh(device);
  m.setPositions(pos); m.setNormals(nrm); m.setIndices(idx); m.update();
  starMesh = m;
  return m;
}

function prim(type: string, mat: StandardMaterial, sx: number, sy: number, sz: number, x: number, y: number, z: number, shadows: boolean, name = type): Entity {
  const e = new Entity(name);
  e.addComponent('render', { type, material: mat, castShadows: shadows, receiveShadows: true });
  e.setLocalScale(sx, sy, sz); e.setLocalPosition(x, y, z);
  return e;
}

export interface CharacterView {
  root: Entity;
  /** Part entities in sim order (torso, head, arm L, arm R, leg L, leg R). */
  parts: Entity[];
  /** Places the parts from transforms at slot `base` (in parts) of pos / rot. */
  setParts(pos: Float32Array, rot: Float32Array, base: number): void;
  setFace(face: Face): void;
  /** Stars circle the head while knocked out. */
  updateStars(on: boolean, time: number): void;
  /** Materials owned by this character (the player's, for fading); empty for passengers. */
  materials: StandardMaterial[];
  setShadows(on: boolean): void;
}

export function buildCharacter(app: Application, parent: Entity, c: CharacterConfig, look: Look, name: string, ownMaterials: boolean): CharacterView {
  const own: StandardMaterial[] | null = ownMaterials ? [] : null;
  const skin = material(look.skin, own), hair = material(look.hair, own), shirt = material(look.shirt, own), pants = material(look.pants, own);
  const ink = material(INK, own), white = material(WHITE, own), shoe = material(SHOE, own), starMat = material(STAR, null, 0.9);
  starMat.cull = CULLFACE_NONE; starMat.update();
  const root = new Entity(name); parent.addChild(root);
  const parts: Entity[] = [];
  for (let p = 0; p < PART_COUNT; p++) { const e = new Entity(`${name}-part${p}`); root.addChild(e); parts.push(e); }
  const t = c.torso, r = c.headRadius;
  // Torso: rounded shirt with shorts at the bottom.
  parts[TORSO].addChild(prim('capsule', shirt, t.width, t.height / 2, t.depth, 0, 0, 0, true, 'shirt'));
  parts[TORSO].addChild(prim('cylinder', pants, t.width * 0.96, t.height * 0.3, t.depth * 0.96, 0, -t.height * 0.33, 0, true, 'shorts'));
  // Head and hair.
  const head = parts[HEAD];
  head.addChild(prim('sphere', skin, 2 * r, 2 * r, 2 * r, 0, 0, 0, true, 'skull'));
  if (look.hairStyle !== 'bald') head.addChild(prim('sphere', hair, 2.08 * r, 1.5 * r, 2.08 * r, 0, 0.3 * r, 0.1 * r, true, 'hair'));
  else for (const s of [-1, 1]) head.addChild(prim('sphere', hair, 0.4 * r, 0.6 * r, 0.7 * r, s * 0.9 * r, 0.1 * r, 0.35 * r, false, 'tuft'));
  if (look.hairStyle === 'long') head.addChild(prim('capsule', hair, 1.9 * r, 0.75 * r, 0.7 * r, 0, -0.25 * r, 0.6 * r, true, 'hair-back'));
  if (look.hairStyle === 'bun') head.addChild(prim('sphere', hair, 0.75 * r, 0.75 * r, 0.75 * r, 0, 1.0 * r, 0.4 * r, true, 'bun'));
  if (look.hairStyle === 'cap') {
    // Pilot's cap: navy crown, gold band, black peak over the eyes.
    const navy = material(CAP.navy, own), gold = material(CAP.gold, own);
    head.addChild(prim('cylinder', navy, 2.25 * r, 0.7 * r, 2.25 * r, 0, 0.85 * r, 0.05 * r, true, 'cap'));
    head.addChild(prim('cylinder', gold, 2.18 * r, 0.16 * r, 2.18 * r, 0, 0.58 * r, 0.05 * r, false, 'cap-band'));
    head.addChild(prim('box', ink, 1.3 * r, 0.08 * r, 0.7 * r, 0, 0.52 * r, -1.05 * r, false, 'cap-peak'));
    head.addChild(prim('sphere', gold, 0.3 * r, 0.3 * r, 0.12 * r, 0, 0.9 * r, -1.08 * r, false, 'cap-badge'));
  }
  // Face (toward -z).
  const eyes: Entity[] = [], lids: Entity[] = [], xs: Entity[] = [], brows: Entity[] = [];
  for (const s of [-1, 1]) {
    const eye = prim('sphere', white, 0.36 * r, 0.42 * r, 0.16 * r, s * EYE_X * r, EYE_Y * r, EYE_Z * r, false, 'eye');
    eye.addChild(prim('sphere', ink, PUPIL / 0.36, PUPIL / 0.42, 0.6, 0, -0.08, -0.5, false, 'pupil'));
    head.addChild(eye); eyes.push(eye);
    const lid = prim('box', ink, 0.34 * r, 0.06 * r, 0.06 * r, s * EYE_X * r, EYE_Y * r, -0.97 * r, false, 'lid'); lid.enabled = false; head.addChild(lid); lids.push(lid);
    for (const a of [45, -45]) {
      const x = prim('box', ink, 0.36 * r, 0.07 * r, 0.06 * r, s * EYE_X * r, EYE_Y * r, -0.97 * r, false, 'x-eye');
      x.setLocalEulerAngles(0, 0, a); x.enabled = false; head.addChild(x); xs.push(x);
    }
    const brow = prim('box', hair, 0.34 * r, 0.07 * r, 0.06 * r, s * EYE_X * r, BROW_Y * r, -0.88 * r, false, 'brow'); head.addChild(brow); brows.push(brow);
  }
  head.addChild(prim('sphere', skin, 0.24 * r, 0.22 * r, 0.26 * r, 0, -0.08 * r, -1.0 * r, false, 'nose'));
  const mouth = prim('box', ink, 0.42 * r, 0.08 * r, 0.06 * r, 0, MOUTH_Y * r, -0.9 * r, false, 'mouth'); head.addChild(mouth);
  // Arms with hands, legs with shoes.
  for (const p of [ARM_L, ARM_R]) {
    parts[p].addChild(prim('capsule', shirt, 2 * c.arm.radius, c.arm.length / 2, 2 * c.arm.radius, 0, 0, 0, true, 'arm'));
    const h = 2.5 * c.arm.radius;
    parts[p].addChild(prim('sphere', skin, h, h, h, 0, -c.arm.length / 2, 0, true, 'hand'));
  }
  for (const p of [LEG_L, LEG_R]) {
    parts[p].addChild(prim('capsule', pants, 2 * c.leg.radius, c.leg.length / 2, 2 * c.leg.radius, 0, 0, 0, true, 'leg'));
    const lr = c.leg.radius;
    parts[p].addChild(prim('sphere', shoe, 2.1 * lr, 1.3 * lr, 3 * lr, 0, -c.leg.length / 2, -0.7 * lr, true, 'shoe'));
  }
  // Knock-out stars.
  const stars = new Entity(`${name}-stars`); stars.enabled = false; root.addChild(stars);
  const mesh = star(app.graphicsDevice), starEntities: Entity[] = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    const s = new Entity('star');
    s.addComponent('render', { meshInstances: [new MeshInstance(mesh, starMat)], castShadows: false });
    s.setLocalScale(STAR_SIZE, STAR_SIZE, STAR_SIZE); stars.addChild(s); starEntities.push(s);
  }

  let face: Face | null = null;
  const view: CharacterView = {
    root, parts, materials: own ?? [],
    setParts(pos, rot, base) {
      for (let p = 0; p < PART_COUNT; p++) {
        const k = (base + p) * 3, j = (base + p) * 4;
        parts[p].setLocalPosition(pos[k], pos[k + 1], pos[k + 2]);
        parts[p].setLocalRotation(rot[j], rot[j + 1], rot[j + 2], rot[j + 3]);
      }
    },
    setFace(f) {
      if (f === face) return;
      face = f;
      const open = f === 'calm' || f === 'surprised' || f === 'panic', big = f === 'surprised' || f === 'panic' ? 1.3 : 1;
      for (const e of eyes) { e.enabled = open; e.setLocalScale(0.36 * r * big, 0.42 * r * big, 0.16 * r); }
      for (const l of lids) l.enabled = f === 'sleep';
      for (const x of xs) x.enabled = f === 'out';
      for (const b of brows) b.setLocalPosition(b.getLocalPosition().x, (f === 'surprised' || f === 'panic' ? BROW_Y + 0.12 : BROW_Y) * r, -0.88 * r);
      if (f === 'surprised') mouth.setLocalScale(0.2 * r, 0.24 * r, 0.06 * r);
      else if (f === 'panic') mouth.setLocalScale(0.46 * r, 0.3 * r, 0.06 * r);
      else if (f === 'out') mouth.setLocalScale(0.3 * r, 0.1 * r, 0.06 * r);
      else mouth.setLocalScale(0.42 * r, 0.08 * r, 0.06 * r);
    },
    updateStars(on, time) {
      if (stars.enabled !== on) stars.enabled = on;
      if (!on) return;
      const hp = parts[HEAD].getLocalPosition();
      stars.setLocalPosition(hp.x, hp.y + r + STAR_LIFT, hp.z);
      const a0 = time * STAR_SPIN_HZ * Math.PI * 2;
      for (let i = 0; i < STAR_COUNT; i++) {
        const a = a0 + i * Math.PI * 2 / STAR_COUNT;
        starEntities[i].setLocalPosition(Math.cos(a) * STAR_ORBIT, 0, Math.sin(a) * STAR_ORBIT);
        starEntities[i].setLocalEulerAngles(0, -a * 180 / Math.PI + 90, 0);
      }
    },
    setShadows(on) {
      for (const p of parts) for (const ch of p.children) { const rr = (ch as Entity).render; if (rr) rr.castShadows = on; }
    },
  };
  view.setFace('calm');
  return view;
}

/** Sets a whole character's opacity (the player in 3rd person when the camera is very close). */
export function fadeCharacter(v: CharacterView, a: number): void {
  for (const m of v.materials) {
    if (m.opacity === a) continue;
    m.opacity = a; m.blendType = a < 1 ? BLEND_NORMAL : BLEND_NONE; m.depthWrite = a >= 1;
    m.update();
  }
}
