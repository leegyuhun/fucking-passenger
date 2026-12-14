// Round cards (S7, PRD 2.1 steps 1–2 and 7.5): the start card (weather, time of day, the three missions) shown for a
// few seconds at the start, and the banner for a finished mission or a big event. Both are non-modal (no pause, taps
// go through) and sit in the middle band of the screen, clear of the stick, the buttons and the score.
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
  update(dt: number): void;
  /** Checks only: what each card shows (empty when hidden). */
  shown(): { start: string; banner: string };
  dispose(): void;
}

export function installRoundCards(doc: Document): RoundCards {
  const make = (id: string) => { const e = doc.createElement('div'); e.id = id; e.hidden = true; doc.body.append(e); return e; };
  const card = make('start-card'), ban = make('event-banner');
  let cardLeft = 0, banLeft = 0;
  const line = (parent: HTMLElement, tag: string, text: string, cls = '') => { const e = doc.createElement(tag); e.textContent = text; if (cls) e.className = cls; parent.append(e); return e; };
  return {
    start(conditions, missions, seconds) {
      card.replaceChildren();
      line(card, 'div', conditions, 'start-conditions');
      line(card, 'h3', CARD_TEXT.missions);
      const ul = line(card, 'ul', '');
      for (const m of missions) line(ul, 'li', m);
      card.hidden = false; cardLeft = seconds;
    },
    banner(title, text, seconds) {
      ban.replaceChildren();
      line(ban, 'strong', title); line(ban, 'span', text);
      ban.hidden = false; banLeft = seconds;
      card.hidden = true; cardLeft = 0;   // the banner takes the start card's place
    },
    update(dt) {
      if (cardLeft > 0 && (cardLeft -= dt) <= 0) card.hidden = true;
      if (banLeft > 0 && (banLeft -= dt) <= 0) ban.hidden = true;
    },
    shown: () => ({ start: card.hidden ? '' : card.textContent ?? '', banner: ban.hidden ? '' : ban.textContent ?? '' }),
    dispose() { card.remove(); ban.remove(); },
  };
}
