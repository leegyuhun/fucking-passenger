// The one card slot over the game (S9 UI pass): at most one card shows at a time. An event banner (a big event or a
// finished mission) comes first, then the first-play guide, then the start card with the round's missions. A card that
// is waiting keeps its place: the guide picks up where it was, the start card shows once nothing outranks it.
export type CardKind = 'banner' | 'guide' | 'missions';
export const CARD_PRIORITY: readonly CardKind[] = ['banner', 'guide', 'missions'];

/** Which waiting card shows now (null: none waits). */
export function topCard(waiting: Readonly<Record<CardKind, boolean>>): CardKind | null {
  for (const k of CARD_PRIORITY) if (waiting[k]) return k;
  return null;
}
