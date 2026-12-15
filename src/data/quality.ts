import raw from '../../data/quality.json';
import { QUALITY_LEVELS, type QualityConfig, type QualitySettings } from '../sim/quality';
import { physicsConfig } from './physics';
import { bool, int, num, obj, oneOf, status } from './check';

/** `piecePool`: the physics piece pool; no level may show more pieces than it holds. */
export function validateQuality(v: unknown, piecePool = physicsConfig.piecePool): QualityConfig {
  const L = 'quality', o = obj(v, L, ['status', 'default', 'levels']);
  status(o, L);
  const lv = obj(o.levels, `${L}.levels`, QUALITY_LEVELS);
  const level = (k: string): QualitySettings => {
    const l = `${L}.levels.${k}`, x = obj(lv[k], l, ['pixelRatio', 'shadows', 'debrisSeconds', 'debrisMax', 'ragdollMax', 'viewDistance']);
    return { pixelRatio: num(x, 'pixelRatio', l, 0.5, 3), shadows: bool(x, 'shadows', l), debrisSeconds: num(x, 'debrisSeconds', l, 0.5, 60), debrisMax: int(x, 'debrisMax', l, 1, piecePool), ragdollMax: int(x, 'ragdollMax', l, 1, 64), viewDistance: num(x, 'viewDistance', l, 6, 200) };
  };
  return { default: oneOf(o, 'default', L, QUALITY_LEVELS), levels: { low: level('low'), mid: level('mid'), high: level('high') } };
}
export const qualityConfig = validateQuality(raw);
