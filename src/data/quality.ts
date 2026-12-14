import raw from '../../data/quality.json';
import { QUALITY_LEVELS, type QualityConfig, type QualitySettings } from '../sim/quality';
import { bool, num, obj, oneOf, status } from './check';

export function validateQuality(v: unknown): QualityConfig {
  const L = 'quality', o = obj(v, L, ['status', 'default', 'levels']);
  status(o, L);
  const lv = obj(o.levels, `${L}.levels`, QUALITY_LEVELS);
  const level = (k: string): QualitySettings => { const x = obj(lv[k], `${L}.levels.${k}`, ['pixelRatio', 'shadows']); return { pixelRatio: num(x, 'pixelRatio', `${L}.levels.${k}`, 0.5, 3), shadows: bool(x, 'shadows', `${L}.levels.${k}`) }; };
  return { default: oneOf(o, 'default', L, QUALITY_LEVELS), levels: { low: level('low'), mid: level('mid'), high: level('high') } };
}
export const qualityConfig = validateQuality(raw);
