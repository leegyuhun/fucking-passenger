// The plane's inside as low-poly models (S9 look pass, PRD 11): every cabin part of src/sim/cabin.ts becomes a proper
// model inside its box instead of a flat box: seats with a bulging cushion, armrests, a headrest with a cloth cover and
// a tray table on the back; bins with reading lights; walls with window bezels and half-drawn blinds; patterned carpet
// with an aisle runner; ceiling panels with light coves; galley drawers; a toilet bowl and a sink. One mesh (vertex
// colours, soft bevels, a gentle bottom shade) per part, so a seat is one draw call. Parts that fade get their own
// material; the rest share one and are batched (S8). Presentation only: positions come from sim.
import { ADDRESS_REPEAT, Entity, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR, MeshInstance, PIXELFORMAT_RGBA8, Texture, type Application, type StandardMaterial } from 'playcanvas';
import type { Cabin, CabinConfig, CabinPart, PartKind } from '../sim/cabin';
import { hex, MeshBuilder, vertexColorMaterial, type Rgb } from './mesh-kit';

// Colours (sRGB): fabric blue seats with lighter headrest covers, warm cream walls, light ceiling, indigo carpet.
const COL = {
  seat: hex('#2a8fc0'), seatDark: hex('#1f6f99'), cover: hex('#f4f1e8'), shell: hex('#aab3c3'), frame: hex('#4a4f5c'), arm: hex('#5b6170'), armPad: hex('#3d4250'),
  tray: hex('#9aa3b5'), pocket: hex('#2b3140'),
  wall: hex('#f2e9d8'), wallLow: hex('#d9cdb8'), bezel: hex('#fbf8f1'), blind: hex('#efe9dc'), ceiling: hex('#fbfaf6'), cove: hex('#ffe2a8'), seam: hex('#e2dccf'),
  carpet: hex('#3d4a8f'), runner: hex('#5b4a96'), tile: hex('#cfd4dc'), deck: hex('#6b7280'),
  bulkhead: hex('#e6dcc6'), trim: hex('#c9bca2'), bin: hex('#f3f1ec'), psu: hex('#d8d9de'), lamp: hex('#fff2c4'), call: hex('#ff9f1c'),
  metal: hex('#c4cad4'), metalDark: hex('#9aa2b0'), handle: hex('#5b6170'), console: hex('#2c3242'), white: hex('#ffffff'), porcelain: hex('#f6f8fb'), water: hex('#9ad7ff'), mirror: hex('#bfe6ff'),
} satisfies Record<string, Rgb>;
// Model sizes (m): seat cushion and back, armrests, headrest; bezel and blind; ceiling panels and light coves; bin
// service units; galley drawers; toilet; carpet runner.
const SEAT = { cushion: 0.13, bulge: 0.035, legs: 0.05, backT: 0.11, backBulge: 0.03, headrest: 0.22, cover: 0.14 };
const ARM = { w: 0.05, h: 0.2, len: 0.42, pad: 0.025 };
const WIN = { border: 0.075, depth: 0.05, radius: 0.1, blind: 0.38 };
const CEIL = { panel: 1.15, gap: 0.04, drop: 0.035, cove: 0.12, coveDrop: 0.06, glow: 0.55 };
const PSU = { h: 0.05, d: 0.28, lamp: 0.045 };
const DRAWER = { rows: 3, cols: 4, inset: 0.012, gap: 0.03 };
const RUNNER_INSET = 0.08, FLOOR_LIFT = 0.002, TEXTURE_PX = 128;

