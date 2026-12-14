// S6 pure: the suppression gauge (rises with incidents and catches, sinks after a quiet spell, four stages), the round
// clock and its ends, the highlight picker, and chasers walking the plane to the player.
import { describe, expect, it } from 'vitest';
import { HighlightPicker, Round, Suppression } from '../../src/sim/suppression';
import { suppressionConfig as sc } from '../../src/data/suppression';
import { roundConfig as rc } from '../../src/data/round';
import { buildCabin } from '../../src/sim/cabin';
import { chase, NPC_NONE, placeNpcs, planeGeometry, updateNpc } from '../../src/sim/npc';
import { cabinConfig } from '../../src/data/cabin';
import { npcsConfig } from '../../src/data/npcs';
import { characterConfig as cc } from '../../src/data/character';

describe('suppression gauge', () => {
  it('rises by the data per incident and per catch, reaches its stages in order, and stops at 1', () => {
    const g = new Suppression(sc);
    g.add('knockOut'); expect(g.value).toBeCloseTo(sc.rise.knockOut);
    expect(g.stage()).toBe(-1);
    while (g.value < sc.stages[0].at) g.caught();
    expect(g.stage()).toBe(0);
    for (let i = 0; i < 100; i++) g.add('breach');
    expect(g.value).toBe(1); expect(g.full()).toBe(true); expect(g.stage()).toBe(3);
  });
  it('sinks only after quietSeconds without trouble', () => {
    const g = new Suppression(sc); g.add('tilt');
    const v = g.value;
    g.step(sc.quietSeconds * 0.9); expect(g.value).toBe(v);
    g.step(sc.quietSeconds * 0.2 + 1); expect(g.value).toBeLessThan(v);
  });
});

describe('round', () => {
  it('ends when the gauge is full, or when its time is up', () => {
    const a = new Round(rc);
    expect(a.step(1, false)).toBeNull();
    expect(a.step(0.1, true)).toBe('suppressed'); expect(a.step(1, true)).toBeNull();
    const b = new Round(rc);
    expect(b.step(rc.seconds - 1, false)).toBeNull(); expect(b.left()).toBeCloseTo(1);
    expect(b.step(1.5, false)).toBe('timeUp'); expect(b.left()).toBe(0);
  });
  it('keeps the best moments: a capture is due after the delay and replaces the weakest kept one', () => {
    const p = new HighlightPicker(rc.highlights), d = rc.highlights.captureDelaySeconds;
    p.scored(rc.highlights.minPoints / 2, 0); expect(p.due(d)).toBe(-1);   // too small
    const caps: number[] = [];
    for (let k = 0; k < rc.highlights.count + 1; k++) { const t = 10 * (k + 1); p.scored(rc.highlights.minPoints * (k + 1), t); expect(p.due(t)).toBe(-1); caps.push(p.due(t + d)); }
    expect(caps.slice(0, rc.highlights.count).sort()).toEqual([...Array(rc.highlights.count).keys()]);
    expect(caps[rc.highlights.count]).toBeGreaterThanOrEqual(0);   // the biggest replaced the smallest
    const order = p.order();
    expect(p.value[order[0]]).toBe(rc.highlights.minPoints * (rc.highlights.count + 1));
  });
});

describe('chasers', () => {
  const cabin = buildCabin(cabinConfig), g = planeGeometry(cabin, cabinConfig, 0.45);
  it('crew and security start at their posts, standing; a chaser walks from the galley into economy to the player', () => {
    const ns = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth), staff = ns.filter((n) => n.staff);
    expect(staff.length).toBe(npcsConfig.staff.length);
    for (const n of staff) { expect(n.type.stands).toBe(true); expect(n.type.chaseFrom).not.toBeNull(); }
    const sec = staff.find((n) => n.type.id === 'security')!;
    expect(sec.z).toBeLessThan(0);
    sec.chasing = true; sec.targetX = -1.2; sec.targetZ = cabin.rowZ[4] + 0.2;
    const heard = { level: 0, x: 0, z: 0 };
    for (let t = 0; t < 20; t += 1 / 30) expect(updateNpc(sec, 1 / 30, heard, 0, g, npcsConfig)).toBe(NPC_NONE);
    expect(Math.hypot(sec.x - sec.targetX, sec.z - sec.targetZ)).toBeLessThan(0.1);
  });
  it('a chaser that just caught someone waits out holdT', () => {
    const ns = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth), n = ns.find((x) => x.staff)!;
    n.chasing = true; n.targetX = 0; n.targetZ = 5; n.holdT = 1;
    const z0 = n.z;
    chase(n, 0.5, g, npcsConfig); expect(n.z).toBe(z0);
    chase(n, 0.6, g, npcsConfig); chase(n, 0.5, g, npcsConfig); expect(n.z).toBeGreaterThan(z0);
  });
});

describe('crew on their feet', () => {
  it('count as standing for pushes, lurches and slips even at their post', async () => {
    const { inSeat } = await import('../../src/sim/npc');
    const cabin = buildCabin(cabinConfig), ns = placeNpcs(cabin, cabinConfig, npcsConfig, cc.torso.depth);
    for (const n of ns) expect(inSeat(n)).toBe(!n.type.stands);
  });
});
