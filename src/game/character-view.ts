// The character on screen (PRD 11, S9 models), shared by the player and the passengers: a rigged low-poly model
// (src/game/character-models.ts) whose six bones sit on the six part transforms from src/sim (pose, clips or ragdoll),
// so what is drawn is what the physics and the replay use. Faces per state are marks over the model's face: big round
// eyes when surprised or panicking, X eyes and three yellow stars circling the head when knocked out (AGENTS.md tone).
// A pilot's cap for the pilots. No allocation per frame.
import { BLEND_NONE, BLEND_NORMAL, CULLFACE_NONE, Entity, Mesh, MeshInstance, StandardMaterial, type Application, type GraphicsDevice } from 'playcanvas';
import { ARM_L, ARM_R, HEAD, LEG_L, LEG_R, PART_COUNT, TORSO, type CharacterConfig, type Look } from '../sim/character';
import type { Face } from '../sim/npc';
import { BONE_FROM_PART, boneAnchor } from '../sim/rig';
import type { CharacterLibrary, HeadShape } from './character-models';
import { hex, MeshBuilder, vertexColorMaterial } from './mesh-kit';

// Face marks (fractions of the fitted head): eye height above the neck, eye spacing, mark sizes; how far in front of
// the face they float (m).
const EYE_Y = 0.3, EYE_X = 0.19, EYE_SIZE = 0.16, X_BAR = { long: 0.2, thick: 0.045 }, MARK_LIFT = 0.012;
const STAR_COUNT = 3, STAR_SIZE = 0.13, STAR_ORBIT = 0.32, STAR_LIFT = 0.18, STAR_SPIN_HZ = 0.7;
/** Pilot's cap colours and size (fractions of the head). */
const CAP = { navy: '#1d2a44', gold: '#ffd23f', ink: '#22223b', width: 1.04, crown: 0.24, peak: 0.32 };
const INK = '#26202a', WHITE = '#ffffff', STAR = '#ffd60a';
const HIDDEN_IN_FIRST_PERSON = [HEAD, ARM_L, ARM_R];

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
let shared: { star: StandardMaterial; marks: StandardMaterial } | null = null;
function sharedMaterials(): { star: StandardMaterial; marks: StandardMaterial } {
  if (shared) return shared;
  const s = new StandardMaterial(), [r, g, b] = hex(STAR);
  s.diffuse.set(r, g, b); s.emissive.set(r, g, b); s.emissiveIntensity = 0.9; s.cull = CULLFACE_NONE; s.update();
  shared = { star: s, marks: vertexColorMaterial({ gloss: 0.5 }) };
  return shared;
}

/** Face marks and the cap, built once per head shape (head bone frame: the neck at the origin, the face toward +z). */
function faceMeshes(device: GraphicsDevice, h: HeadShape): { wide: Mesh; x: Mesh; cap: Mesh } {
  const eyeY = h.bottom + h.height * EYE_Y, z = h.front + MARK_LIFT, ex = h.width * EYE_X, s = h.width * EYE_SIZE;
  const wide = new MeshBuilder(), xs = new MeshBuilder(), cap = new MeshBuilder();
  for (const side of [-1, 1]) {
    wide.at(side * ex, eyeY, z).roundedBox(s, s * 1.15, 0.02, hex(WHITE), { radius: s * 0.45, shade: 0 });
    wide.at(side * ex, eyeY - s * 0.1, z + 0.012).roundedBox(s * 0.42, s * 0.5, 0.015, hex(INK), { radius: s * 0.2, shade: 0 });
    for (const a of [45, -45]) xs.place(side * ex, eyeY, z, 0, 0, a).roundedBox(h.width * X_BAR.long, h.width * X_BAR.thick, 0.02, hex(INK), { radius: 0.006, shade: 0 });
  }
  // Pilot's cap: navy crown on top of the head, a gold band and a dark peak over the face.
  const top = h.bottom + h.height, w = h.width * CAP.width, crown = h.height * CAP.crown;
  cap.at(0, top - crown * 0.25, 0).roundedBox(w, crown, w, hex(CAP.navy), { radius: crown * 0.35 });
  cap.at(0, top - crown * 0.7, 0).roundedBox(w * 1.01, crown * 0.22, w * 1.01, hex(CAP.gold), { radius: 0.01, shade: 0 });
  cap.at(0, top - crown * 0.8, h.front + h.width * CAP.peak / 2 - 0.02).roundedBox(w * 0.8, 0.025, h.width * CAP.peak, hex(CAP.ink), { radius: 0.01, shade: 0 });
  return { wide: wide.build(device), x: xs.build(device), cap: cap.build(device) };
}
const faceCache = new WeakMap<HeadShape, ReturnType<typeof faceMeshes>>();

