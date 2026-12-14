// S4 pure: the chaos score (points × indirect × combo), the combo timer, and the replay ring buffer.
import { describe, expect, it } from 'vitest';
import { Score, type Scored } from '../../src/sim/scoring';
import { ReplayBuffer, type Track } from '../../src/sim/replay';
import { scoringConfig as cfg } from '../../src/data/scoring';

const out = (): Scored => ({ points: 0, combo: 0, comboMultiplier: 1, indirectMultiplier: 1, depth: 1 });

describe('chaos score', () => {
  it('a lone incident scores its points; a second one inside the combo window counts as combo 2', () => {
    const s = new Score(cfg), o = out();
    s.add('knockOut', 1, o);
    expect(o.points).toBe(cfg.events.knockOut.points); expect(o.combo).toBe(1);
    s.step(cfg.comboSeconds / 2);
    s.add('break', 1, o);
    expect(o.combo).toBe(2);
    s.step(cfg.comboSeconds + 0.01);
    expect(s.combo).toBe(0);
    s.add('break', 1, o);
    expect(o.combo).toBe(1);
    expect(s.bestCombo).toBe(2);
  });
  it('the combo multiplier climbs ×1 → ×2 → ×3 → ×5 at the data thresholds (PRD 5)', () => {
    const s = new Score(cfg), o = out(), seen: number[] = [];
    for (let i = 0; i < 12; i++) { s.add('break', 1, o); seen.push(o.comboMultiplier); s.step(0.1); }
    expect([...new Set(seen)]).toEqual(cfg.comboLevels.map((l) => l.multiplier));
    for (const l of cfg.comboLevels) expect(seen[l.at - 1]).toBe(l.multiplier);
  });
  it('indirect damage multiplies by chain depth; deeper than the table uses its last value', () => {
    const s = new Score(cfg), o = out();
    s.add('knockOut', 2, o);
    expect(o.indirectMultiplier).toBe(cfg.indirect[1]);
    expect(o.points).toBe(cfg.events.knockOut.points * cfg.indirect[1]);
    s.step(cfg.comboSeconds + 1);
    s.add('knockOut', 99, o);
    expect(o.indirectMultiplier).toBe(cfg.indirect[cfg.indirect.length - 1]);
    expect(s.deepest).toBe(99);
    expect(s.total).toBe(cfg.events.knockOut.points * (cfg.indirect[1] + cfg.indirect[cfg.indirect.length - 1]));
  });
});

describe('replay buffer', () => {
  const pos = new Float32Array(3), rot = new Float32Array(4), flag = new Uint8Array(1), ref: unknown[] = [null];
  const tracks: Track[] = [{ kind: 'vec', src: pos }, { kind: 'quat', src: rot }, { kind: 'byte', src: flag }, { kind: 'ref', src: ref }];
  const outs = [new Float32Array(3), new Float32Array(4), new Uint8Array(1), [null] as unknown[]];
  it('samples at its rate, keeps only the last seconds, and interpolates positions and rotations', () => {
    const b = new ReplayBuffer(1, 10, tracks), A = { a: 1 }, B = { b: 2 };
    for (let i = 0; i <= 30; i++) {
      const t = i / 20;   // 20 Hz calls, 10 Hz samples
      pos[0] = t; rot.set([0, Math.sin(t / 2), 0, Math.cos(t / 2)]); flag[0] = i; ref[0] = t < 1.2 ? A : B;
      b.record(t);
    }
    expect(b.size).toBe(b.capacity);
    expect(b.newest).toBeCloseTo(1.5); expect(b.oldest).toBeCloseTo(0.5);
    b.read(1.15, outs);
    expect((outs[0] as Float32Array)[0]).toBeCloseTo(1.15, 5);
    const q = outs[1] as Float32Array;
    expect(Math.hypot(q[0], q[1], q[2], q[3])).toBeCloseTo(1, 5);
    expect(2 * Math.atan2(q[1], q[3])).toBeCloseTo(1.15, 2);
    expect((outs[3] as unknown[])[0]).toBe(A);
    b.read(0, outs);
    expect((outs[0] as Float32Array)[0]).toBeCloseTo(0.5, 5);
    b.clear(); expect(b.size).toBe(0); expect(b.read(1, outs)).toBe(false);
  });
});
