import { describe, expect, it } from 'vitest';
import { buildCabin } from '../../src/sim/cabin';
import { halfHeight, placeObjects, weightOf } from '../../src/sim/objects';
import { cabinConfig as c } from '../../src/data/cabin';
import { objectsConfig } from '../../src/data/objects';
import { validateObjects } from '../../src/data/objects';
import raw from '../../data/objects.json';

const cabin = buildCabin(c);
const clone = () => JSON.parse(JSON.stringify(raw));

describe('objects', () => {
  it('weight comes from the tags', () => {
    expect(weightOf(['loose', 'heavy'])).toBe('heavy'); expect(weightOf(['light'])).toBe('light'); expect(weightOf(['loose'])).toBe('normal');
  });
  it('placements land on the seat cushion, on the floor in front of the seat, or in the aisle', () => {
    const cfg = { types: objectsConfig.types, placements: [
      { type: 'bottle', row: 2, side: 'left' as const, seat: 0, spot: 'seat' as const, yawDeg: 0 },
      { type: 'bottle', row: 2, side: 'right' as const, seat: 2, spot: 'floor' as const, yawDeg: 0 },
      { type: 'bottle', row: 2, side: 'right' as const, seat: 0, spot: 'aisle' as const, yawDeg: 90 },
    ], zonePlacements: [] };
    const [seat, floor, aisle] = placeObjects(cabin, c, cfg), h = halfHeight(objectsConfig.types.bottle);
    expect(seat.x).toBeCloseTo(-(c.aisleWidth / 2 + c.seatWidth / 2)); expect(seat.y).toBeCloseTo(c.seatHeight + h + 0.01);
    expect(seat.z).toBeGreaterThan(cabin.rowZ[2]); expect(seat.z).toBeLessThan(cabin.rowZ[2] + c.seatDepth);
    expect(floor.x).toBeCloseTo(c.aisleWidth / 2 + 2.5 * c.seatWidth); expect(floor.y).toBeCloseTo(h + 0.01); expect(floor.z).toBeLessThan(cabin.rowZ[2]);
    expect(Math.abs(aisle.x)).toBeLessThan(c.aisleWidth / 2); expect(aisle.yaw).toBeCloseTo(Math.PI / 2);
  });
  it('the shipped placements give an object within reach of the spawn (PRD 1.3: something within 3 seconds)', () => {
    const near = placeObjects(cabin, c, objectsConfig).some((o) => Math.hypot(o.x - cabin.spawn.x, o.z - cabin.spawn.z) < 1);
    expect(near).toBe(true);
  });
  it('the loader refuses unknown tags, missing pieces, bad colours and placements outside the cabin', () => {
    let d = clone(); d.types.pillow.tags = ['loose', 'sticky'];
    expect(() => validateObjects(d)).toThrow(/unknown tag sticky/);
    d = clone(); d.types.pillow.tags = ['loose', 'heavy', 'light'];
    expect(() => validateObjects(d)).toThrow(/heavy and light/);
    d = clone(); d.types.bottle.break = null;
    expect(() => validateObjects(d)).toThrow(/exactly when the type is breakable/);
    d = clone(); d.types.pillow.parts[0].color = 'blue';
    expect(() => validateObjects(d)).toThrow(/color/);
    d = clone(); d.placements[0].row = c.rows;
    expect(() => validateObjects(d)).toThrow(/row/);
    d = clone(); d.placements[0].type = 'piano';
    expect(() => validateObjects(d)).toThrow(/unknown object type piano/);
    d = clone(); d.types.pillow.parts[0].extra = 1;
    expect(() => validateObjects(d)).toThrow(/unknown field/);
  });
});
