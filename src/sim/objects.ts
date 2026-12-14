// Objects (pure): tags, object types and where they are placed in the economy section. Every object is data
// (data/tags.json, data/objects.json): a new grabbable / throwable / breakable thing is added there only (NFR-03).
// Sizes are full extents in metres; an object's origin is the centre of its collider.
import type { Cabin, CabinConfig, Zone } from './cabin';
import type { Vec3 } from './geom';

export interface TagInfo { id: string; name: string }
export interface TagsConfig { tags: TagInfo[] }

/** Engine primitives with unit size: box 1×1×1, cylinder and cone 1 across and 1 high, sphere 1 across. */
export type ShapeKind = 'box' | 'cylinder' | 'sphere' | 'cone';
export const SHAPE_KINDS: readonly ShapeKind[] = ['box', 'cylinder', 'sphere', 'cone'];

/** One coloured primitive. size: scale (full extents); at: offset from the owner's origin; rotDeg: Euler angles. */
export interface Part { shape: ShapeKind; size: Vec3; at: Vec3; rotDeg: Vec3; color: string }

/** A liquid container (tag `liquid`): how big a puddle it leaves (1 = a full coffee pot), the puddle colour, and the
 *  part that shows the liquid (hidden once it is empty; null when none shows). */
export interface LiquidSpec { amount: number; color: string; contentsPart: number | null }

/** How hard a thing flies when thrown and how it hits (tags `light` / `heavy`, otherwise normal). */
export type Weight = 'light' | 'normal' | 'heavy';
export const WEIGHTS: readonly Weight[] = ['light', 'normal', 'heavy'];

/** Pre-split pieces (PRD 12: no runtime mesh cutting). Each piece is also its own collider. `speed`: the change of
 *  velocity in one impact (m/s) that breaks the object: a hit, a throw into a wall, a fall from high enough. */
export interface BreakSpec { speed: number; pieces: Part[] }

export interface ObjectType {
  id: string; name: string; tags: string[]; mass: number;
  /** Physics shape: box uses size; cylinder and cone use size.x as the diameter and size.y as the height; sphere size.x. */
  collider: { shape: ShapeKind; size: Vec3 };
  parts: Part[];
  /** Present exactly when the type has the `breakable` tag. */
  break: BreakSpec | null;
  /** Present exactly when the type has the `liquid` tag. */
  liquid: LiquidSpec | null;
  /** A cage (S7): the animal type that comes out when it is released, and the parts that show it inside (hidden
   *  then). Present exactly when the type has the `cage` tag. */
  release: { animal: string; firstPart: number; lastPart: number } | null;
  /** Derived from the tags. */
  weight: Weight; loose: boolean;
}

/** Where an object starts: on a seat cushion, on the floor in front of that seat, in the aisle beside the row, or in
 *  the overhead bin above the row (seat index = position along the bin, front to back). */
export type Spot = 'seat' | 'floor' | 'aisle' | 'bin';
export const SPOTS: readonly Spot[] = ['seat', 'floor', 'aisle', 'bin'];
export type Side = 'left' | 'right';
export interface Placement { type: string; row: number; side: Side; seat: number; spot: Spot; yawDeg: number }

/** A placement outside the seat rows (S5): zone, x across the plane, z from the zone's front, y the top of what it
 *  stands on (floor 0, a counter, the console, another suitcase). */
export interface ZonePlacement { type: string; zone: Zone; x: number; z: number; y: number; yawDeg: number }

export interface ObjectsConfig { types: Record<string, ObjectType>; placements: Placement[]; zonePlacements: ZonePlacement[] }

export interface PlacedObject { id: number; type: ObjectType; x: number; y: number; z: number; yaw: number }

export function weightOf(tags: readonly string[]): Weight {
  return tags.includes('heavy') ? 'heavy' : tags.includes('light') ? 'light' : 'normal';
}

/** Half the collider's height: how far its origin sits above what it rests on. */
export function halfHeight(t: ObjectType): number {
  return t.collider.shape === 'sphere' ? t.collider.size.x / 2 : t.collider.size.y / 2;
}

/** The largest half extent of the collider: how far the thing reaches from its centre in any direction it can tumble
 *  to (roughly). The throw-arc preview keeps this clearance from walls and seats, so the arc stops where the thing
 *  itself would hit, not where its centre would. */
export function reachRadius(t: ObjectType): number {
  const s = t.collider.size;
  return t.collider.shape === 'sphere' ? s.x / 2 : Math.max(s.x, s.y, s.z) / 2;
}

/** World positions for the placements (seat index 0 is the aisle seat), then the zone placements. */
export function placeObjects(cabin: Cabin, c: CabinConfig, cfg: ObjectsConfig): PlacedObject[] {
  const gap = c.seatPitch - c.seatDepth - c.backThickness;
  const zoned = cfg.zonePlacements.map((p, k): PlacedObject => {
    const type = cfg.types[p.type];
    return { id: cfg.placements.length + k, type, x: p.x, y: p.y + halfHeight(type) + 0.01, z: cabin.zones[p.zone][0] + p.z, yaw: p.yawDeg * Math.PI / 180 };
  });
  return cfg.placements.map((p, id): PlacedObject => {
    const type = cfg.types[p.type], s = p.side === 'left' ? -1 : 1, zMid = cabin.rowZ[p.row] + c.seatDepth / 2;
    const seatX = s * (c.aisleWidth / 2 + (p.seat + 0.5) * c.seatWidth), lift = halfHeight(type) + 0.01;
    const yaw = p.yawDeg * Math.PI / 180;
    if (p.spot === 'seat') return { id, type, x: seatX, y: c.seatHeight + lift, z: zMid, yaw };
    if (p.spot === 'bin') {
      return { id, type, x: s * (cabin.halfWidth - c.binDepth / 2), y: cabin.binShelfY + lift, z: cabin.rowZ[p.row] + (p.seat + 0.5) * c.seatPitch / c.seatsPerSide, yaw };
    }
    if (p.spot === 'floor') return { id, type, x: seatX, y: lift, z: cabin.rowZ[p.row] - gap / 2, yaw };
    return { id, type, x: s * c.aisleWidth / 4, y: lift, z: zMid, yaw };
  }).concat(zoned);
}
