// The plane's inside (S0 economy section, S5 the whole plane), generated from data/cabin.json. Pure: it returns boxes
// with flags; the game layer turns them into meshes. The nose is toward -z. Front to back: cockpit, galley, economy
// (z = 0 is its front partition, z = length its rear), toilets, cargo hold. The player starts in economy, facing forward.
import { box, type Box } from './geom';

// How far an exit door's handle sits in from the wall (m).
const EXIT_IN = 0.08;
// The player starts this far in front of the rear space (m), in the aisle by the last rows.
const SPAWN_IN = 1;
export interface CabinConfig {
  aisleWidth: number; seatsPerSide: number; seatWidth: number; rows: number; seatPitch: number;
  seatDepth: number; seatHeight: number; backHeight: number; backThickness: number;
  cabinHeight: number; wallThickness: number; binHeight: number; binDepth: number;
  frontSpace: number; rearSpace: number; windowWidth: number; windowHeight: number; windowSill: number;
  /** S5 zones: the opening between zones, door height; galley, cockpit, toilets and cargo hold sizes. */
  passWidth: number; doorHeight: number;
  galleyLength: number; counterDepth: number; counterHeight: number;
  cockpitLength: number; cockpitDoorWidth: number; consoleDepth: number; consoleHeight: number; pilotSeatX: number;
  toiletLength: number; toiletDoorWidth: number;
  cargoLength: number; cargoDoorWidth: number;
  /** The emergency exits (S7): a door in each wall at the front of this economy row. */
  exitRow: number;
}

export type Zone = 'cockpit' | 'galley' | 'economy' | 'toilets' | 'cargo';
export const ZONES: readonly Zone[] = ['cockpit', 'galley', 'economy', 'toilets', 'cargo'];

/** Things in the plane that are not loose objects but can be acted on (situation verbs, by their tags from
 *  data/fixtures.json): the yokes and the autopilot in the cockpit, the cabin windows. part: the cabin part that
 *  shows it (windows), else -1. */
export type FixtureKind = 'yoke' | 'autopilot' | 'window' | 'exit';
export const FIXTURE_KINDS: readonly FixtureKind[] = ['yoke', 'autopilot', 'window', 'exit'];
export interface Fixture { id: number; kind: FixtureKind; x: number; y: number; z: number; part: number }

export type PartKind = 'floor' | 'ceiling' | 'wall' | 'bulkhead' | 'seat' | 'seatBack' | 'bin' | 'window'
  | 'tile' | 'deck' | 'partition' | 'counter' | 'cabinet' | 'console' | 'toilet' | 'sink' | 'mirror';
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
  /** The whole plane inside, nose to tail (S5), and each zone's z extent. */
  zMin: number; zMax: number; zones: Record<Zone, [number, number]>;
  fixtures: Fixture[];
  /** Pilot seats (cockpit), left then right: hip point x, z, cushion top. */
  pilotSeats: { x: number; z: number; cushion: number; frontZ: number }[];
}

/** Partition and thin wall thickness (m): structure only. */
export const PARTITION_M = 0.08;

const FLAGS: Record<PartKind, [solid: boolean, blocksCamera: boolean, fades: boolean]> = {
  floor: [false, true, false], ceiling: [false, true, false], wall: [true, true, false], bulkhead: [true, true, false],
  seat: [true, false, true], seatBack: [true, false, true], bin: [true, false, true], window: [false, false, false],
  tile: [false, true, false], deck: [false, true, false], partition: [true, false, true], counter: [true, false, true],
  cabinet: [true, false, true], console: [true, true, false], toilet: [true, false, true], sink: [true, false, true], mirror: [false, false, false],
};

