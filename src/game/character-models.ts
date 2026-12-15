// Character models (S9, PRD 11): the Kenney "Mini Characters" models (CC0, docs/ASSETS.md) loaded once, reshaped to
// the game's body (src/sim/rig.ts fits each bone's mesh to its part: torso, head, arms, legs of src/sim/character.ts),
// their clips read into plain keyframes for src/sim/animator.ts, and a recoloured texture for looks with their own
// shirt colour (the colour-map columns only the torso uses). Instances share meshes and skins; each instance owns its
// material so it can fade on its own.
import {
  Color, SEMANTIC_BLENDINDICES, SEMANTIC_NORMAL, SEMANTIC_POSITION, SEMANTIC_TEXCOORD0, StandardMaterial, Texture,
  TYPE_FLOAT32, TYPE_UINT16, TYPE_UINT8, type AnimTrack, type Application, type Asset, type Entity, type Mesh, type Skin, type Texture as TextureT,
} from 'playcanvas';
import { ARM_L, ARM_R, HEAD, LEG_L, LEG_R, PART_COUNT, TORSO, type CharacterConfig, type CharacterModel, type Look } from '../sim/character';
import { fitBones, fittedJoints, fitPoint, type BoneBounds, type BoneFit, type Clip, type ClipTrack } from '../sim/rig';

const MODEL_DIR = 'models/characters/';
const ANIMATIONS = 'animations';
/** Bone names in the models, in part order, and the model's root bone. */
export const BONE_NAMES: readonly string[] = (() => { const b: string[] = []; b[TORSO] = 'torso'; b[HEAD] = 'head'; b[ARM_L] = 'arm-left'; b[ARM_R] = 'arm-right'; b[LEG_L] = 'leg-left'; b[LEG_R] = 'leg-right'; return b; })();
export const ROOT_BONE = 'root';
// The colour map is a grid of colour cells (columns × bands); a recoloured copy is drawn this big (px).
const CELL_COLUMNS = 16, CELL_BANDS = 4, RECOLOR_PX = 256;
const MATERIAL_GLOSS = 0.28;

/** Head size after the fit (bone frame: the neck at the origin, the face toward +z), for face marks and hats. */
export interface HeadShape { width: number; height: number; front: number; bottom: number }

export interface CharacterLibrary {
  clips: ReadonlyMap<string, Clip>;
  /** A new model instance for a look: the entity (bones flattened under it, part order) and its own material. */
  instantiate(look: Look, name: string): { entity: Entity; bones: Entity[]; material: StandardMaterial; head: HeadShape };
}

function load(app: Application, name: string): Promise<Asset> {
  return new Promise((resolve, reject) => {
    app.assets.loadFromUrl(`${MODEL_DIR}${name}.glb`, 'container', (err, asset) => (err || !asset ? reject(new Error(`could not load ${name}: ${err}`)) : resolve(asset)));
  });
}

/** Reads a typed view of one vertex attribute (component `k` of vertex `v`). */
function reader(storage: ArrayBuffer | ArrayBufferView, offset: number, stride: number, type: number): { get(v: number, k: number): number; set(v: number, k: number, x: number): void } {
  const buf = storage instanceof ArrayBuffer ? storage : storage.buffer, base = storage instanceof ArrayBuffer ? 0 : storage.byteOffset;
  const dv = new DataView(buf, base);
  const size = type === TYPE_FLOAT32 ? 4 : type === TYPE_UINT16 ? 2 : 1;
  return {
    get: (v, k) => { const at = v * stride + offset + k * size; return type === TYPE_FLOAT32 ? dv.getFloat32(at, true) : type === TYPE_UINT16 ? dv.getUint16(at, true) : dv.getUint8(at); },
    set: (v, k, x) => { dv.setFloat32(v * stride + offset + k * size, x, true); },
  };
}

interface Attr { get(v: number, k: number): number; set(v: number, k: number, x: number): void }
function attributes(mesh: Mesh): { count: number; pos: Attr; nrm: Attr | null; joint: Attr; uv: Attr | null; done(): void } {
  const vb = mesh.vertexBuffer, storage = vb.lock() as ArrayBuffer | ArrayBufferView;
  const find = (name: string) => vb.format.elements.find((e) => e.name === name);
  const make = (name: string) => { const e = find(name); return e ? reader(storage, e.offset, e.stride, e.dataType) : null; };
  const pos = make(SEMANTIC_POSITION), joint = make(SEMANTIC_BLENDINDICES);
  if (!pos || !joint || find(SEMANTIC_POSITION)!.dataType !== TYPE_FLOAT32) throw new Error('character mesh needs float positions and bone indices');
  if (find(SEMANTIC_BLENDINDICES)!.dataType !== TYPE_UINT8 && find(SEMANTIC_BLENDINDICES)!.dataType !== TYPE_UINT16) throw new Error('character bone indices must be 8 or 16 bit');
  return { count: vb.numVertices, pos, nrm: make(SEMANTIC_NORMAL), joint, uv: make(SEMANTIC_TEXCOORD0), done: () => vb.unlock() };
}