export interface CharacterView {
  root: Entity;
  /** Places the model from part transforms at slot `base` (in parts) of pos / rot. */
  setParts(pos: Float32Array, rot: Float32Array, base: number): void;
  setFace(face: Face): void;
  /** Stars circle the head while knocked out. */
  updateStars(on: boolean, time: number): void;
  /** The character's own material (fading). */
  materials: StandardMaterial[];
  setShadows(on: boolean): void;
  /** 1st person: the head and arms are hidden (the camera is in the head; the camera draws its own arms). */
  setFirstPerson(on: boolean): void;
}

const anchor = { x: 0, y: 0, z: 0 };
/** Puts a bone on part `part`: at the part's joint, turned by the part's rotation times the bone's rest frame. */
export function placeBone(bone: Entity, c: CharacterConfig, part: number, pos: Float32Array, rot: Float32Array, base: number): void {
  const k = (base + part) * 3, j = (base + part) * 4;
  const qx = rot[j], qy = rot[j + 1], qz = rot[j + 2], qw = rot[j + 3];
  // Anchors lie on the part's y axis: rotate (0, ay, 0) by q.
  const ay = boneAnchor(c, part, anchor).y;
  bone.setLocalPosition(pos[k] + 2 * (qx * qy - qw * qz) * ay, pos[k + 1] + (1 - 2 * (qx * qx + qz * qz)) * ay, pos[k + 2] + 2 * (qy * qz + qw * qx) * ay);
  const f = BONE_FROM_PART[part];
  bone.setLocalRotation(
    qw * f.x + qx * f.w + qy * f.z - qz * f.y,
    qw * f.y - qx * f.z + qy * f.w + qz * f.x,
    qw * f.z + qx * f.y - qy * f.x + qz * f.w,
    qw * f.w - qx * f.x - qy * f.y - qz * f.z,
  );
}

export function buildCharacter(app: Application, parent: Entity, lib: CharacterLibrary, c: CharacterConfig, look: Look, name: string): CharacterView {
  const { entity: root, bones, material, head } = lib.instantiate(look, name);
  parent.addChild(root);
  // Body type: torso and legs wider (their bones' scale; arms and head keep the standard size).
  for (const p of [TORSO, LEG_L, LEG_R]) bones[p].setLocalScale(look.width, 1, look.width);
  const mats = sharedMaterials(), faces = faceCache.get(head) ?? faceMeshes(app.graphicsDevice, head);
  faceCache.set(head, faces);
  const mark = (mesh: Mesh, on: boolean, shadows = false) => {
    const e = new Entity('face-mark');
    e.addComponent('render', { meshInstances: [new MeshInstance(mesh, mats.marks)], castShadows: shadows });
    e.enabled = on; bones[HEAD].addChild(e);
    return e;
  };
  const wide = mark(faces.wide, false), xEyes = mark(faces.x, false);
  if (look.hat === 'pilot') mark(faces.cap, true, true);
  // Knock-out stars.
  const stars = new Entity(`${name}-stars`); stars.enabled = false; root.addChild(stars);
  const mesh = star(app.graphicsDevice), starEntities: Entity[] = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    const s = new Entity('star');
    s.addComponent('render', { meshInstances: [new MeshInstance(mesh, mats.star)], castShadows: false });
    s.setLocalScale(STAR_SIZE, STAR_SIZE, STAR_SIZE); stars.addChild(s); starEntities.push(s);
  }
  const bodyRenders = root.findComponents('render').filter((r) => r.entity.name !== 'face-mark' && r.entity.name !== 'star') as unknown as { castShadows: boolean }[];
  let face: Face | null = null, firstPerson = false;
  const view: CharacterView = {
    root, materials: [material],
    setParts(pos, rot, base) {
      for (let p = 0; p < PART_COUNT; p++) placeBone(bones[p], c, p, pos, rot, base);
    },
    setFace(f) {
      if (f === face) return;
      face = f;
      wide.enabled = f === 'surprised' || f === 'panic';
      xEyes.enabled = f === 'out';
    },
    updateStars(on, time) {
      if (stars.enabled !== on) stars.enabled = on;
      if (!on) return;
      const hp = bones[HEAD].getLocalPosition();
      stars.setLocalPosition(hp.x, hp.y + c.headRadius * 2 + STAR_LIFT, hp.z);
      const a0 = time * STAR_SPIN_HZ * Math.PI * 2;
      for (let i = 0; i < STAR_COUNT; i++) {
        const a = a0 + i * Math.PI * 2 / STAR_COUNT;
        starEntities[i].setLocalPosition(Math.cos(a) * STAR_ORBIT, 0, Math.sin(a) * STAR_ORBIT);
        starEntities[i].setLocalEulerAngles(0, -a * 180 / Math.PI + 90, 0);
      }
    },
    setShadows(on) { for (const r of bodyRenders) r.castShadows = on; },
    setFirstPerson(on) {
      if (on === firstPerson) return;
      firstPerson = on;
      // A bone scaled to nothing folds its part of the skinned mesh away.
      for (const p of HIDDEN_IN_FIRST_PERSON) bones[p].setLocalScale(on ? 0 : 1, on ? 0 : 1, on ? 0 : 1);
    },
  };
  view.setFace('calm');
  return view;
}

