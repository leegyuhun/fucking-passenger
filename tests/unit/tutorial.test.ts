import { describe, expect, it } from 'vitest';
import { TUTORIAL_STEPS, TUTORIAL_TEXT, TutorialFlow, TutorialProgress } from '../../src/sim/tutorial';

const cfg = { moveMeters: 3, doneSeconds: 1, finishSeconds: 5 };

describe('first-play step guide (PRD PART 3)', () => {
  it('teaches the core loop in order: move → grab and throw → bin → coffee slip → 3 combo', () => {
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual(['move', 'throw', 'bin', 'coffee', 'combo']);
    for (const s of TUTORIAL_STEPS) expect(s.text.length).toBeGreaterThan(10);
    expect(TUTORIAL_TEXT.finish).toBe('이제 마음대로 해봐. 기장은 조종실에 있어.');
  });
  it('the current step is the first one not done; a later step done early counts when it comes up', () => {
    const p = new TutorialProgress();
    expect(p.current()).toBe(0);
    p.mark('bin'); expect(p.current()).toBe(0);
    p.mark('move'); p.mark('throw'); expect(p.current()).toBe(3);
    p.mark('coffee'); p.mark('combo'); expect(p.current()).toBe(-1);
  });
  it('nothing advances by time alone', () => {
    const f = new TutorialFlow(cfg);
    for (let i = 0; i < 100; i++) expect(f.update(1)).toBe(false);
    expect(f.shown).toBe(0);
  });
  it('a finished step shows "done" briefly, skips steps already done, then the closing card, then hides', () => {
    const f = new TutorialFlow(cfg);
    f.progress.mark('move'); f.progress.mark('bin');
    expect(f.update(0.1)).toBe(true); expect(f.doneLeft).toBeGreaterThan(0); expect(f.shown).toBe(0);
    expect(f.update(0.5)).toBe(false);
    expect(f.update(0.6)).toBe(true); expect(f.shown).toBe(1);
    f.progress.mark('throw'); f.update(0.1); f.update(1.1);
    expect(f.shown).toBe(3); // the bin step was already done
    f.progress.mark('coffee'); f.progress.mark('combo');
    f.update(0.1); f.update(1.1);
    expect(f.shown).toBe(-1); // the combo step was already done too: straight to the closing card
    f.update(4); expect(f.finished).toBe(false);
    f.update(1.1); expect(f.shown).toBe(-2); expect(f.finished).toBe(true);
  });
  it('skip ends it at once', () => {
    const f = new TutorialFlow(cfg);
    f.skip(); expect(f.shown).toBe(-2); expect(f.finished).toBe(true); expect(f.update(1)).toBe(false);
  });
});