/** A small tiling canvas texture (subtle carpet dots, fabric weave, floor tiles). */
function patternTexture(app: Application, draw: (g: CanvasRenderingContext2D, s: number) => void): Texture {
  const c = document.createElement('canvas'); c.width = c.height = TEXTURE_PX;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, TEXTURE_PX, TEXTURE_PX);
  draw(g, TEXTURE_PX);
  const t = new Texture(app.graphicsDevice, { width: TEXTURE_PX, height: TEXTURE_PX, format: PIXELFORMAT_RGBA8, mipmaps: true, addressU: ADDRESS_REPEAT, addressV: ADDRESS_REPEAT, minFilter: FILTER_LINEAR_MIPMAP_LINEAR, magFilter: FILTER_LINEAR });
  t.setSource(c);
  return t;
}
const carpetDraw = (g: CanvasRenderingContext2D, s: number) => {
  // A soft diamond lattice with dots: reads as airline carpet from a distance, not as noise.
  g.fillStyle = '#dfe3f2';
  for (let y = 0; y < s; y += 16) for (let x = 0; x < s; x += 16) { const o = (y / 16) % 2 ? 8 : 0; g.beginPath(); g.arc(x + o + 4, y + 4, 2.2, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2;
  for (let k = -s; k < s * 2; k += 32) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + s, s); g.stroke(); g.beginPath(); g.moveTo(k, s); g.lineTo(k + s, 0); g.stroke(); }
};
const fabricDraw = (g: CanvasRenderingContext2D, s: number) => {
  for (let y = 0; y < s; y += 2) { g.fillStyle = `rgba(0,0,0,${y % 4 ? 0.05 : 0.09})`; g.fillRect(0, y, s, 1); }
  for (let x = 0; x < s; x += 2) { g.fillStyle = `rgba(255,255,255,${x % 4 ? 0.04 : 0.08})`; g.fillRect(x, 0, 1, s); }
};
const tileDraw = (g: CanvasRenderingContext2D, s: number) => {
  g.strokeStyle = 'rgba(60,70,90,0.28)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, s - 3, s - 3);
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1; g.strokeRect(4, 4, s - 8, s - 8);
};
const deckDraw = (g: CanvasRenderingContext2D, s: number) => {
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < s; y += 16) for (let x = 0; x < s; x += 16) { g.save(); g.translate(x + 8, y + 8); g.rotate(((x + y) / 16) % 2 ? Math.PI / 4 : -Math.PI / 4); g.fillRect(-5, -1.5, 10, 3); g.restore(); }
};

export interface CabinModels {
  /** Per part id: the material of a part that fades (null for the others). */
  fadeMaterials: (StandardMaterial | null)[];
  /** Window parts (by part id): the sky panel entity (its material is swapped when the window breaks). */
  windows: Map<number, Entity>;
}

type Batch = (e: Entity) => void;

/** Builds the cabin's models under `root`. `sky`: the windows' sky material; `batch`: puts a never-moving entity in the
 *  static batch. */
