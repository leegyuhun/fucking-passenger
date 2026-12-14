// Objects on screen: one entity per placed object built from its coloured parts (PRD 11: bright saturated low-poly),
// the debris piece pool (one entity per slot, mesh swapped when the slot gets a new part), the grab-target marker
// (a bobbing yellow arrow, NFR-05) and the throw-arc dots. Positions come from the physics world; no allocation per frame.
import { Color, Entity, StandardMaterial, type Application } from 'playcanvas';
import { BROKEN } from '../physics/world';
import type { Part, PlacedObject } from '../sim/objects';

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

function partEntity(p: Part, shadows: boolean): Entity {
  const e = new Entity(p.shape);
  e.addComponent('render', { type: p.shape, material: colorMaterial(p.color), castShadows: shadows, receiveShadows: true });
  e.setLocalPosition(p.at.x, p.at.y, p.at.z);
  e.setLocalEulerAngles(p.rotDeg.x, p.rotDeg.y, p.rotDeg.z);
  e.setLocalScale(p.size.x, p.size.y, p.size.z);
  return e;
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
   *  show; cam: camera position. */
  update(w: ObjectsFrame, marker: boolean, mx: number, my: number, mz: number, arc: Float32Array, arcCount: number, time: number, cam: { x: number; y: number; z: number }): void;
  setShadows(on: boolean): void;
  /** Shows or hides object i's liquid (its type's contents part), e.g. once it is spilled. */
  setContents(i: number, visible: boolean): void;
  /** Shows or hides parts first..last of object i (the animal inside a cage, S7). */
  setParts(i: number, first: number, last: number, visible: boolean): void;
}

export function buildObjectsView(app: Application, placed: readonly PlacedObject[], poolSize: number, arcPoints: number): ObjectsView {
  const root = new Entity('objects'); app.root.addChild(root);
  const objects = placed.map((o) => {
    const e = new Entity(`object-${o.type.id}-${o.id}`);
    for (const p of o.type.parts) e.addChild(partEntity(p, true));
    root.addChild(e);
    return e;
  });
  const pieces: Entity[] = [], shown: (Part | null)[] = new Array<Part | null>(poolSize).fill(null);
  for (let i = 0; i < poolSize; i++) {
    const e = new Entity(`piece-${i}`);
    e.addComponent('render', { type: 'box', material: colorMaterial('#ffffff'), castShadows: true, receiveShadows: true });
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
    update(w, showMarker, tx, ty, tz, arc, arcCount, time, cam) {
      for (let i = 0; i < objects.length; i++) {
        const on = w.state[i] !== BROKEN;
        if (objects[i].enabled !== on) objects[i].enabled = on;
        if (!on) continue;
        const k = i * 3, j = i * 4;
        objects[i].setLocalPosition(w.pos[k], w.pos[k + 1], w.pos[k + 2]);
        objects[i].setLocalRotation(w.rot[j], w.rot[j + 1], w.rot[j + 2], w.rot[j + 3]);
      }
      for (let s = 0; s < pieces.length; s++) {
        const e = pieces[s], sc = w.pieceScale[s], part = w.piecePart[s];
        if (sc <= 0 || !part) { if (e.enabled) e.enabled = false; continue; }
        if (shown[s] !== part) {
          shown[s] = part;
          if (e.render) { e.render.type = part.shape; e.render.material = colorMaterial(part.color); }
        }
        if (!e.enabled) e.enabled = true;
        const k = s * 3, j = s * 4;
        e.setLocalPosition(w.piecePos[k], w.piecePos[k + 1], w.piecePos[k + 2]);
        e.setLocalRotation(w.pieceRot[j], w.pieceRot[j + 1], w.pieceRot[j + 2], w.pieceRot[j + 3]);
        e.setLocalScale(part.size.x * sc, part.size.y * sc, part.size.z * sc);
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
      if (c !== null && c !== undefined) (objects[i].children[c] as Entity).enabled = visible;
    },
    setParts(i, first, last, visible) {
      for (let p = first; p <= last; p++) (objects[i].children[p] as Entity).enabled = visible;
    },
    setShadows(on) {
      for (const o of objects) for (const c of o.children) { const r = (c as Entity).render; if (r) r.castShadows = on; }
      for (const p of pieces) if (p.render) p.render.castShadows = on;
    },
  };
}
