// Cabin fixtures on screen (S3, PRD 11 look): overhead-bin doors (a light panel with a dark handle, hinged at the top,
// swinging up when opened), liquid puddles from a fixed pool (glossy, with a lighter shine; NFR-02) and the situation
// highlight (a pulsing orange ring around whatever the situation button would act on). No allocation per frame.
import { Color, Entity, Mesh, MeshInstance, StandardMaterial, TorusGeometry, type Application } from 'playcanvas';
import type { BinDoor } from '../sim/cabin';
import { doorAngle, type BinsConfig } from '../sim/bins';
import { hex, MeshBuilder, shadeRgb, vertexColorMaterial } from './mesh-kit';
import { setOpacity } from './scene';
import type { Puddles } from '../sim/liquid';

// Presentation only (m, Hz, degrees).
const DOOR_T = 0.03, HANDLE = { w: 0.03, h: 0.035, len: 0.2, up: 0.07 }, LIP_T = 0.012;
const PUDDLE_T = 0.004, PUDDLE_Y = 0.003, PUDDLE_STACK = 0.0004, SHINE_SHARE = 0.45, SHINE_OFFSET = 0.18, SHINE_T = 0.002;
const RING_COLOR = '#ffb703', RING_SIZE = 0.36, RING_TUBE = 0.035, RING_PULSE = 0.12, RING_HZ = 1.6;
const DEG = 180 / Math.PI;