export function buildCabinModels(app: Application, root: Entity, cabin: Cabin, c: CabinConfig, sky: StandardMaterial, batch: Batch): CabinModels {
  const device = app.graphicsDevice;
  const carpetMap = patternTexture(app, carpetDraw), fabricMap = patternTexture(app, fabricDraw), tileMap = patternTexture(app, tileDraw), deckMap = patternTexture(app, deckDraw);
  const shared = vertexColorMaterial({ gloss: 0.32 }), carpet = vertexColorMaterial({ gloss: 0.08, map: carpetMap }), tile = vertexColorMaterial({ gloss: 0.45, map: tileMap });
  const deck = vertexColorMaterial({ gloss: 0.35, map: deckMap }), glow = vertexColorMaterial({ emissive: 1.1 });
  // The ceiling panels are lit from the coves beside them: a soft glow of their own so they never read as grey.
  const ceiling = vertexColorMaterial({ gloss: 0.2, emissive: CEIL.glow });
  const fadeMaterials: (StandardMaterial | null)[] = [], windows = new Map<number, Entity>();
  const add = (name: string, b: MeshBuilder, m: StandardMaterial, shadows: boolean, still: boolean) => {
    const e = new Entity(name);
    e.addComponent('render', { meshInstances: [new MeshInstance(b.build(device), m)], castShadows: shadows, receiveShadows: true });
    root.addChild(e);
    if (still) batch(e);
    return e;
  };
  // Which seats have a neighbour on their +x side (they share the armrest there).
  const seatAt = new Set(cabin.parts.filter((p) => p.kind === 'seat').map((p) => `${p.box.x0.toFixed(2)}/${p.box.z0.toFixed(2)}`));
  const neighbourRight = (p: CabinPart) => [0.04, 0.06].some((g) => seatAt.has(`${(p.box.x1 + g).toFixed(2)}/${p.box.z0.toFixed(2)}`));

  for (const p of cabin.parts) {
    const b = p.box, w = b.x1 - b.x0, h = b.y1 - b.y0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, cz = (b.z0 + b.z1) / 2;
    const m = new MeshBuilder();
    let mat: StandardMaterial = shared, shadows = false;
    switch (p.kind as PartKind) {
      case 'floor': {
        mat = carpet;
        m.at(cx, cy, cz).roundedBox(w, h, d, COL.carpet, { radius: 0.005, shade: 0, uvPerMeter: 2.2 });
        // The aisle runner (economy): a slightly raised strip of a warmer colour down the middle.
        const rw = c.aisleWidth - RUNNER_INSET * 2;
        m.at(0, b.y1 + FLOOR_LIFT, cz).roundedBox(rw, 0.006, d, COL.runner, { radius: 0.003, shade: 0, uvPerMeter: 2.2 });
        break;
      }
      case 'tile': mat = tile; m.at(cx, cy, cz).roundedBox(w, h, d, COL.tile, { radius: 0.005, shade: 0, uvPerMeter: 2.5 }); break;
      case 'deck': mat = deck; m.at(cx, cy, cz).roundedBox(w, h, d, COL.deck, { radius: 0.005, shade: 0, uvPerMeter: 3 }); break;
      case 'ceiling': {
        mat = ceiling;
        m.at(cx, cy, cz).roundedBox(w, h, d, COL.seam, { radius: 0.01, shade: 0 });
        // Panels with gaps between them, slightly lower than the ceiling, along the whole plane.
        const n = Math.max(1, Math.round(d / CEIL.panel)), len = d / n, inner = cabin.halfWidth - c.binDepth + 0.05;
        for (let i = 0; i < n; i++) m.at(0, b.y0 - CEIL.drop / 2, b.z0 + (i + 0.5) * len).roundedBox(inner * 2, CEIL.drop, len - CEIL.gap, COL.ceiling, { radius: 0.02, shade: 0.05, bulge: { axis: '-y', amount: 0.03 } });
        break;
      }
      case 'wall': {
        // Cream wall, darker toward the floor; a lower dado band.
        const side = Math.sign(cx);
        m.at(cx, cy, cz).roundedBox(w, h, d, COL.wall, { radius: 0.01, shade: 0.12 });
        m.at(cx - side * 0.012, 0.18, cz).roundedBox(w, 0.36, d - 0.02, COL.wallLow, { radius: 0.01, shade: 0.15 });
        break;
      }
      case 'bulkhead': case 'partition': {
        if (p.kind === 'partition') { mat = vertexColorMaterial({ gloss: 0.32 }); shadows = false; }
        m.at(cx, cy, cz).roundedBox(w, h, d, COL.bulkhead, { radius: Math.min(0.03, Math.min(w, d) / 3), shade: 0.15 });
        break;
      }
      case 'window': {
        // The sky panel keeps its own material (clouds go by, it breaks); the bezel and the blind around it are static.
        const sideX = Math.sign(cx), inward = -sideX, plane = cx + inward * 0.02;
        const sky0 = new MeshBuilder();
        if (Math.abs(cx) > 0.1) {
          sky0.place(cx, cy, cz, 0, 90, 0).roundedBox(d, h, 0.01, COL.white, { radius: Math.min(d, h) * 0.3, shade: 0, uvUnit: true });
          const e = add(`window-${p.id}`, sky0, sky, false, false);
          windows.set(p.id, e);
          const bez = new MeshBuilder();
          bez.place(plane, cy, cz, 0, 90, 0).frame(d + WIN.border * 2, h + WIN.border * 2, WIN.border + 0.01, WIN.depth, WIN.radius + 0.02, COL.bezel, { shade: 0.1 });
          // The blind: pulled a third of the way down, a small grip at its edge.
          const bh = h * WIN.blind;
          bez.place(cx + inward * 0.012, b.y1 - bh / 2, cz, 0, 90, 0).roundedBox(d - 0.01, bh, 0.008, COL.blind, { radius: 0.01, shade: 0.08 });
          bez.place(cx + inward * 0.02, b.y1 - bh + 0.01, cz, 0, 90, 0).roundedBox(0.08, 0.018, 0.016, COL.handle, { radius: 0.006, shade: 0 });
          add('window-bezel', bez, shared, false, true);
        } else {
          // Windshield.
          sky0.at(cx, cy, cz).roundedBox(w, h, d, COL.white, { radius: 0.12, shade: 0, uvUnit: true });
          windows.set(p.id, add(`window-${p.id}`, sky0, sky, false, false));
          const bez = new MeshBuilder();
          bez.at(cx, cy, b.z1 + 0.01).frame(w + 0.16, h + 0.16, 0.09, 0.05, 0.16, COL.console, { shade: 0.1 });
          add('windshield-frame', bez, shared, false, true);
        }
        fadeMaterials[p.id] = null;
        continue;
      }
      case 'seat': {
        mat = vertexColorMaterial({ gloss: 0.18, map: fabricMap }); shadows = true;
        const top = b.y1, cushionY = top - SEAT.cushion / 2;
        // Cushion (bulging up), its front lip rounded, the frame and legs underneath.
        m.at(cx, cushionY, cz).roundedBox(w, SEAT.cushion, d, COL.seat, { radius: 0.05, shade: 0.25, bulge: { axis: 'y', amount: SEAT.bulge }, uvPerMeter: 5 });
        m.at(cx, top - SEAT.cushion - 0.03, cz).roundedBox(w - 0.03, 0.06, d - 0.06, COL.frame, { radius: 0.015, shade: 0.2 });
        for (const lz of [b.z0 + 0.08, b.z1 - 0.06]) m.at(cx, (top - SEAT.cushion - 0.06) / 2, lz).roundedBox(SEAT.legs, top - SEAT.cushion - 0.06, SEAT.legs, COL.frame, { radius: 0.012, shade: 0.3 });
        // Armrests: one on the -x edge of every seat, one on the +x edge where no seat follows.
        const arm = (x: number) => {
          const y = top + ARM.h / 2 - 0.04, z = b.z1 - ARM.len / 2;
          m.at(x, y - ARM.pad / 2, z).roundedBox(ARM.w, ARM.h - ARM.pad, ARM.len, COL.arm, { radius: 0.018, shade: 0.3 });
          m.at(x, y + ARM.h / 2 - ARM.pad / 2, z - 0.01).roundedBox(ARM.w + 0.012, ARM.pad, ARM.len - 0.04, COL.armPad, { radius: 0.012, shade: 0.1 });
        };
        arm(b.x0 + ARM.w / 2 - 0.01);
        if (!neighbourRight(p)) arm(b.x1 - ARM.w / 2 + 0.01);
        break;
      }
      case 'seatBack': {
        mat = vertexColorMaterial({ gloss: 0.18, map: fabricMap }); shadows = true;
        const y0 = c.seatHeight - 0.05, y1 = b.y1 - SEAT.headrest, backH = y1 - y0;
        // The back cushion leans a little (its top further back): built straight and tilted about x.
        const tilt = -6;
        m.place(cx, y0 + backH / 2, cz, tilt, 0, 0).roundedBox(w, backH, SEAT.backT, COL.seat, { radius: 0.05, shade: 0.2, bulge: { axis: '-z', amount: SEAT.backBulge }, uvPerMeter: 5 });
        // Hard shell on the back with a tray table and a seat pocket.
        m.place(cx, y0 + backH / 2, cz + SEAT.backT / 2 + 0.012, tilt, 0, 0).roundedBox(w - 0.02, backH - 0.02, 0.025, COL.shell, { radius: 0.03, shade: 0.15 });
        m.place(cx, y0 + backH * 0.68, cz + SEAT.backT / 2 + 0.032, tilt, 0, 0).roundedBox(w * 0.78, backH * 0.34, 0.02, COL.tray, { radius: 0.025, shade: 0.1 });
        m.place(cx, y0 + backH * 0.22, cz + SEAT.backT / 2 + 0.03, tilt, 0, 0).roundedBox(w * 0.72, backH * 0.2, 0.025, COL.pocket, { radius: 0.02, shade: 0.1 });
        // Headrest with a white cloth cover on its front.
        const hz = cz + Math.sin((-tilt * Math.PI) / 180) * (backH + SEAT.headrest / 2) * 0.5;
        m.at(cx, y1 + SEAT.headrest / 2 - 0.01, hz).roundedBox(w - 0.06, SEAT.headrest, SEAT.backT * 1.05, COL.seatDark, { radius: 0.06, shade: 0.15, uvPerMeter: 5 });
        m.at(cx, y1 + SEAT.headrest / 2 - 0.01, hz - SEAT.backT * 0.53).roundedBox(w - 0.1, SEAT.cover, 0.012, COL.cover, { radius: 0.03, shade: 0.06 });
        break;
      }
      case 'bin': {
        mat = vertexColorMaterial({ gloss: 0.4 });
        m.at(cx, cy, cz).roundedBox(w, h, d, COL.bin, { radius: Math.min(0.025, h / 3, d / 3), shade: 0.1 });
        // Under the bin shelf: the passenger service units (a reading light pair and a call button per row).
        if (d > 1) {
          const side = Math.sign(cx), ux = side * (cabin.halfWidth - c.binDepth + PSU.d / 2 + 0.02);
          m.at(ux, b.y0 - PSU.h / 2, cz).roundedBox(PSU.d, PSU.h, d, COL.psu, { radius: 0.015, shade: 0.1 });
          for (const z of cabin.rowZ) for (const dx of [-0.06, 0.06]) m.at(ux + dx, b.y0 - PSU.h - 0.004, z + c.seatDepth / 2).cylinder(PSU.lamp, 0.012, COL.lamp, { sides: 10, shade: 0 });
          for (const z of cabin.rowZ) m.at(ux + side * 0.08, b.y0 - PSU.h - 0.003, z + c.seatDepth / 2 + 0.1).cylinder(0.025, 0.01, COL.call, { sides: 8, shade: 0 });
        }
        break;
      }
      case 'counter': case 'cabinet': {
        mat = vertexColorMaterial({ gloss: 0.55 });
        m.at(cx, cy, cz).roundedBox(w, h, d, COL.metal, { radius: 0.02, shade: 0.18 });
        // Drawer / locker fronts on the aisle side with handles.
        const side = Math.sign(cx), fx = side < 0 ? b.x1 : b.x0, rows = p.kind === 'counter' ? DRAWER.rows : 1;
        const cw = (d - DRAWER.gap) / DRAWER.cols, rh = (h - DRAWER.gap) / rows;
        for (let r = 0; r < rows; r++) for (let k = 0; k < DRAWER.cols; k++) {
          const z = b.z0 + DRAWER.gap / 2 + (k + 0.5) * cw, y = b.y0 + DRAWER.gap / 2 + (r + 0.5) * rh;
          m.place(fx - side * DRAWER.inset, y, z, 0, 90, 0).roundedBox(cw - DRAWER.gap, rh - DRAWER.gap, 0.02, COL.metalDark, { radius: 0.012, shade: 0.12 });
          m.place(fx - side * (DRAWER.inset + 0.016), y + rh * 0.25, z, 0, 90, 0).roundedBox(cw * 0.4, 0.022, 0.02, COL.handle, { radius: 0.008, shade: 0 });
        }
        if (p.kind === 'counter') m.at(cx, b.y1 + 0.012, cz).roundedBox(w + 0.02, 0.025, d + 0.02, COL.metalDark, { radius: 0.01, shade: 0 });
        break;
      }
      case 'console': {
        m.at(cx, cy, cz).roundedBox(w, h, d, COL.console, { radius: 0.05, shade: 0.25, bulge: { axis: 'z', amount: 0.03 } });
        // A sloped glare shield on top.
        m.place(cx, b.y1 + 0.05, b.z0 + d * 0.35, -18, 0, 0).roundedBox(w - 0.3, 0.08, d * 0.6, COL.console, { radius: 0.03, shade: 0.2 });
        break;
      }
      case 'toilet': {
        mat = vertexColorMaterial({ gloss: 0.7 });
        // Pedestal, bowl rim, seat and a tank at the back.
        m.at(cx, h * 0.3, cz + 0.02).roundedBox(w * 0.55, h * 0.6, d * 0.55, COL.porcelain, { radius: 0.06, shade: 0.25 });
        m.at(cx, h * 0.8, cz - 0.03).roundedBox(w * 0.95, h * 0.28, d * 0.85, COL.porcelain, { radius: 0.12, shade: 0.15 });
        m.at(cx, h - 0.01, cz - 0.03).roundedBox(w * 0.98, 0.03, d * 0.85, COL.white, { radius: 0.1, shade: 0 });
        m.at(cx, h + 0.15, b.z1 - 0.08).roundedBox(w * 0.9, 0.36, 0.14, COL.porcelain, { radius: 0.04, shade: 0.15 });
        break;
      }
      case 'sink': {
        mat = vertexColorMaterial({ gloss: 0.55 });
        m.at(cx, h * 0.45, cz).roundedBox(w, h * 0.9, d, COL.metal, { radius: 0.03, shade: 0.2 });
        m.at(cx, h - 0.02, cz).roundedBox(w + 0.02, 0.05, d + 0.02, COL.porcelain, { radius: 0.02, shade: 0 });
        m.at(cx, h + 0.006, cz).cylinder(Math.min(w, d) * 0.62, 0.02, COL.water, { shade: 0 });
        const side = Math.sign(cx);
        m.at(cx + side * (w / 2 - 0.05), h + 0.08, cz).cylinder(0.025, 0.14, COL.metalDark, { sides: 8 });
        break;
      }
      case 'mirror': {
        const side = Math.sign(cx);
        m.place(cx, cy, cz, 0, 90, 0).roundedBox(d, h, Math.max(0.01, w), COL.mirror, { radius: 0.04, shade: 0 });
        m.place(cx - side * 0.012, cy, cz, 0, 90, 0).frame(d + 0.05, h + 0.05, 0.03, 0.03, 0.06, COL.metal, { shade: 0.1 });
        mat = vertexColorMaterial({ gloss: 0.9 });
        break;
      }
      default: m.at(cx, cy, cz).roundedBox(w, h, d, COL.bulkhead);
    }
    if (p.fades && mat === shared) mat = vertexColorMaterial({ gloss: 0.32 });
    fadeMaterials[p.id] = p.fades ? mat : null;
    add(`${p.kind}-${p.id}`, m, mat, shadows, !p.fades);
  }
  // Light coves along both sides of the ceiling, nose to tail (warm glow), next to the bins.
  const coves = new MeshBuilder();
  for (const side of [-1, 1]) {
    const x = side * (cabin.halfWidth - c.binDepth + CEIL.cove / 2 + 0.03);
    coves.at(x, cabin.height - CEIL.coveDrop, (cabin.zMin + cabin.zMax) / 2).roundedBox(CEIL.cove, 0.02, cabin.zMax - cabin.zMin - 0.6, COL.cove, { radius: 0.008, shade: 0 });
  }
  add('light-coves', coves, glow, false, true);
  return { fadeMaterials, windows };
}
