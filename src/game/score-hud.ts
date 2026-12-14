// Score on screen (PRD 5, S4 art): the chaos score pill top left with the running combo and its multiplier, score
// pop-ups that rise from where an incident happened (a fixed DOM pool, NFR-02), and the replay presentation (letterbox
// bars and a "리플레이" tag). Positions of pop-ups come from the caller (world point projected to the screen).
import type { ScoringConfig } from '../sim/scoring';

export const SCORE_TEXT = Object.freeze({
  combo: (n: number, m: number) => `${n}콤보 ×${m}`,
  replay: '리플레이',
  points: (p: number) => `+${p.toLocaleString('ko-KR')}`,
});

export interface ScoreHud {
  setScore(total: number): void;
  /** Running combo (0 = none) and how much of its time is left (0..1). */
  setCombo(n: number, multiplier: number, left: number): void;
  /** A pop-up at screen point (x, y): points, label, and an optional second line (indirect damage). */
  popup(x: number, y: number, points: number, label: string, extra: string, big: boolean): void;
  setReplay(on: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

export function installScoreHud(doc: Document, cfg: ScoringConfig): ScoreHud {
  const el = (tag: string, id: string, cls = '') => { const e = doc.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; return e; };
  const root = el('div', 'score-hud');
  const pill = el('div', 'score'), total = el('strong', ''), combo = el('span', 'combo'), bar = el('i', 'combo-bar');
  combo.hidden = true; combo.append(bar); pill.append(total, combo);
  const banner = el('div', 'replay'); banner.textContent = SCORE_TEXT.replay; banner.hidden = true;
  const bars = [el('div', '', 'letterbox top'), el('div', '', 'letterbox bottom')]; for (const b of bars) b.hidden = true;
  const comboText = doc.createTextNode('');
  combo.prepend(comboText);
  root.append(pill, banner, ...bars);
  const pops = Array.from({ length: cfg.popup.pool }, () => {
    const p = el('div', '', 'popup'), a = el('strong', ''), b = el('span', ''), c = el('em', '');
    p.append(a, b, c); p.hidden = true; root.append(p);
    return { p, a, b, c, age: Infinity, x: 0, y: 0 };
  });
  doc.body.append(root);
  let shownTotal = -1, shownCombo = '', next = 0;
  return {
    setScore(t) { if (t !== shownTotal) { shownTotal = t; total.textContent = t.toLocaleString('ko-KR'); } },
    setCombo(n, m, left) {
      const text = n >= 2 ? SCORE_TEXT.combo(n, m) : '';
      if (text !== shownCombo) { shownCombo = text; comboText.textContent = text; combo.hidden = text === ''; }
      if (text) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, left)).toFixed(3)})`;
    },
    popup(x, y, points, label, extra, big) {
      const s = pops[next]; next = (next + 1) % pops.length;
      s.a.textContent = SCORE_TEXT.points(points); s.b.textContent = label; s.c.textContent = extra; s.c.hidden = extra === '';
      s.p.classList.toggle('big', big);
      s.x = x; s.y = y; s.age = 0; s.p.hidden = false;
      s.p.style.left = `${x}px`; s.p.style.top = `${y}px`; s.p.style.opacity = '1';
    },
    setReplay(on) { banner.hidden = !on; for (const b of bars) b.hidden = !on; root.classList.toggle('replaying', on); },
    update(dt) {
      for (const s of pops) {
        if (s.age === Infinity) continue;
        s.age += dt;
        const k = s.age / cfg.popup.seconds;
        if (k >= 1) { s.age = Infinity; s.p.hidden = true; continue; }
        s.p.style.transform = `translate(-50%, ${(-k * cfg.popup.risePx).toFixed(1)}px) scale(${(1 + 0.25 * Math.max(0, 1 - k * 4)).toFixed(3)})`;
        s.p.style.opacity = (k < 0.7 ? 1 : (1 - k) / 0.3).toFixed(3);
      }
    },
    dispose() { root.remove(); },
  };
}