interface Prepared { asset: Asset; usage: Set<number>[]; head: HeadShape }
/** Reshapes a model's meshes in place (once): each vertex moves with its bone's fit, bones move to the part layout. */
function prepare(asset: Asset, c: CharacterConfig): Prepared {
  const probe = (asset.resource as { instantiateRenderEntity(): Entity }).instantiateRenderEntity();
  const instances = probe.findComponents('render').flatMap((r) => (r as unknown as { meshInstances: { mesh: Mesh; skinInstance: { skin: Skin } | null }[] }).meshInstances);
  const meshes = [...new Set(instances.map((m) => m.mesh))], skins = instances.map((m) => m.skinInstance?.skin ?? null);
  const partOf = (skin: Skin, j: number) => BONE_NAMES.indexOf(skin.boneNames[j]);
  const bind = (skin: Skin, j: number) => { const d = skin.inverseBindPose[j].data; return { x: -d[12], y: -d[13], z: -d[14] }; };
  // Bounds of each part's vertices in its bone's frame, and which colour cells each part uses.
  const bounds: BoneBounds[] = Array.from({ length: PART_COUNT }, () => ({ min: { x: Infinity, y: Infinity, z: Infinity }, max: { x: -Infinity, y: -Infinity, z: -Infinity } }));
  const usage = Array.from({ length: PART_COUNT }, () => new Set<number>());
  meshes.forEach((mesh, mi) => {
    const skin = skins[mi]; if (!skin) throw new Error('character mesh without a skin');
    const a = attributes(mesh);
    for (let v = 0; v < a.count; v++) {
      const j = a.joint.get(v, 0), part = partOf(skin, j);
      if (part < 0) continue;
      const o = bind(skin, j), b = bounds[part];
      const x = a.pos.get(v, 0) - o.x, y = a.pos.get(v, 1) - o.y, z = a.pos.get(v, 2) - o.z;
      b.min.x = Math.min(b.min.x, x); b.min.y = Math.min(b.min.y, y); b.min.z = Math.min(b.min.z, z);
      b.max.x = Math.max(b.max.x, x); b.max.y = Math.max(b.max.y, y); b.max.z = Math.max(b.max.z, z);
      if (a.uv) usage[part].add(Math.min(CELL_BANDS - 1, Math.floor(a.uv.get(v, 1) * CELL_BANDS)) * CELL_COLUMNS + Math.min(CELL_COLUMNS - 1, Math.floor(a.uv.get(v, 0) * CELL_COLUMNS)));
    }
  });
  const fits: BoneFit[] = fitBones(c, bounds), joints = fittedJoints(c), p = { x: 0, y: 0, z: 0 };
  meshes.forEach((mesh, mi) => {
    const skin = skins[mi]!, a = attributes(mesh);
    for (let v = 0; v < a.count; v++) {
      const j = a.joint.get(v, 0), part = partOf(skin, j);
      if (part < 0) continue;
      const o = bind(skin, j), f = fits[part], at = joints[part];
      fitPoint(f, a.pos.get(v, 0) - o.x, a.pos.get(v, 1) - o.y, a.pos.get(v, 2) - o.z, p);
      a.pos.set(v, 0, at.x + p.x); a.pos.set(v, 1, at.y + p.y); a.pos.set(v, 2, at.z + p.z);
      if (a.nrm) {
        // Normals of a stretched shape: divide by the stretch, then normalise.
        const nx = a.nrm.get(v, 0) / f.scale.x, ny = a.nrm.get(v, 1) / f.scale.y, nz = a.nrm.get(v, 2) / f.scale.z, l = Math.hypot(nx, ny, nz) || 1;
        a.nrm.set(v, 0, nx / l); a.nrm.set(v, 1, ny / l); a.nrm.set(v, 2, nz / l);
      }
    }
    a.done();
  });
  // Every skin's bind pose moves to the fitted joints (bones are never rotated at rest).
  for (const skin of new Set(skins)) {
    if (!skin) continue;
    skin.boneNames.forEach((n, j) => {
      const part = BONE_NAMES.indexOf(n), at = part >= 0 ? joints[part] : { x: 0, y: 0, z: 0 };
      skin.inverseBindPose[j].setTranslate(-at.x, -at.y, -at.z);
    });
  }
  for (const m of meshes) (m as unknown as { boneAabb: unknown }).boneAabb = null;
  probe.destroy();
  const hb = bounds[HEAD], hf = fits[HEAD];
  const head = { width: (hb.max.x - hb.min.x) * hf.scale.x, height: (hb.max.y - hb.min.y) * hf.scale.y, front: (hb.max.z - hf.centre.z) * hf.scale.z, bottom: hf.offset.y };
  return { asset, usage, head };
}

/** The colour map with the shirt cells (used by the torso, not by the head or legs) turned to `shirt`, keeping each
 *  cell's own light-to-dark gradient. */
