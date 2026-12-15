import { describe, expect, it } from 'vitest';
import { BUTTON_IDS, controlLayout, inRect, overlaps } from '../../src/sim/layout';
import { controlsConfig as cfg } from '../../src/data/controls';

const noSafe = { top: 0, right: 0, bottom: 0, left: 0 };
const notch = { top: 47, right: 0, bottom: 34, left: 0 };
const notchSide = { top: 0, right: 47, bottom: 21, left: 47 };
const SCREENS: [string, number, number, typeof noSafe][] = [
  ['phone portrait', 390, 844, notch], ['small portrait', 360, 640, noSafe], ['phone landscape', 844, 390, notchSide],
  ['small landscape', 640, 360, noSafe], ['tablet portrait', 820, 1180, noSafe], ['desktop', 1280, 720, noSafe],
];

describe('control layout (PRD 6.2)', () => {
  for (const [name, w, h, safe] of SCREENS) {
    it(`${name} ${w}×${h}: every button ≥ 44 px, on screen inside the safe area, none overlapping`, () => {
      const l = controlLayout(w, h, safe, cfg);
      for (const id of BUTTON_IDS) {
        const r = l.buttons[id];
        expect(r.w, id).toBeGreaterThanOrEqual(44); expect(r.h, id).toBeGreaterThanOrEqual(44);
        expect(r.x, id).toBeGreaterThanOrEqual(safe.left); expect(r.y, id).toBeGreaterThanOrEqual(safe.top);
        expect(r.x + r.w, id).toBeLessThanOrEqual(w - safe.right); expect(r.y + r.h, id).toBeLessThanOrEqual(h - safe.bottom);
      }
      for (let i = 0; i < BUTTON_IDS.length; i++) for (let j = i + 1; j < BUTTON_IDS.length; j++) expect(overlaps(l.buttons[BUTTON_IDS[i]], l.buttons[BUTTON_IDS[j]]), `${BUTTON_IDS[i]} × ${BUTTON_IDS[j]}`).toBe(false);
    });
    it(`${name}: the stick zone and the look zone stay clear of the action buttons and of each other`, () => {
      const l = controlLayout(w, h, safe, cfg);
      for (const id of ['situation', 'grab', 'hit', 'jump'] as const) expect(overlaps(l.stickZone, l.buttons[id]), id).toBe(false);
      expect(overlaps(l.stickZone, l.lookZone)).toBe(false);
      expect(l.stickZone.w).toBeGreaterThan(100); expect(l.lookZone.h).toBeGreaterThan(80);
    });
  }
  it('portrait: one-handed — stick bottom-left, buttons bottom-right, look by dragging the upper screen', () => {
    const l = controlLayout(390, 844, notch, cfg);
    expect(l.orientation).toBe('portrait');
    expect(inRect(l.stickZone, 60, 760)).toBe(true);
    expect(l.buttons.situation.x).toBeGreaterThan(390 / 2); expect(l.buttons.situation.y).toBeGreaterThan(844 * 0.7);
    expect(inRect(l.lookZone, 195, 250)).toBe(true);
    expect(l.buttons.situation.w).toBeGreaterThan(l.buttons.jump.w); // the situation button is the big one
  });
  it('landscape: two-handed — stick left, cluster bottom-right, look on the rest of the right side; view and settings top-right', () => {
    const l = controlLayout(844, 390, notchSide, cfg);
    expect(l.orientation).toBe('landscape');
    expect(inRect(l.stickZone, 120, 300)).toBe(true);
    expect(inRect(l.lookZone, 600, 150)).toBe(true);
    expect(l.buttons.settings.x).toBeGreaterThan(844 * 0.7); expect(l.buttons.settings.y).toBeLessThan(80);
    expect(l.buttons.view.x).toBeGreaterThan(844 * 0.6);
  });
  it('turning the screen only changes the layout (same buttons, new places)', () => {
    const a = controlLayout(390, 844, noSafe, cfg), b = controlLayout(844, 390, noSafe, cfg);
    expect(Object.keys(a.buttons)).toEqual(Object.keys(b.buttons));
    expect(a.buttons.situation).not.toEqual(b.buttons.situation);
  });
});

describe('bottom room (S9)', () => {
  it('without a reported safe-area inset the bottom row still keeps minBottomInsetPx + edgePx under it', () => {
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const l = controlLayout(w, h, noSafe, cfg);
      for (const id of ['situation', 'jump'] as const) expect(l.buttons[id].y + l.buttons[id].h).toBeLessThanOrEqual(h - cfg.minBottomInsetPx - cfg.edgePx + 1e-9);
    }
  });
  it('a larger reported inset wins over the minimum', () => {
    const l = controlLayout(390, 844, notch, cfg);
    expect(l.buttons.jump.y + l.buttons.jump.h).toBeLessThanOrEqual(844 - notch.bottom - cfg.edgePx + 1e-9);
  });
});
