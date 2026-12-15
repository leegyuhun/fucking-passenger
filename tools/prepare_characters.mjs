// Prepares the character models (S9) from Kenney "Mini Characters" (CC0, docs/ASSETS.md): copies the chosen
// character GLBs without their animations into public/models/characters/, writes the clips the game uses once into
// animations.glb (same skeleton in every model), and copies the shared colour texture. Run by hand when the asset set
// changes; the output is committed.
// Usage: node tools/prepare_characters.mjs "<Kenney pack>/Models/GLB format"
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const MODELS = [
  'character-female-a', 'character-female-b', 'character-female-c', 'character-female-d', 'character-female-e', 'character-female-f',
  'character-male-a', 'character-male-b', 'character-male-c', 'character-male-d', 'character-male-e', 'character-male-f', 'character-male-g',
];
const CLIPS = ['idle', 'walk', 'sprint', 'sit', 'jump', 'fall', 'die', 'attack-melee-right', 'attack-kick-right', 'interact-right', 'holding-both', 'pick-up'];
const SOURCE_FOR_CLIPS = 'character-male-a';

export function readGlb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLen = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
  const at = 20 + jsonLen, binLen = dv.getUint32(at, true), bin = bytes.subarray(at + 8, at + 8 + binLen);
  return { json, bin };
}

export function writeGlb(json, bin) {
  const pad = (n) => (4 - (n % 4)) % 4;
  let text = JSON.stringify(json); text += ' '.repeat(pad(Buffer.byteLength(text)));
  const jsonBytes = Buffer.from(text), binPadded = Buffer.concat([bin, Buffer.alloc(pad(bin.length))]);
  const total = 12 + 8 + jsonBytes.length + 8 + binPadded.length, out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBytes.length, 12); out.writeUInt32LE(0x4e4f534a, 16); jsonBytes.copy(out, 20);
  const b = 20 + jsonBytes.length;
  out.writeUInt32LE(binPadded.length, b); out.writeUInt32LE(0x004e4942, b + 4); binPadded.copy(out, b + 8);
  return out;
}

/** Keeps only the accessors listed (renumbered) and the bytes of their buffer views; returns the new accessor ids. */
export function compact(json, bin, keep) {
  const accessors = [], views = [], chunks = [], map = new Map();
  let offset = 0;
  for (const old of keep) {
    if (map.has(old)) continue;
    const a = { ...json.accessors[old] }, v = json.bufferViews[a.bufferView];
    const bytes = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const pad = (4 - (offset % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    const view = { buffer: 0, byteOffset: offset, byteLength: v.byteLength };
    if (v.byteStride) view.byteStride = v.byteStride;
    if (v.target) view.target = v.target;
    chunks.push(Buffer.from(bytes)); offset += v.byteLength;
    a.bufferView = views.length; views.push(view);
    map.set(old, accessors.length); accessors.push(a);
  }
  json.accessors = accessors; json.bufferViews = views; json.buffers = [{ byteLength: offset }];
  return { map, bin: Buffer.concat(chunks) };
}

function prepareModel(src, out) {
  const { json, bin } = readGlb(readFileSync(src));
  delete json.animations;
  const keep = [];
  for (const m of json.meshes) for (const p of m.primitives) { keep.push(...Object.values(p.attributes)); if (p.indices !== undefined) keep.push(p.indices); }
  for (const s of json.skins ?? []) keep.push(s.inverseBindMatrices);
  const { map, bin: packed } = compact(json, bin, keep);
  for (const m of json.meshes) for (const p of m.primitives) { for (const k of Object.keys(p.attributes)) p.attributes[k] = map.get(p.attributes[k]); if (p.indices !== undefined) p.indices = map.get(p.indices); }
  for (const s of json.skins ?? []) s.inverseBindMatrices = map.get(s.inverseBindMatrices);
  writeFileSync(out, writeGlb(json, packed));
}

function prepareClips(src, out) {
  const { json, bin } = readGlb(readFileSync(src));
  json.animations = json.animations.filter((a) => CLIPS.includes(a.name));
  const missing = CLIPS.filter((c) => !json.animations.some((a) => a.name === c));
  if (missing.length) throw new Error(`clips missing: ${missing.join(', ')}`);
  // Nodes only: the skeleton the clips target (meshes, skins and the texture are dropped).
  for (const n of json.nodes) { delete n.mesh; delete n.skin; }
  json.nodes = json.nodes.filter((n) => !n.name.endsWith('-mesh'));
  const names = readGlb(readFileSync(src)).json.nodes.map((n) => n.name), index = new Map(json.nodes.map((n, i) => [n.name, i]));
  for (const n of json.nodes) if (n.children) n.children = n.children.map((c) => index.get(names[c])).filter((c) => c !== undefined);
  for (const a of json.animations) for (const c of a.channels) c.target.node = index.get(names[c.target.node]);
  delete json.meshes; delete json.skins; delete json.materials; delete json.textures; delete json.images; delete json.samplers;
  const keep = json.animations.flatMap((a) => a.samplers.flatMap((s) => [s.input, s.output]));
  const { map, bin: packed } = compact(json, bin, keep);
  for (const a of json.animations) for (const s of a.samplers) { s.input = map.get(s.input); s.output = map.get(s.output); }
  writeFileSync(out, writeGlb(json, packed));
}

if (process.argv[1] && import.meta.url === `file://${resolve(process.argv[1])}`) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node tools/prepare_characters.mjs "<Kenney Mini Characters>/Models/GLB format"'); process.exit(2); }
  const out = resolve('public/models/characters');
  mkdirSync(resolve(out, 'Textures'), { recursive: true });
  for (const m of MODELS) prepareModel(resolve(dir, `${m}.glb`), resolve(out, `${m}.glb`));
  prepareClips(resolve(dir, `${SOURCE_FOR_CLIPS}.glb`), resolve(out, 'animations.glb'));
  copyFileSync(resolve(dir, 'Textures/colormap.png'), resolve(out, 'Textures/colormap.png'));
  console.log(`prepared ${MODELS.length} models and ${CLIPS.length} clips in ${out}`);
}
