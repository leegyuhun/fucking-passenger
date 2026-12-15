// First-play step guide card (AGENTS.md standard feature; reference implementation: Frontline Forge S24
// src/game/tutorial.ts). A small non-modal card (step n/N, title, a line, progress dots, "건너뛰기"; the game is not
// paused) walks a new player through PRD PART 3. Shown once per device and save channel (a localStorage flag, not save
// data). Presentation only: it reads counters (`TutorialSignals`) and changes nothing.
// S0 has only movement; the other counters stay 0 until their Sprint wires them (S1 throw, S3 bin/coffee, S4 combo).
import { TUTORIAL_STEPS, TUTORIAL_TEXT, TutorialFlow, type TutorialConfig } from '../sim/tutorial';

/** Counters only grow. */
export interface TutorialSignals { distanceWalked(): number; throws(): number; binsOpened(): number; slips(): number; bestCombo(): number }

/** active(): the guide is running (it wants the card slot); cover(on): another card holds the slot, so the guide card
 *  steps aside (its steps still count). */
export interface TutorialCard { update(dt: number): void; replay(): void; step(): string; skip(): void; active(): boolean; cover(on: boolean): void; dispose(): void }

export function installTutorialCard(doc: Document, cfg: TutorialConfig, signals: TutorialSignals, seen: boolean, remember: () => void): TutorialCard {
  let flow = new TutorialFlow(cfg), active = !seen, start = { walked: 0, throws: 0, bins: 0, slips: 0 };
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => { const e = doc.createElement(tag); e.className = cls; return e; };
  const card = el('section', ''); card.id = 'tutorial'; card.setAttribute('role', 'status'); card.hidden = true;
  const head = el('div', 'tutorial-head'), num = el('span', 'tutorial-step'), title = el('strong', 'tutorial-title');
  const skip = el('button', 'tutorial-skip'); skip.type = 'button'; skip.textContent = TUTORIAL_TEXT.skip;
  const text = el('p', 'tutorial-text'), dots = el('div', 'tutorial-dots');
  const dot = TUTORIAL_STEPS.map(() => { const d = doc.createElement('i'); dots.append(d); return d; });
  head.append(num, title, skip); card.append(head, text, dots);
  card.addEventListener('pointerdown', (e) => e.stopPropagation());
  doc.body.append(card);
  const snapshot = () => ({ walked: signals.distanceWalked(), throws: signals.throws(), bins: signals.binsOpened(), slips: signals.slips() });
  const end = () => { if (!active) return; active = false; remember(); card.hidden = true; };
  skip.addEventListener('click', () => { flow.skip(); end(); });
  let state = 'hidden';
  const paint = () => {
    if (flow.shown === -2) { end(); state = 'hidden'; return; }
    const closing = flow.shown === -1, i = flow.shown, s = closing ? null : TUTORIAL_STEPS[i];
    num.textContent = closing ? '' : `${i + 1}/${TUTORIAL_STEPS.length}`;
    title.textContent = closing ? TUTORIAL_TEXT.finishTitle : s!.title;
    text.textContent = closing ? TUTORIAL_TEXT.finish : flow.doneLeft > 0 ? `${s!.title} ${TUTORIAL_TEXT.done}` : s!.text;
    card.dataset.state = closing ? 'finish' : flow.doneLeft > 0 ? 'done' : 'step';
    for (let k = 0; k < dot.length; k++) dot[k].className = flow.progress.done[k] === 1 ? 'on' : k === i ? 'now' : '';
    state = closing ? 'finish' : s!.id;
  };
  if (active) { card.hidden = false; paint(); }
  return {
    update(dt) {
      if (!active) return;
      const p = flow.progress;
      if (signals.distanceWalked() - start.walked >= cfg.moveMeters) p.mark('move');
      if (signals.throws() > start.throws) p.mark('throw');
      if (signals.binsOpened() > start.bins) p.mark('bin');
      if (signals.slips() > start.slips) p.mark('coffee');
      if (signals.bestCombo() >= 3) p.mark('combo');
      if (flow.update(dt)) paint();
    },
    replay() { flow = new TutorialFlow(cfg); start = snapshot(); active = true; card.hidden = false; paint(); },
    step: () => (active ? state : 'hidden'),
    skip() { flow.skip(); end(); },
    active: () => active,
    cover(on) { card.classList.toggle('covered', on); },
    dispose() { card.remove(); },
  };
}
