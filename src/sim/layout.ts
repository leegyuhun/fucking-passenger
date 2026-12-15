// On-screen control layout (pure, CSS px). PRD 6.2: portrait is one-handed (stick bottom-left, buttons bottom-right,
// look by dragging the upper screen); landscape is two-handed (stick bottom-left, button cluster bottom-right, look by
// dragging the rest of the right side). Turning the screen only re-runs this; the game keeps going.
import type { Orientation } from './camera';
import { orientationOf } from './camera';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface ClusterShape { situationPx: number; actionPx: number; gapPx: number }
export interface ControlsConfig {
  /** minBottomInsetPx (S9): the bottom row keeps at least this much room under it even where the browser reports no
   *  safe-area inset (a gesture bar, a browser toolbar sliding in), so no button is ever cut at the edge. */
  minTouchPx: number; edgePx: number; minBottomInsetPx: number; topButtonPx: number;
  portrait: ClusterShape & { stickTopFraction: number; stickRightFraction: number; lookBottomFraction: number };
  landscape: ClusterShape & { stickTopFraction: number; stickRightFraction: number };
}

export type ButtonId = 'situation' | 'grab' | 'hit' | 'jump' | 'view' | 'settings';
export const BUTTON_IDS: readonly ButtonId[] = ['situation', 'grab', 'hit', 'jump', 'view', 'settings'];

export interface ControlLayout {
  orientation: Orientation; width: number; height: number;
  buttons: Record<ButtonId, Rect>;
  /** A touch starting here becomes the floating stick. */
  stickZone: Rect;
  /** A touch starting here (and not on a button) drags the look. */
  lookZone: Rect;
}

const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function controlLayout(width: number, height: number, safe: Insets, cfg: ControlsConfig): ControlLayout {
  const o = orientationOf(width, height), shape = cfg[o], e = cfg.edgePx;
  const S = Math.max(cfg.minTouchPx, shape.situationPx), A = Math.max(cfg.minTouchPx, shape.actionPx), g = shape.gapPx, T = Math.max(cfg.minTouchPx, cfg.topButtonPx);
  const right = width - safe.right - e, bottom = height - Math.max(safe.bottom, cfg.minBottomInsetPx) - e, top = safe.top + e;
  // Bottom-right cluster:   [hit][grab]
  //                         [jump][ SITUATION ]
  const situation = rect(right - S, bottom - S, S, S);
  const grab = rect(right - A, situation.y - g - A, A, A);
  const hit = rect(grab.x - g - A, grab.y, A, A);
  const jump = rect(situation.x - g - A, bottom - A, A, A);
  const settings = rect(right - T, top, T, T);
  const view = rect(settings.x - g - T * 1.6, top, T * 1.6, T);
  const topBar = top + T + g;
  // On narrow phones the stick zone stops short of the button cluster.
  const stickRight = Math.min(width * shape.stickRightFraction, jump.x - g);
  const stickZone = rect(safe.left, height * shape.stickTopFraction, stickRight - safe.left, height - height * shape.stickTopFraction);
  const lookZone = o === 'portrait'
    ? rect(0, topBar, width, height * cfg.portrait.lookBottomFraction - topBar)
    : rect(width * shape.stickRightFraction, topBar, width - width * shape.stickRightFraction, height - topBar);
  return { orientation: o, width, height, buttons: { situation, grab, hit, jump, view, settings }, stickZone, lookZone };
}