function recolor(app: Application, map: TextureT, usage: Set<number>[], shirt: string): Texture {
  const src = map.getSource() as CanvasImageSource, canvas = document.createElement('canvas');
  canvas.width = canvas.height = RECOLOR_PX;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(src, 0, 0, RECOLOR_PX, RECOLOR_PX);
  const img = g.getImageData(0, 0, RECOLOR_PX, RECOLOR_PX), d = img.data;
  const n = parseInt(shirt.slice(1), 16), target = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const cw = RECOLOR_PX / CELL_COLUMNS, ch = RECOLOR_PX / CELL_BANDS;
  const lum = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  for (const cell of usage[TORSO]) {
    if (usage[HEAD].has(cell) || usage[LEG_L].has(cell) || usage[LEG_R].has(cell)) continue;
    const x0 = (cell % CELL_COLUMNS) * cw, y0 = Math.floor(cell / CELL_COLUMNS) * ch;
    let sum = 0;
    for (let y = y0; y < y0 + ch; y++) for (let x = x0; x < x0 + cw; x++) sum += lum((y * RECOLOR_PX + x) * 4);
    const mean = Math.max(1, sum / (cw * ch));
    for (let y = y0; y < y0 + ch; y++) for (let x = x0; x < x0 + cw; x++) {
      const i = (y * RECOLOR_PX + x) * 4, k = lum(i) / mean;
      for (let q = 0; q < 3; q++) d[i + q] = Math.min(255, target[q] * k);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new Texture(app.graphicsDevice, { width: RECOLOR_PX, height: RECOLOR_PX, mipmaps: true, minFilter: map.minFilter, magFilter: map.magFilter });
  t.setSource(canvas);
  return t;
}

function readClip(track: AnimTrack): Clip {
  const tracks: (ClipTrack | null)[] = new Array<ClipTrack | null>(PART_COUNT).fill(null);
  let lift: ClipTrack | null = null;
  for (const curve of track.curves) {
    const path = (curve.paths[0] as unknown as { entityPath: string[]; propertyPath: string[] });
    const bone = path.entityPath[path.entityPath.length - 1], prop = path.propertyPath[0];
    const times = track.inputs[curve.input].data as Float32Array, out = track.outputs[curve.output];
    const part = BONE_NAMES.indexOf(bone);
    if (part >= 0 && prop === 'localRotation') tracks[part] = { times, values: out.data as Float32Array };
    else if (bone === ROOT_BONE && prop === 'localPosition') {
      // Keep the height only.
      const ys = new Float32Array(times.length);
      for (let i = 0; i < times.length; i++) ys[i] = out.data[i * out.components + 1];
      lift = { times, values: ys };
    }
  }
  return { name: track.name, duration: track.duration, tracks, lift };
}

/** Loads the models these looks use and the clips; fits them to the character config. */
export async function loadCharacters(app: Application, c: CharacterConfig, looks: readonly Look[]): Promise<CharacterLibrary> {
  const names = [...new Set(looks.map((l) => l.model))] as CharacterModel[];
  const [anim, ...assets] = await Promise.all([load(app, ANIMATIONS), ...names.map((n) => load(app, n))]);
  const clips = new Map<string, Clip>();
  for (const a of (anim.resource as { animations: Asset[] }).animations) { const t = a.resource as AnimTrack; clips.set(t.name, readClip(t)); }
  const models = new Map(names.map((n, i) => [n, prepare(assets[i], c)]));
  const textures = new Map<string, TextureT>();
  const baseMap = (e: Entity): TextureT | null => {
    for (const r of e.findComponents('render')) for (const mi of (r as unknown as { meshInstances: { material: StandardMaterial }[] }).meshInstances) if (mi.material.diffuseMap) return mi.material.diffuseMap;
    return null;
  };
  return {
    clips,
    instantiate(look, name) {
      const m = models.get(look.model)!;
      const entity = (m.asset.resource as { instantiateRenderEntity(): Entity }).instantiateRenderEntity();
      entity.name = name;
      const map = baseMap(entity);
      let tex = map;
      if (map && look.shirt) {
        const key = `${look.model}/${look.shirt}`;
        tex = textures.get(key) ?? recolor(app, map, m.usage, look.shirt);
        textures.set(key, tex);
      }
      const material = new StandardMaterial();
      material.diffuse = new Color(1, 1, 1); material.diffuseMap = tex; material.gloss = MATERIAL_GLOSS; material.useMetalness = true; material.metalness = 0;
      material.update();
      for (const r of entity.findComponents('render')) for (const mi of (r as unknown as { meshInstances: { material: StandardMaterial }[] }).meshInstances) mi.material = material;
      // Bones flattened under the instance: the game sets each one's transform in world space.
      const bones = BONE_NAMES.map((b) => entity.findByName(b) as Entity);
      const root = entity.findByName(ROOT_BONE) as Entity;
      for (const b of [root, ...bones]) { b.reparent(entity); b.setLocalPosition(0, 0, 0); b.setLocalEulerAngles(0, 0, 0); }
      return { entity, bones, material, head: m.head };
    },
  };
}
