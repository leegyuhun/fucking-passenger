// Objects on screen: one entity per placed object, its coloured parts built into one bevelled low-poly model per object
// type (S9 look pass, PRD 11: bright saturated low-poly, soft edges, a gentle bottom shade); parts that come and go (a
// container's liquid, the animal in a cage) stay separate. The debris piece pool (one entity per slot, mesh swapped
// when the slot gets a new part), the grab-target marker (a bobbing yellow arrow, NFR-05) and the throw-arc dots.
// Positions come from the physics world; no allocation per frame.
import { Color, Entity, MeshInstance, StandardMaterial, type Application, type GraphicsDevice, type Mesh } from 'playcanvas';
import { BROKEN } from '../physics/world';
import type { ObjectType, Part, PlacedObject } from '../sim/objects';
import { hex, MeshBuilder, vertexColorMaterial } from './mesh-kit';

const materials = new Map<string, StandardMaterial>();
function colorMaterial(hex: string, glow = 0): StandardMaterial {
  const key = `${hex}/${glow}`;
  let m = materials.get(key);
  if (m) return m;
  const n = parseInt(hex.slice(1), 16), c = new Color((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
  m = new StandardMaterial();
  m.diffuse = c; m.gloss = 0.35; m.useMetalness = true; m.metalness = 0;
  if (glow > 0) { m.emissive = c; m.emissiveIntensity = glow; }
  m.update();
  materials.set(key, m);
  return m;
}

// Bevels: a part's corner radius is this share of its smallest side, at most BEVEL_MAX (m).
const BEVEL_SHARE = 0.22, BEVEL_MAX = 0.035;
/** Adds one part to a model: at its place (`placed`) or centred at the origin (debris pieces). */
function addPart(b: MeshBuilder, p: Part, placed: boolean): void {
  const s = p.size, c = hex(p.color);
  const [x, y, z, rx, ry, rz] = placed ? [p.at.x, p.at.y, p.at.z, p.rotDeg.x, p.rotDeg.y, p.rotDeg.z] : [0, 0, 0, 0, 0, 0];
  switch (p.shape) {
    case 'box': b.place(x, y, z, rx, ry, rz).roundedBox(s.x, s.y, s.z, c, { radius: Math.min(BEVEL_MAX, Math.min(s.x, s.y, s.z) * BEVEL_SHARE) }); break;
    case 'sphere': b.place(x, y, z, rx, ry, rz).sphere(s.x, s.y, s.z, c); break;
    case 'cylinder': b.place(x, y, z, rx, ry, rz, s.x, 1, s.z).cylinder(1, s.y, c, { bevel: Math.min(BEVEL_MAX, Math.min(s.x, s.y) * BEVEL_SHARE) / Math.max(s.x, 1e-3) }); break;
    case 'cone': b.place(x, y, z, rx, ry, rz, s.x, s.y, s.z).cone(1, 1, c); break;
    default: b.place(x, y, z, rx, ry, rz, s.x, s.y / Math.max(s.x, 1e-3), s.z).capsule(1, 1, c);
  }
}
/** One model per object type (shared by every object of the type), without the parts listed in `apart`. */
const typeMeshes = new Map<string, Mesh>(), partMeshes = new Map<Part, Mesh>();
function typeMesh(device: GraphicsDevice, t: ObjectType, apart: ReadonlySet<number>): Mesh {
  let m = typeMeshes.get(t.id);
  if (!m) { const b = new MeshBuilder(); t.parts.forEach((p, i) => { if (!apart.has(i)) addPart(b, p, true); }); m = b.build(device); typeMeshes.set(t.id, m); }
  return m;
}
const centredMeshes = new Map<Part, Mesh>();
/** One part alone: at its place in the object, or centred (a debris piece). */
function partMesh(device: GraphicsDevice, p: Part, placed: boolean): Mesh {
  const cache = placed ? partMeshes : centredMeshes;
  let m = cache.get(p);
  if (!m) { const b = new MeshBuilder(); addPart(b, p, placed); m = b.build(device); cache.set(p, m); }
  return m;
}
/** Parts of a type that are shown or hidden on their own: the liquid inside, the animal in a cage. */
function apartParts(t: ObjectType): Set<number> {
  const s = new Set<number>();
  if (t.liquid?.contentsPart !== null && t.liquid?.contentsPart !== undefined) s.add(t.liquid.contentsPart);
  if (t.release) for (let p = t.release.firstPart; p <= t.release.lastPart; p++) s.add(p);
  return s;
}

/** Marker and arc look (structural, not gameplay numbers). */
// The marker shrinks when the camera is close (1st person), down to MARKER_MIN_SCALE at MARKER_NEAR metres.
const MARKER_SIZE = 0.14, MARKER_NEAR = 0.5, MARKER_FAR = 1.6, MARKER_MIN_SCALE = 0.3;
const MARKER_COLOR = '#ffd60a', MARKER_HEIGHT = 0.28, MARKER_BOB = 0.05, MARKER_BOB_HZ = 2.2, ARC_DOT = 0.045, ARC_COLOR = '#ffffff';

/** What the view draws: the live physics world, or a replay frame with the same arrays. */
export interface ObjectsFrame {
  pos: Float32Array; rot: Float32Array; state: Uint8Array;
  piecePos: Float32Array; pieceRot: Float32Array; pieceScale: Float32Array; piecePart: (Part | null)[];
}

export interface ObjectsView {
  /** marker: whether to show the grab marker and the top of the thing it floats over; arc: xyz points and how many to
   *  show; cam: camera position; near: an object closer to the camera than this (m, plus its size) is hidden, so it
   *  never fills the screen (3rd person). */
  update(w: ObjectsFrame, marker: boolean, mx: number, my: number, mz: number, arc: Float32Array, arcCount: number, time: number, cam: { x: number; y: number; z: number }, near?: number): void;
  setShadows(on: boolean): void;
  /** Shows or hides object i's liquid (its type's contents part), e.g. once it is spilled. */
  setContents(i: number, visible: boolean): void;
  /** Shows or hides parts first..last of object i (the animal inside a cage, S7). */
  setParts(i: number, first: number, last: number, visible: boolean): void;
}

export function buildObjectsView(app: Application, placed: readonly PlacedObject[], poolSize: number, arcPoints: number): ObjectsView {
  const root = new Entity('objects'); app.root.addChild(root);
  const device = app.graphicsDevice, shared = vertexColorMaterial({ gloss: 0.4 });
  const render = (e: Entity, mesh: Mesh) => e.addComponent('render', { meshInstances: [new MeshInstance(mesh, shared)], castShadows: true, receiveShadows: true });
  // Per object: the entity, and its separately shown parts by part index.
  const apart: Map<number, Entity>[] = [];
  const objects = placed.map((o) => {
    const e = new Entity(`object-${o.type.id}-${o.id}`), alone = apartParts(o.type), own = new Map<number, Entity>();
    render(e, typeMesh(device, o.type, alone));
    for (const k of alone) { const c = new Entity(`part-${k}`); render(c, partMesh(device, o.type.parts[k], true)); e.addChild(c); own.set(k, c); }
    root.addChild(e); apart.push(own);
    return e;
  });
  // Each object's size: the farthest part corner from its centre.
  const radius = placed.map((o) => Math.max(...o.type.parts.map((p) => Math.hypot(Math.abs(p.at.x) + p.size.x / 2, Math.abs(p.at.y) + p.size.y / 2, Math.abs(p.at.z) + p.size.z / 2))));
  const pieces: Entity[] = [], shown: (Part | null)[] = new Array<Part | null>(poolSize).fill(null);
  for (let i = 0; i < poolSize; i++) {
    const e = new Entity(`piece-${i}`);
    e.addComponent('render', { meshInstances: [new MeshInstance(partMesh(device, placed[0].type.parts[0], false), shared)], castShadows: true, receiveShadows: true });
    e.enabled = false; root.addChild(e); pieces.push(e);
  }
  const marker = new Entity('grab-marker');
  marker.addComponent('render', { type: 'cone', material: colorMaterial(MARKER_COLOR, 0.8), castShadows: false });
  marker.setLocalScale(MARKER_SIZE, MARKER_SIZE, MARKER_SIZE); marker.setLocalEulerAngles(180, 0, 0); marker.enabled = false; root.addChild(marker);
  const dots: Entity[] = [];
  for (let i = 0; i < arcPoints; i++) {
    const d = new Entity('arc-dot');
    d.addComponent('render', { type: 'sphere', material: colorMaterial(ARC_COLOR, 0.6), castShadows: false });
    d.setLocalScale(ARC_DOT, ARC_DOT, ARC_DOT); d.enabled = false; root.addChild(d); dots.push(d);
  }
  return {
    update(w, showMarker, tx, ty, tz, arc, arcCount, time, cam, near = 0) {
      for (let i = 0; i < objects.length; i++) {
        const k = i * 3, j = i * 4;
        const close = near > 0 && Math.hypot(w.pos[k] - cam.x, w.pos[k + 1] - cam.y, w.pos[k + 2] - cam.z) < near + radius[i];
        const on = w.state[i] !== BROKEN && !close;
        if (objects[i].enabled !== on) objects[i].enabled = on;
        if (!on) continue;
        objects[i].setLocalPosition(w.pos[k], w.pos[k + 1], w.pos[k + 2]);
        objects[i].setLocalRotation(w.rot[j], w.rot[j + 1], w.rot[j + 2], w.rot[j + 3]);
      }
      for (let s = 0; s < pieces.length; s++) {
        const e = pieces[s], sc = w.pieceScale[s], part = w.piecePart[s];
        if (sc <= 0 || !part) { if (e.enabled) e.enabled = false; continue; }
        if (shown[s] !== part) {
          shown[s] = part;
          if (e.render) e.render.meshInstances[0].mesh = partMesh(device, part, false);
        }
        if (!e.enabled) e.enabled = true;
        const k = s * 3, j = s * 4;
        e.setLocalPosition(w.piecePos[k], w.piecePos[k + 1], w.piecePos[k + 2]);
        e.setLocalRotation(w.pieceRot[j], w.pieceRot[j + 1], w.pieceRot[j + 2], w.pieceRot[j + 3]);
        e.setLocalScale(sc, sc, sc);
      }
      if (showMarker) {
        const bob = Math.sin(time * Math.PI * 2 * MARKER_BOB_HZ) * MARKER_BOB;
        const mx = tx, my = ty + MARKER_HEIGHT + bob, mz = tz;
        const near = Math.min(1, Math.max(0, (Math.hypot(mx - cam.x, my - cam.y, mz - cam.z) - MARKER_NEAR) / (MARKER_FAR - MARKER_NEAR)));
        const ms = MARKER_SIZE * (MARKER_MIN_SCALE + (1 - MARKER_MIN_SCALE) * near);
        marker.enabled = true;
        marker.setLocalPosition(mx, my, mz); marker.setLocalScale(ms, ms, ms);
      } else if (marker.enabled) marker.enabled = false;
      for (let i = 0; i < dots.length; i++) {
        const on = i < arcCount;
        if (dots[i].enabled !== on) dots[i].enabled = on;
        if (on) dots[i].setLocalPosition(arc[i * 3], arc[i * 3 + 1], arc[i * 3 + 2]);
      }
    },
    setContents(i, visible) {
      const c = placed[i].type.liquid?.contentsPart;
      if (c !== null && c !== undefined) { const e = apart[i].get(c); if (e) e.enabled = visible; }
    },
    setParts(i, first, last, visible) {
      for (let p = first; p <= last; p++) { const e = apart[i].get(p); if (e) e.enabled = visible; }
    },
    setShadows(on) {
      for (let i = 0; i < objects.length; i++) { if (objects[i].render) objects[i].render!.castShadows = on; for (const e of apart[i].values()) if (e.render) e.render.castShadows = on; }
      for (const p of pieces) if (p.render) p.render.castShadows = on;
    },
  };
}
