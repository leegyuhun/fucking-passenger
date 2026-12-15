// Round cards (S7, PRD 2.1 steps 1–2 and 7.5): the start card (weather, time of day, the three missions) and the
// banner for a finished mission or a big event. Both are non-modal (no pause, taps go through). S9: they share one slot
// with the first-play guide (src/sim/card-slot.ts): the banner is small, sits under the top row and never in the
// middle of the view; the start card waits while something outranks it, shows for its seconds, then folds into the
// score pill's mission count.
export const CARD_TEXT = Object.freeze({
  missions: '이번 판 미션',
  conditions: (weather: string, time: string) => `${weather} · ${time}`,
  missionDone: '미션 완료!',
  noWayOut: '뛰어내릴 구멍이 없다! 창문이나 비상구부터 열어',
  bonus: (n: number) => `+${n.toLocaleString('ko-KR')}`,
});

export interface RoundCards {
  /** The start card: conditions line and the mission texts, for `seconds`. */
  start(conditions: string, missions: readonly string[], seconds: number): void;
  /** A banner: a title and one line under it, for `seconds`. */
  banner(title: string, line: string, seconds: number): void;
  /** blocked: a card that outranks the start card holds the slot (the start card waits, its time does not run). */
  update(dt: number, blocked?: boolean): void;
  /** A banner is up. */
  bannerOn(): boolean;
  /** The start card still waits to be shown or is showing. */
  startWaiting(): boolean;
  /** Hides both cards at once. */
  hideAll(): void;
  /** Checks only: what each card shows (empty when hidden). */
  shown(): { start: string; banner: string };
  dispose(): void;
}

/** How long the start card takes to fold into the mission count (s); matches the CSS animation. */
const FOLD_SECONDS = 0.35;

/** `fold`: the element the start card folds into (the score pill's mission count). */
export function installRoundCards(doc: Document, fold: () => HTMLElement | null = () => null): RoundCards {
  const make = (id: string) => { const e = doc.createElement('div'); e.id = id; e.hidden = true; doc.body.append(e); return e; };
  const card = make('start-card'), ban = make('event-banner');
  let cardLeft = 0, banLeft = 0, foldLeft = 0;
  const line = (parent: HTMLElement, tag: string, text: string, cls = '') => { const e = doc.createElement(tag); e.textContent = text; if (cls) e.className = cls; parent.append(e); return e; };
  return {
    start(conditions, missions, seconds) {
      card.replaceChildren();
      line(card, 'div', conditions, 'start-conditions');
      line(card, 'h3', CARD_TEXT.missions);
      const ul = line(card, 'ul', '');
      for (const m of missions) line(ul, 'li', m);
      card.hidden = true; card.classList.remove('folding'); cardLeft = seconds; foldLeft = 0;
    },
    banner(title, text, seconds) {
      ban.replaceChildren();
      line(ban, 'strong', title); line(ban, 'span', text);
      ban.hidden = false; banLeft = seconds;
    },
    update(dt, blocked = false) {
      if (banLeft > 0 && (banLeft -= dt) <= 0) ban.hidden = true;
      if (foldLeft > 0 && (foldLeft -= dt) <= 0) { card.hidden = true; card.classList.remove('folding'); fold()?.classList.add('pulse'); }
      if (cardLeft <= 0) return;
      if (blocked || banLeft > 0) { card.hidden = true; return; }
      card.hidden = false;
      if ((cardLeft -= dt) <= 0) {
        // Fold toward the mission count in the score pill.
        const to = fold()?.getBoundingClientRect(), from = card.getBoundingClientRect();
        if (to) { card.style.setProperty('--fold-x', `${to.left + to.width / 2 - (from.left + from.width / 2)}px`); card.style.setProperty('--fold-y', `${to.top + to.height / 2 - (from.top + from.height / 2)}px`); }
        card.classList.add('folding'); foldLeft = FOLD_SECONDS;
      }
    },
    bannerOn: () => banLeft > 0,
    startWaiting: () => cardLeft > 0 || foldLeft > 0,
    hideAll() { card.hidden = true; ban.hidden = true; cardLeft = banLeft = foldLeft = 0; },
    shown: () => ({ start: card.hidden ? '' : card.textContent ?? '', banner: ban.hidden ? '' : ban.textContent ?? '' }),
    dispose() { card.remove(); ban.remove(); },
  };
}