function rgb(hex: string): Color {
  const n = parseInt(hex.slice(1), 16);
  return new Color((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
}
function mat(hex: string, gloss = 0.3, glow = 0): StandardMaterial {
  const m = new StandardMaterial();
  m.diffuse = rgb(hex); m.gloss = gloss; m.useMetalness = true; m.metalness = 0;
  if (glow > 0) { m.emissive = rgb(hex); m.emissiveIntensity = glow; }
  m.update();
  return m;
}

export interface FixturesView {
  /** doorT: seconds each door has been open (-1 closed); ring: where the situation highlight goes, vertical for a bin
   *  door (it faces the aisle) and flat otherwise; null hides it. */
  /** Door k's opacity (3rd person: a door hiding the player turns see-through). */
  setDoorOpacity(k: number, a: number): void;
  update(doorT: Float32Array, puddles: Puddles, ring: { x: number; y: number; z: number; vertical: boolean } | null, time: number): void;
}

/** colors: puddle colour per liquid kind (Puddles.kind indexes it). */
export function buildFixturesView(app: Application, doors: readonly BinDoor[], bins: BinsConfig, poolSize: number, colors: readonly string[]): FixturesView {
  const root = new Entity('fixtures'); app.root.addChild(root);
  // Each door owns its material so it can fade on its own; one model per door size: a curved panel (bulging toward the
  // aisle), a recessed latch with its handle, and a thin seam line at the bottom.
  const doorMats = doors.map(() => vertexColorMaterial({ gloss: 0.45 }));
  const doorCol = hex(bins.doorColor), handleCol = hex(bins.handleColor), meshes = new Map<string, Mesh>();
  const hinges = doors.map((d) => {
    const h = d.y1 - d.y0, len = d.z1 - d.z0, key = `${h.toFixed(3)}/${len.toFixed(3)}/${d.side}`;
    let mesh = meshes.get(key);
    if (!mesh) {
      const b = new MeshBuilder(), out = -d.side;
      b.at(0, -h / 2, 0).roundedBox(DOOR_T, h, len - LIP_T, doorCol, { radius: 0.02, shade: 0.12, bulge: { axis: out > 0 ? 'x' : '-x', amount: 0.025 } });
      b.at(out * (DOOR_T / 2 + 0.012), -h + HANDLE.up, 0).roundedBox(0.012, HANDLE.h * 1.8, HANDLE.len * 1.25, shadeRgb(doorCol, 0.85), { radius: 0.01, shade: 0 });
      b.at(out * (DOOR_T / 2 + HANDLE.w / 2 + 0.01), -h + HANDLE.up, 0).roundedBox(HANDLE.w, HANDLE.h, HANDLE.len, handleCol, { radius: 0.012, shade: 0.2 });
      mesh = b.build(app.graphicsDevice); meshes.set(key, mesh);
    }
    const hinge = new Entity(`bin-door-${d.id}`);
    hinge.setLocalPosition(d.x, d.y1, (d.z0 + d.z1) / 2);
    const panel = new Entity('panel');
    panel.addComponent('render', { meshInstances: [new MeshInstance(mesh, doorMats[d.id])], castShadows: false, receiveShadows: true });
    hinge.addChild(panel); root.addChild(hinge);
    return hinge;
  });
  const shown = new Float32Array(doors.length).fill(-1);

  const puddleMats = colors.map((c) => mat(c, 0.85)), shineMats = colors.map((c) => { const m = mat(c, 0.95, 0.15); m.diffuse.lerp(m.diffuse, new Color(1, 1, 1), 0.35); m.update(); return m; });
  const pools: Entity[] = [], shines: Entity[] = [], version = new Uint32Array(poolSize);
  for (let i = 0; i < poolSize; i++) {
    const e = new Entity(`puddle-${i}`);
    e.addComponent('render', { type: 'cylinder', material: puddleMats[0], castShadows: false, receiveShadows: true });
    const s = new Entity('shine');
    s.addComponent('render', { type: 'cylinder', material: shineMats[0], castShadows: false, receiveShadows: false });
    s.setLocalScale(SHINE_SHARE, 1 + SHINE_T / PUDDLE_T, SHINE_SHARE); s.setLocalPosition(SHINE_OFFSET, 0, -SHINE_OFFSET);
    e.addChild(s); e.enabled = false; root.addChild(e); pools.push(e); shines.push(s);
  }
  const ring = new Entity('situation-ring');
  // A thin ring of radius 1 (scaled to RING_SIZE): the tube stays thin at any size.
  const ringMesh = Mesh.fromGeometry(app.graphicsDevice, new TorusGeometry({ tubeRadius: RING_TUBE / RING_SIZE, ringRadius: 1, segments: 32, sides: 8 }));
  ring.addComponent('render', { meshInstances: [new MeshInstance(ringMesh, mat(RING_COLOR, 0.4, 0.9))], castShadows: false });
  ring.enabled = false; root.addChild(ring);

  return {
    setDoorOpacity(k, a) { setOpacity(doorMats[k], a); },
    update(doorT, puddles, target, time) {
      for (let k = 0; k < hinges.length; k++) {
        const t = doorT[k];
        if (t === shown[k] || (t > bins.openSeconds && shown[k] > bins.openSeconds)) continue;
        shown[k] = t;
        hinges[k].setLocalEulerAngles(0, 0, -doors[k].side * (t < 0 ? 0 : doorAngle(t, bins)) * DEG);
      }
      for (let i = 0; i < pools.length; i++) {
        const r = puddles.radius(i), e = pools[i];
        if (r <= 0) { if (e.enabled) e.enabled = false; continue; }
        if (version[i] !== puddles.version[i]) {
          version[i] = puddles.version[i];
          const kind = Math.min(puddles.kind[i], colors.length - 1);
          if (e.render) e.render.material = puddleMats[kind];
          if (shines[i].render) shines[i].render!.material = shineMats[kind];
        }
        if (!e.enabled) e.enabled = true;
        e.setLocalPosition(puddles.x[i], PUDDLE_Y + i * PUDDLE_STACK, puddles.z[i]);
        e.setLocalScale(r * 2, PUDDLE_T, r * 2);
      }
      if (!target) { if (ring.enabled) ring.enabled = false; return; }
      const s = RING_SIZE * (1 + Math.sin(time * Math.PI * 2 * RING_HZ) * RING_PULSE);
      ring.enabled = true;
      ring.setLocalPosition(target.x, target.y, target.z);
      ring.setLocalEulerAngles(0, 0, target.vertical ? 90 : 0);
      ring.setLocalScale(s, s, s);
    },
  };
}
