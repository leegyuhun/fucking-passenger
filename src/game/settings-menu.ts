// Settings menu (AGENTS.md standard feature; reference implementation: Frontline Forge S24 src/game/settings-menu.ts).
// One "설정" button opens a small panel: quality (3 levels, PRD 12), the default view, 1st-person FOV and screen shake
// (PRD 6.1 / FR-15), "안내 다시 보기", "처음부터 하기" (dangerous, asks first) and "닫기". A tap outside closes it.
// The game keeps running behind the panel.
import { QUALITY_LABEL, type QualityLevel } from '../sim/quality';
import type { ViewMode } from '../sim/camera';

export const SETTINGS_TEXT = Object.freeze({
  button: '설정', title: '설정',
  quality: (q: QualityLevel) => `화질: ${QUALITY_LABEL[q]}`,
  view: (m: ViewMode) => `시점: ${m === 'first' ? '1인칭' : '3인칭'}`,
  fov: (deg: number) => `1인칭 시야각: ${deg}°`,
  shake: (on: boolean) => `화면 흔들림: ${on ? '켬' : '끔'}`,
  replay: '안내 다시 보기', restart: '처음부터 하기',
  confirm: '저장된 설정과 기록이 모두 지워지고 처음부터 시작합니다. 되돌릴 수 없습니다.',
  confirmYes: '처음부터 시작', confirmNo: '취소', close: '닫기',
  failed: '이 브라우저에서는 저장을 지울 수 없습니다.',
});

export interface SettingsHooks {
  quality(): QualityLevel; cycleQuality(): void;
  view(): ViewMode; toggleView(): void;
  fov(): number; cycleFov(): void;
  shake(): boolean; toggleShake(): void;
  /** null hides "안내 다시 보기". */
  replayGuide: (() => void) | null;
  /** Sets the restart flag; false when storage is unavailable (then the panel shows a message instead of reloading). */
  requestRestart(): boolean;
  reload(): void;
}

export function installSettingsMenu(doc: Document, hooks: SettingsHooks): () => void {
  const T = SETTINGS_TEXT, el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const button = el('button', 'hud-btn top', T.button); button.id = 'settings-toggle'; button.type = 'button';
  button.setAttribute('aria-haspopup', 'true'); button.setAttribute('aria-expanded', 'false');
  const menu = el('section', ''); menu.id = 'settings-menu'; menu.hidden = true; menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', T.title);
  const main = el('div', 'settings-main'), confirm = el('div', 'settings-confirm'); confirm.hidden = true;
  const item = (text = '', cls = 'settings-item') => { const b = el('button', cls, text); b.type = 'button'; return b; };
  const quality = item(), view = item(), fov = item(), shake = item(), replay = item(T.replay), restart = item(T.restart, 'settings-item danger'), close = item(T.close, 'settings-item quiet');
  const message = el('p', 'settings-message', T.confirm), yes = item(T.confirmYes, 'settings-item danger'), no = item(T.confirmNo);
  main.append(el('strong', 'settings-title', T.title), quality, view, fov, shake, replay, restart, close);
  confirm.append(el('strong', 'settings-title', T.restart), message, yes, no);
  menu.append(main, confirm);
  doc.body.append(button, menu);

  const label = () => { quality.textContent = T.quality(hooks.quality()); view.textContent = T.view(hooks.view()); fov.textContent = T.fov(hooks.fov()); shake.textContent = T.shake(hooks.shake()); };
  const open = (on: boolean) => {
    menu.hidden = !on; button.setAttribute('aria-expanded', String(on));
    if (on) { label(); main.hidden = false; confirm.hidden = true; message.textContent = T.confirm; yes.disabled = false; replay.hidden = hooks.replayGuide === null; }
  };
  // Panel buttons must not reach the game canvas (no stick, no look drag).
  menu.addEventListener('pointerdown', (e) => e.stopPropagation());
  button.addEventListener('pointerdown', (e) => e.stopPropagation());
  button.addEventListener('click', () => open(menu.hidden));
  close.addEventListener('click', () => open(false));
  quality.addEventListener('click', () => { hooks.cycleQuality(); label(); });
  view.addEventListener('click', () => { hooks.toggleView(); label(); });
  fov.addEventListener('click', () => { hooks.cycleFov(); label(); });
  shake.addEventListener('click', () => { hooks.toggleShake(); label(); });
  replay.addEventListener('click', () => { hooks.replayGuide?.(); open(false); });
  restart.addEventListener('click', () => { main.hidden = true; confirm.hidden = false; });
  no.addEventListener('click', () => open(false));
  yes.addEventListener('click', () => {
    if (!hooks.requestRestart()) { message.textContent = T.failed; yes.disabled = true; return; }
    hooks.reload();
  });
  const outside = (e: PointerEvent) => { if (!menu.hidden && !menu.contains(e.target as Node) && !button.contains(e.target as Node)) open(false); };
  doc.addEventListener('pointerdown', outside, true);
  return () => { doc.removeEventListener('pointerdown', outside, true); button.remove(); menu.remove(); };
}
