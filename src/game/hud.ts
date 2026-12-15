// On-screen controls (DOM). Positions come from the pure layout (src/sim/layout.ts); turning the screen re-runs it.
// PRD 6.2: one big situation button + grab/throw, hit, jump; top-right view switch and settings. Buttons act on
// pointerdown (no hover, no long press) and never start the stick or a look drag.
import type { Action, InputState } from '../sim/input';
import type { ControlLayout, ButtonId, Rect } from '../sim/layout';
import type { ViewMode } from '../sim/camera';

export const HUD_TEXT = Object.freeze({
  situation: '상황', situationIdle: '주변에 없음', grab: '잡기', throw: '던지기', hit: '때리기', jump: '점프',
  nothingToGrab: '손 닿는 곳에 잡을 게 없어요', nothingNear: '주변에 할 수 있는 게 없어요',
  view: (m: ViewMode) => (m === 'first' ? '1인칭' : '3인칭'),
  viewAria: (m: ViewMode) => `시점 전환 (지금 ${m === 'first' ? '1인칭' : '3인칭'})`,
  hint: '왼쪽 아래를 누른 채 끌어서 이동 · 위쪽을 끌어서 둘러보기',
  hintLandscape: '왼쪽을 끌어서 이동 · 오른쪽을 끌어서 둘러보기',
  hintPc: 'WASD 이동 · 화면 클릭 후 마우스로 둘러보기 · 우클릭 잡기/던지기 · 좌클릭 때리기 · V 시점 전환',
});

const ACTION_OF: Partial<Record<ButtonId, Action>> = { situation: 'situation', grab: 'grab', hit: 'hit', jump: 'jump', view: 'view' };

/** Space between the control hint and the top of the button cluster (CSS px). */
const HINT_GAP_PX = 10;

export interface Hud {
  layout(l: ControlLayout): void;
  setView(m: ViewMode): void;
  /** The grab button reads 던지기 while something is held. */
  setHolding(on: boolean): void;
  /** The situation button's label: what it would do now ("커피포트 쏟기"), or null when nothing is near. */
  setSituation(label: string | null): void;
  showStick(on: boolean, ax: number, ay: number, kx: number, ky: number): void;
  toast(text: string): void;
  hideHint(): void;
  /** Another card holds the screen (the guide, a banner): the hint steps aside until it is gone. */
  setHintCovered(on: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

export function installHud(doc: Document, input: InputState, pc: boolean): Hud {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, cls = '', text = '') => { const e = doc.createElement(tag); if (id) e.id = id; if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const root = el('div', 'hud');
  const buttons: Partial<Record<ButtonId, HTMLButtonElement>> = {};
  const mk = (id: ButtonId, label: string, cls: string) => {
    const b = el('button', `btn-${id}`, `hud-btn ${cls}`, label); b.type = 'button'; b.dataset.action = id;
    const action = ACTION_OF[id];
    if (action) b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); input.presses[action]++; b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 120); });
    root.append(b); buttons[id] = b; return b;
  };
  const sit = mk('situation', '', 'big');
  const sitLabel = el('strong', '', '', HUD_TEXT.situation), sitSub = el('span', '', 'sub', HUD_TEXT.situationIdle); sit.append(sitLabel, sitSub);
  const grab = mk('grab', HUD_TEXT.grab, ''); mk('hit', HUD_TEXT.hit, ''); mk('jump', HUD_TEXT.jump, '');
  const view = mk('view', '', 'top');
  const base = el('div', 'stick'), knob = el('div', '', 'stick-knob'); base.append(knob); base.hidden = true;
  const toastEl = el('p', 'toast'); toastEl.hidden = true;
  const hint = el('p', 'hint'); hint.textContent = pc ? HUD_TEXT.hintPc : HUD_TEXT.hint;
  root.append(base, toastEl, hint);
  doc.body.append(root);
  let toastLeft = 0, hintHidden = false;
  const place = (e: HTMLElement, r: Rect) => { e.style.left = `${r.x}px`; e.style.top = `${r.y}px`; e.style.width = `${r.w}px`; e.style.height = `${r.h}px`; };
  return {
    layout(l) {
      root.dataset.orientation = l.orientation;
      for (const id of Object.keys(l.buttons) as ButtonId[]) {
        const b = id === 'settings' ? doc.getElementById('settings-toggle') : buttons[id];
        if (b) place(b, l.buttons[id]);
      }
      const menu = doc.getElementById('settings-menu');
      if (menu) { const s = l.buttons.settings; menu.style.top = `${s.y + s.h + 8}px`; menu.style.right = `${l.width - s.x - s.w}px`; }
      if (!pc) hint.textContent = l.orientation === 'portrait' ? HUD_TEXT.hint : HUD_TEXT.hintLandscape;
      // The hint sits low, clear of the middle of the view: above the button cluster in portrait, along the bottom
      // edge between the stick and the cluster in landscape.
      hint.style.bottom = `${l.orientation === 'portrait' ? l.height - l.buttons.hit.y + HINT_GAP_PX : l.height - l.buttons.jump.y - l.buttons.jump.h}px`;
    },
    setSituation(label) {
      const ready = label !== null;
      sitLabel.textContent = ready ? label : HUD_TEXT.situation;
      sitSub.textContent = ready ? HUD_TEXT.situation : HUD_TEXT.situationIdle;
      sit.classList.toggle('ready', ready);
      sit.setAttribute('aria-label', ready ? `${HUD_TEXT.situation}: ${label}` : `${HUD_TEXT.situation}: ${HUD_TEXT.situationIdle}`);
    },
    setHolding(on) { grab.textContent = on ? HUD_TEXT.throw : HUD_TEXT.grab; grab.classList.toggle('holding', on); },
    setView(m) { view.textContent = HUD_TEXT.view(m); view.setAttribute('aria-label', HUD_TEXT.viewAria(m)); view.dataset.mode = m; },
    showStick(on, ax, ay, kx, ky) {
      base.hidden = !on;
      if (on) { base.style.left = `${ax}px`; base.style.top = `${ay}px`; knob.style.transform = `translate(${kx}px, ${ky}px)`; }
    },
    toast(text) { toastEl.textContent = text; toastEl.hidden = false; toastLeft = 1.8; },
    hideHint() { if (!hintHidden) { hint.hidden = true; hintHidden = true; } },
    setHintCovered(on) { if (!hintHidden && hint.hidden !== on) hint.hidden = on; },
    update(dt) { if (toastLeft > 0) { toastLeft -= dt; if (toastLeft <= 0) toastEl.hidden = true; } },
    dispose() { root.remove(); },
  };
}
