// Overhead bins (pure): one door per row and side (src/sim/cabin.ts BinDoor). "Open" swings the door up and tips the
// luggage out toward the aisle, so it falls on whoever sits below (rules: open + container). Numbers: data/bins.json.
import type { BinDoor } from './cabin';

export interface BinsConfig {
  /** Name and tags the rules and the situation button see. */
  name: string; tags: string[];
  /** Luggage tips out at outSpeed toward the aisle plus outUp upward (m/s). */
  outSpeed: number; outUp: number;
  /** The door swings up by openDeg in openSeconds. */
  openDeg: number; openSeconds: number;
  doorColor: string; handleColor: string;
}

/** True when (x, y, z) is inside the bin behind door d (above the shelf, between the door and the wall). */
export function insideBin(d: BinDoor, shelfY: number, x: number, y: number, z: number): boolean {
  return Math.sign(x) === d.side && Math.abs(x) >= Math.abs(d.x) - 0.02 && y >= shelfY && y <= d.y1 && z >= d.z0 && z <= d.z1;
}

/** Point the situation button measures to: the door's centre. */
export function doorCentre(d: BinDoor, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  out.x = d.x; out.y = (d.y0 + d.y1) / 2; out.z = (d.z0 + d.z1) / 2;
  return out;
}

/** Door swing angle (rad) after `t` seconds open (0 closed). */
export const doorAngle = (t: number, cfg: BinsConfig): number => Math.min(1, t / cfg.openSeconds) * cfg.openDeg * Math.PI / 180;
