import raw from '../../data/controls.json';
import type { ControlsConfig } from '../sim/layout';
import { DataError, num, obj, status } from './check';

export function validateControls(v: unknown): ControlsConfig {
  const L = 'controls', o = obj(v, L, ['status', 'minTouchPx', 'edgePx', 'minBottomInsetPx', 'topButtonPx', 'portrait', 'landscape']);
  status(o, L);
  const minTouchPx = num(o, 'minTouchPx', L, 44, 120); // PRD 6.2: every touch target is at least 44 px
  const p = obj(o.portrait, `${L}.portrait`, ['situationPx', 'actionPx', 'gapPx', 'stickTopFraction', 'stickRightFraction', 'lookBottomFraction']);
  const l = obj(o.landscape, `${L}.landscape`, ['situationPx', 'actionPx', 'gapPx', 'stickTopFraction', 'stickRightFraction']);
  const P = `${L}.portrait`, LS = `${L}.landscape`;
  const c: ControlsConfig = {
    minTouchPx, edgePx: num(o, 'edgePx', L, 0, 64), minBottomInsetPx: num(o, 'minBottomInsetPx', L, 0, 64), topButtonPx: num(o, 'topButtonPx', L, minTouchPx, 120),
    portrait: {
      situationPx: num(p, 'situationPx', P, minTouchPx, 160), actionPx: num(p, 'actionPx', P, minTouchPx, 120), gapPx: num(p, 'gapPx', P, 4, 40),
      stickTopFraction: num(p, 'stickTopFraction', P, 0.2, 0.9), stickRightFraction: num(p, 'stickRightFraction', P, 0.3, 0.7), lookBottomFraction: num(p, 'lookBottomFraction', P, 0.2, 0.8),
    },
    landscape: {
      situationPx: num(l, 'situationPx', LS, minTouchPx, 160), actionPx: num(l, 'actionPx', LS, minTouchPx, 120), gapPx: num(l, 'gapPx', LS, 4, 40),
      stickTopFraction: num(l, 'stickTopFraction', LS, 0.1, 0.9), stickRightFraction: num(l, 'stickRightFraction', LS, 0.3, 0.7),
    },
  };
  if (c.portrait.lookBottomFraction > c.portrait.stickTopFraction) throw new DataError(`${P}.lookBottomFraction: the look zone must end above the stick zone`);
  return c;
}
export const controlsConfig = validateControls(raw);