// Small structural sizes (m): galley counters stop short of the partitions; toilet bowl and sink; the mirror; the
// windshield's frame; how far the yoke and the autopilot sit from the console's back edge; legroom in the cockpit.
const COUNTER_GAP = 0.15, BOWL = { w: 0.42, d: 0.55, h: 0.42 }, SINK = { w: 0.4, d: 0.36, h: 0.85 }, MIRROR = { w: 0.42, h: 0.5, y: 1.25 };
const SHIELD_FRAME = 0.3, YOKE_UP = 0.12, YOKE_BACK = 0.08, AUTOPILOT_IN = 0.15, COCKPIT_LEGROOM = 0.5, CABINET_Y = 1.65;

export function buildCabin(c: CabinConfig): Cabin {
  const parts: CabinPart[] = [];
  const add = (kind: PartKind, b: Box) => { const [solid, blocksCamera, fades] = FLAGS[kind]; parts.push({ id: parts.length, kind, box: b, solid, blocksCamera, fades }); };
  const halfWidth = c.aisleWidth / 2 + c.seatsPerSide * c.seatWidth + 0.1;
  const length = c.frontSpace + c.rows * c.seatPitch + c.rearSpace, h = c.cabinHeight, t = c.wallThickness;
  const zones: Record<Zone, [number, number]> = {
    cockpit: [-c.galleyLength - c.cockpitLength, -c.galleyLength], galley: [-c.galleyLength, 0], economy: [0, length],
    toilets: [length, length + c.toiletLength], cargo: [length + c.toiletLength, length + c.toiletLength + c.cargoLength],
  };
  const zMin = zones.cockpit[0], zMax = zones.cargo[1];
  const floorKind: Record<Zone, PartKind> = { cockpit: 'tile', galley: 'tile', economy: 'floor', toilets: 'tile', cargo: 'deck' };
  for (const z of ZONES) add(floorKind[z], box(-halfWidth - t, -0.1, zones[z][0] - (z === 'cockpit' ? t : 0), halfWidth + t, 0, zones[z][1] + (z === 'cargo' ? t : 0)));
  add('ceiling', box(-halfWidth - t, h, zMin - t, halfWidth + t, h + 0.1, zMax + t));
  add('wall', box(-halfWidth - t, 0, zMin - t, -halfWidth, h, zMax + t));
  add('wall', box(halfWidth, 0, zMin - t, halfWidth + t, h, zMax + t));
  add('bulkhead', box(-halfWidth, 0, zMin - t, halfWidth, h, zMin));
  add('bulkhead', box(-halfWidth, 0, zMax, halfWidth, h, zMax + t));
  // Partitions between zones: a wall on each side of a door, and a lintel above it.
  const partition = (z: number, doorHalf: number) => {
    const z0 = z - PARTITION_M / 2, z1 = z + PARTITION_M / 2;
    add('bulkhead', box(-halfWidth, 0, z0, -doorHalf, h, z1));
    add('bulkhead', box(doorHalf, 0, z0, halfWidth, h, z1));
    add('bulkhead', box(-doorHalf, c.doorHeight, z0, doorHalf, h, z1));
  };
  partition(zones.cockpit[1], c.cockpitDoorWidth / 2);
  partition(0, c.passWidth / 2);
  partition(length, c.passWidth / 2);
  partition(zones.cargo[0], c.cargoDoorWidth / 2);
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
  // Galley: counters along both walls with cabinets above.
  for (const side of [-1, 1]) {
    const xa = side * halfWidth, xb = side * (halfWidth - c.counterDepth), x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
    add('counter', box(x0, 0, zones.galley[0] + COUNTER_GAP, x1, c.counterHeight, zones.galley[1] - COUNTER_GAP));
    add('cabinet', box(x0, CABINET_Y, zones.galley[0] + COUNTER_GAP, x1, h, zones.galley[1] - COUNTER_GAP));
  }
  // Cockpit: the console across the nose under the windshield, two pilot seats, yokes and the autopilot.
  const fixtures: Fixture[] = [];
  const fix = (kind: FixtureKind, x: number, y: number, z: number, part = -1) => fixtures.push({ id: fixtures.length, kind, x, y, z, part });
  const consoleZ = zMin + c.consoleDepth;
  add('console', box(-halfWidth, 0, zMin, halfWidth, c.consoleHeight, consoleZ));
  add('window', box(-halfWidth + SHIELD_FRAME, c.consoleHeight + 0.15, zMin, halfWidth - SHIELD_FRAME, h - 0.25, zMin + 0.02));
  const pilotSeats: Cabin['pilotSeats'] = [];
  for (const side of [-1, 1]) {
    const x = side * c.pilotSeatX, z0 = consoleZ + COCKPIT_LEGROOM, hw = c.seatWidth / 2 + 0.03;
    add('seat', box(x - hw, 0, z0, x + hw, c.seatHeight, z0 + c.seatDepth));
    add('seatBack', box(x - hw, 0, z0 + c.seatDepth, x + hw, c.backHeight, z0 + c.seatDepth + c.backThickness));
    pilotSeats.push({ x, z: z0 + c.seatDepth, cushion: c.seatHeight, frontZ: consoleZ + COCKPIT_LEGROOM / 2 });
    fix('yoke', x, c.consoleHeight + YOKE_UP, consoleZ + YOKE_BACK);
  }
  fix('autopilot', 0, c.consoleHeight, consoleZ - AUTOPILOT_IN);
  // Toilets: a cubicle on each side behind economy, its door facing the passage; a bowl at the back, a sink and a
  // mirror on the outer wall.
  const passHalf = c.passWidth / 2, [tz0, tz1] = zones.toilets, tm = (tz0 + tz1) / 2, dh = c.toiletDoorWidth / 2;
  for (const side of [-1, 1]) {
    const xi = side * passHalf, xw = side * (passHalf + PARTITION_M), x0 = Math.min(xi, xw), x1 = Math.max(xi, xw);
    add('partition', box(x0, 0, tz0, x1, h, tm - dh));
    add('partition', box(x0, 0, tm + dh, x1, h, tz1));
    add('partition', box(x0, c.doorHeight, tm - dh, x1, h, tm + dh));
    const xo = side * halfWidth, bx = side * (halfWidth - BOWL.w / 2 - 0.05);
    add('toilet', box(bx - BOWL.w / 2, 0, tz1 - PARTITION_M / 2 - BOWL.d, bx + BOWL.w / 2, BOWL.h, tz1 - PARTITION_M / 2));
    const sx0 = Math.min(xo, xo - side * SINK.d), sx1 = Math.max(xo, xo - side * SINK.d);
    add('sink', box(sx0, 0, tz0 + PARTITION_M / 2 + 0.05, sx1, SINK.h, tz0 + PARTITION_M / 2 + 0.05 + SINK.w));
    const mx0 = Math.min(xo, xo - side * 0.02), mx1 = Math.max(xo, xo - side * 0.02), mz = tz0 + PARTITION_M / 2 + 0.05 + SINK.w / 2;
    add('mirror', box(mx0, MIRROR.y, mz - MIRROR.w / 2, mx1, MIRROR.y + MIRROR.h, mz + MIRROR.w / 2));
  }
  // Emergency exits (S7): a door in each wall at the front of the exit row, its handle at hand height.
  for (const side of [-1, 1]) fix('exit', side * (halfWidth - EXIT_IN), c.doorHeight / 2, rowZ[c.exitRow]);
  for (const p of parts) if (p.kind === 'window' && p.box.z0 > 0) fix('window', (p.box.x0 + p.box.x1) / 2, (p.box.y0 + p.box.y1) / 2, (p.box.z0 + p.box.z1) / 2, p.id);
  return {
    zMin, zMax, zones, fixtures, pilotSeats,
    parts, binDoors, binShelfY: by + BIN_SHELF_M, solids: parts.filter((p) => p.solid), cameraBlockers: parts.filter((p) => p.blocksCamera), faders: parts.filter((p) => p.fades),
    halfWidth, length, height: h, spawn: { x: 0, z: length - c.rearSpace - SPAWN_IN, heading: 0 }, rowZ,
  };
}
