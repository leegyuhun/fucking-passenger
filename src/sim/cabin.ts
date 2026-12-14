// S0 cabin layout: one economy section of the plane (a narrow aisle between rows of seats), generated from
// data/cabin.json. Pure: it returns boxes with flags; the game layer turns them into placeholder meshes.
// The nose is toward -z: z = 0 is the front bulkhead, the player starts near the rear facing forward.
import { box, type Box } from './geom';

export interface CabinConfig {
  aisleWidth: number; seatsPerSide: number; seatWidth: number; rows: number; seatPitch: number;
  seatDepth: number; seatHeight: number; backHeight: number; backThickness: number;
  cabinHeight: number; wallThickness: number; binHeight: number; binDepth: number;
  frontSpace: number; rearSpace: number; windowWidth: number; windowHeight: number; windowSill: number;
}

export type PartKind = 'floor' | 'ceiling' | 'wall' | 'bulkhead' | 'seat' | 'seatBack' | 'bin' | 'window';
/** solid: blocks the player; blocksCamera: the 3rd-person camera is pulled in front of it; fades: turns see-through
 *  when it hides the player from the camera. */
export interface CabinPart { id: number; kind: PartKind; box: Box; solid: boolean; blocksCamera: boolean; fades: boolean }

/** An overhead-bin door (one per row and side): a panel on the bin's aisle face, hinged at its top edge. side: -1 left,
 *  1 right; x: the aisle face; y0..y1 and z0..z1 its extent; box: the closed door as a solid (physics, throw arcs). */
export interface BinDoor { id: number; side: -1 | 1; row: number; x: number; y0: number; y1: number; z0: number; z1: number; box: Box }

/** Bin shelf and end-cap thickness, and half a closed door's thickness (m): structure only. */
export const BIN_SHELF_M = 0.04, BIN_DOOR_HALF_M = 0.015;

export interface Cabin {
  parts: CabinPart[];
  binDoors: BinDoor[];
  /** Top of the bin shelf (luggage stands on it). */
  binShelfY: number;
  solids: CabinPart[]; cameraBlockers: CabinPart[]; faders: CabinPart[];
  /** Spawn: in the aisle among the last rows, so the 3rd-person camera behind has room before the rear wall. */
  /** Inner half width (wall face at ±halfWidth), length (front bulkhead z = 0, rear bulkhead z = length), height. */
  halfWidth: number; length: number; height: number;
  spawn: { x: number; z: number; heading: number };
  /** z of each seat row's front edge. */
  rowZ: number[];
}

const FLAGS: Record<PartKind, [solid: boolean, blocksCamera: boolean, fades: boolean]> = {
  floor: [false, true, false], ceiling: [false, true, false], wall: [true, true, false], bulkhead: [true, true, false],
  seat: [true, false, true], seatBack: [true, false, true], bin: [true, false, true], window: [false, false, false],
};

export function buildCabin(c: CabinConfig): Cabin {
  const parts: CabinPart[] = [];
  const add = (kind: PartKind, b: Box) => { const [solid, blocksCamera, fades] = FLAGS[kind]; parts.push({ id: parts.length, kind, box: b, solid, blocksCamera, fades }); };
  const halfWidth = c.aisleWidth / 2 + c.seatsPerSide * c.seatWidth + 0.1;
  const length = c.frontSpace + c.rows * c.seatPitch + c.rearSpace, h = c.cabinHeight, t = c.wallThickness;
  add('floor', box(-halfWidth - t, -0.1, -t, halfWidth + t, 0, length + t));
  add('ceiling', box(-halfWidth - t, h, -t, halfWidth + t, h + 0.1, length + t));
  add('wall', box(-halfWidth - t, 0, -t, -halfWidth, h, length + t));
  add('wall', box(halfWidth, 0, -t, halfWidth + t, h, length + t));
  add('bulkhead', box(-halfWidth, 0, -t, halfWidth, h, 0));
  add('bulkhead', box(-halfWidth, 0, length, halfWidth, h, length + t));
  const rowZ: number[] = [];
  for (let r = 0; r < c.rows; r++) {
    const z = c.frontSpace + r * c.seatPitch; rowZ.push(z);
    for (const side of [-1, 1]) for (let k = 0; k < c.seatsPerSide; k++) {
      const inner = c.aisleWidth / 2 + k * c.seatWidth, outer = inner + c.seatWidth;
      const x0 = side < 0 ? -outer : inner, x1 = side < 0 ? -inner : outer;
      add('seat', box(x0 + 0.02, 0, z, x1 - 0.02, c.seatHeight, z + c.seatDepth));
      add('seatBack', box(x0 + 0.02, 0, z + c.seatDepth, x1 - 0.02, c.backHeight, z + c.seatDepth + c.backThickness));
    }
    // One window per row on each wall, at the seated eye line.
    const wz = z + c.seatDepth / 2;
    for (const side of [-1, 1]) {
      const x = side * halfWidth;
      add('window', box(Math.min(x, x - side * 0.02), c.windowSill, wz - c.windowWidth / 2, Math.max(x, x - side * 0.02), c.windowSill + c.windowHeight, wz + c.windowWidth / 2));
    }
  }
  // Overhead bins run the length of the seat rows on both sides: a shelf and two end caps (the cabin wall is the back,
  // the ceiling the top), closed toward the aisle by one door per row.
  const bz0 = c.frontSpace - 0.1, bz1 = c.frontSpace + c.rows * c.seatPitch, by = h - c.binHeight, binDoors: BinDoor[] = [];
  for (const side of [-1, 1] as const) {
    const xa = side * halfWidth, xb = side * (halfWidth - c.binDepth), x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
    add('bin', box(x0, by, bz0, x1, by + BIN_SHELF_M, bz1));
    add('bin', box(x0, by, bz0 - BIN_SHELF_M, x1, h, bz0));
    add('bin', box(x0, by, bz1, x1, h, bz1 + BIN_SHELF_M));
    for (let r = 0; r < c.rows; r++) {
      const z0 = r === 0 ? bz0 : rowZ[r], z1 = r === c.rows - 1 ? bz1 : rowZ[r + 1];
      binDoors.push({ id: binDoors.length, side, row: r, x: xb, y0: by, y1: h, z0, z1, box: box(xb - BIN_DOOR_HALF_M, by, z0, xb + BIN_DOOR_HALF_M, h, z1) });
    }
  }
  return {
    parts, binDoors, binShelfY: by + BIN_SHELF_M, solids: parts.filter((p) => p.solid), cameraBlockers: parts.filter((p) => p.blocksCamera), faders: parts.filter((p) => p.fades),
    halfWidth, length, height: h, spawn: { x: 0, z: length - c.rearSpace - 1, heading: 0 }, rowZ,
  };
}