/** Sets a whole character's opacity (the player in 3rd person when the camera is very close; passengers in the way). */
export function fadeCharacter(v: CharacterView, a: number): void {
  for (const m of v.materials) {
    if (m.opacity === a) continue;
    m.opacity = a; m.blendType = a < 1 ? BLEND_NORMAL : BLEND_NONE; m.depthWrite = a >= 1;
    m.update();
  }
}

// 1st-person arms (camera space before `scale`, m / degrees): shoulders low at the sides of the view, arms reaching
// forward and a little in, so both hands show at the bottom corners. Drawn at `scale` so the arms, this close to the
// eye, read as arms and not as slabs filling the screen.
const FP = { x: 0.32, y: -0.26, z: 0, pitchDeg: 78, inDeg: 12, scale: 0.62 };

export interface FpArms {
  root: Entity;
  /** held: both arms up carrying something (m up); reach: how far each arm is pushed forward (m; punch, throw). */
  pose(held: number, reachL: number, reachR: number): void;
}

/** The player's own arms for the 1st-person view: a second instance of the player's model under the camera with only
 *  the arms showing. */
export function buildFpArms(lib: CharacterLibrary, c: CharacterConfig, look: Look, camera: Entity): FpArms {
  const { entity, bones } = lib.instantiate(look, 'fp-arms');
  camera.addChild(entity); entity.setLocalScale(FP.scale, FP.scale, FP.scale);
  for (const p of [TORSO, HEAD, LEG_L, LEG_R]) bones[p].setLocalScale(0, 0, 0);
  for (const r of entity.findComponents('render') as unknown as { castShadows: boolean }[]) r.castShadows = false;
  const pos = new Float32Array(PART_COUNT * 3), rot = new Float32Array(PART_COUNT * 4);
  const rad = Math.PI / 180;
  const set = (part: number, side: number, up: number, reach: number) => {
    // Rotation: pitch forward about x, then turn in about y (yaw toward the middle).
    const p = FP.pitchDeg * rad / 2, y = side * FP.inDeg * rad / 2;
    const cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p);
    const j = part * 4; rot[j] = cy * sp; rot[j + 1] = sy * cp; rot[j + 2] = -sy * sp; rot[j + 3] = cy * cp;
    // Part centre: half an arm along the arm (its -y axis) from the shoulder.
    const half = c.arm.length / 2, qx = rot[j], qy = rot[j + 1], qz = rot[j + 2], qw = rot[j + 3];
    const k = part * 3;
    pos[k] = side * FP.x - 2 * (qx * qy - qw * qz) * half;
    pos[k + 1] = FP.y + up - (1 - 2 * (qx * qx + qz * qz)) * half;
    pos[k + 2] = FP.z - reach - 2 * (qy * qz + qw * qx) * half;
    placeBone(bones[part], c, part, pos, rot, 0);
  };
  const arms: FpArms = {
    root: entity,
    pose(held, reachL, reachR) { set(ARM_L, -1, held, reachL); set(ARM_R, 1, held, reachR); },
  };
  arms.pose(0, 0, 0);
  return arms;
}
