import { describe, expect, it } from 'vitest';
import { KEY_ACTIONS, Stick, isMoveKey, moveAxes, newInput, resetInput, takeLook, takePress } from '../../src/sim/input';

describe('floating stick', () => {
  it('anchors where the finger lands and follows only that finger', () => {
    const s = new Stick(50, 0.1);
    expect(s.start(1, 100, 700)).toBe(true);
    expect(s.start(2, 50, 50)).toBe(false); // a second finger does not steal it
    s.update(2, 300, 700); expect(s.x).toBe(0);
    s.update(1, 150, 700); expect(s.x).toBeCloseTo(1); expect(s.y).toBeCloseTo(0);
    s.update(1, 100, 600); expect(s.y).toBeCloseTo(-1); // clamped to the radius
  });
  it('inside the dead zone it reads zero; lifting the finger resets', () => {
    const s = new Stick(50, 0.2);
    s.start(1, 0, 0); s.update(1, 5, 0); expect(s.x).toBe(0);
    s.update(1, 50, 0); s.release(2); expect(s.pointer).toBe(1);
    s.release(1); expect(s.pointer).toBe(null); expect(s.x).toBe(0);
  });
});

describe('keys and presses (PRD 6.2 PC)', () => {
  it('WASD and arrows move; diagonals are normalized; the stick wins while held', () => {
    const s = newInput(50, 0.1), out = { x: 0, y: 0 };
    s.keys.add('KeyW'); s.keys.add('KeyD');
    moveAxes(s, out); expect(Math.hypot(out.x, out.y)).toBeCloseTo(1); expect(out.y).toBeLessThan(0);
    s.keys.clear(); s.keys.add('ArrowLeft'); moveAxes(s, out); expect(out).toEqual({ x: -1, y: 0 });
    s.stick.start(1, 0, 0); s.stick.update(1, 0, 50); moveAxes(s, out); expect(out.x).toBe(0); expect(out.y).toBeCloseTo(1);
    expect(['KeyW', 'KeyA', 'KeyS', 'KeyD'].every(isMoveKey)).toBe(true);
  });
  it('Space jumps, E is the situation action, V switches the view', () => {
    expect(KEY_ACTIONS.Space).toBe('jump'); expect(KEY_ACTIONS.KeyE).toBe('situation'); expect(KEY_ACTIONS.KeyV).toBe('view');
  });
  it('a press is taken once', () => {
    const s = newInput(50, 0.1);
    s.presses.jump += 2;
    expect(takePress(s, 'jump')).toBe(true); expect(takePress(s, 'jump')).toBe(true); expect(takePress(s, 'jump')).toBe(false);
  });
  it('look drag is taken once per frame', () => {
    const s = newInput(50, 0.1), d = { dx: 0, dy: 0 };
    s.lookDx = 12; s.lookDy = -3;
    expect(takeLook(s, d)).toEqual({ dx: 12, dy: -3 }); expect(takeLook(s, d)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('input reset (finger lifted, blur, pagehide, hidden tab)', () => {
  it('releases the stick, the keys, the look drag and pending presses', () => {
    const s = newInput(50, 0.1), out = { x: 0, y: 0 };
    s.stick.start(3, 0, 0); s.stick.update(3, 40, 0); s.keys.add('KeyW'); s.lookPointer = 4; s.lookDx = 9; s.presses.view = 1; s.presses.jump = 2;
    resetInput(s);
    expect(s.stick.pointer).toBe(null); expect(s.keys.size).toBe(0); expect(s.lookPointer).toBe(null); expect(s.lookDx).toBe(0);
    expect(Object.values(s.presses).every((v) => v === 0)).toBe(true);
    expect(moveAxes(s, out)).toEqual({ x: 0, y: 0 });
  });
});
