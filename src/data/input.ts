import raw from '../../data/input.json';
import { num, obj, status } from './check';

export interface InputConfig {
  stick: { radiusCssPx: number; deadZone: number; edgeMarginCssPx: number };
  look: { touchDegPerPx: number; mouseDegPerPx: number };
}

export function validateInput(v: unknown): InputConfig {
  const L = 'input', o = obj(v, L, ['status', 'stick', 'look']);
  status(o, L);
  const s = obj(o.stick, `${L}.stick`, ['radiusCssPx', 'deadZone', 'edgeMarginCssPx']), l = obj(o.look, `${L}.look`, ['touchDegPerPx', 'mouseDegPerPx']);
  return {
    stick: { radiusCssPx: num(s, 'radiusCssPx', `${L}.stick`, 16, 200), deadZone: num(s, 'deadZone', `${L}.stick`, 0, 0.9), edgeMarginCssPx: num(s, 'edgeMarginCssPx', `${L}.stick`, 0, 200) },
    look: { touchDegPerPx: num(l, 'touchDegPerPx', `${L}.look`, 0.01, 2), mouseDegPerPx: num(l, 'mouseDegPerPx', `${L}.look`, 0.01, 2) },
  };
}
export const inputConfig = validateInput(raw);
