import raw from '../../data/interaction.json';
import type { InteractionConfig } from '../sim/interact';
import { DataError, int, num, obj, status } from './check';

export function validateInteraction(v: unknown): InteractionConfig {
  const L = 'interaction', o = obj(v, L, ['status', 'chestHeight', 'grab', 'passengerPreference', 'situation', 'hit', 'hold', 'holdPassenger', 'throw']);
  status(o, L);
  const gl = `${L}.grab`, g = obj(o.grab, gl, ['reach', 'coneDeg']);
  const hl = `${L}.hit`, h = obj(o.hit, hl, ['reach', 'coneDeg', 'impulse', 'upFraction', 'maxSpeed', 'cooldownSeconds', 'swingSeconds']);
  const hold = (k: 'hold' | 'holdPassenger') => {
    const ol = `${L}.${k}`, d = obj(o[k], ol, ['thirdForward', 'thirdHeight', 'firstForward', 'firstDown', 'firstSide', 'wallMargin']);
    return {
      thirdForward: num(d, 'thirdForward', ol, 0.1, 2), thirdHeight: num(d, 'thirdHeight', ol, 0.2, 2),
      firstForward: num(d, 'firstForward', ol, 0.1, 2), firstDown: num(d, 'firstDown', ol, 0, 1), firstSide: num(d, 'firstSide', ol, -1, 1), wallMargin: num(d, 'wallMargin', ol, 0, 0.5),
    };
  };
  const tl = `${L}.throw`, t = obj(o.throw, tl, ['speed', 'liftDeg', 'minPitchDeg', 'maxPitchDeg', 'spin', 'ignorePlayerSeconds', 'swingSeconds', 'arcPoints', 'arcStepSeconds']);
  const sl = `${tl}.speed`, s = obj(t.speed, sl, ['light', 'normal', 'heavy']);
  const speed = { light: num(s, 'light', sl, 1, 40), normal: num(s, 'normal', sl, 1, 40), heavy: num(s, 'heavy', sl, 1, 40) };
  if (!(speed.light >= speed.normal && speed.normal >= speed.heavy)) throw new DataError(`${sl}: expected light >= normal >= heavy`);
  const minPitchDeg = num(t, 'minPitchDeg', tl, -89, 89), maxPitchDeg = num(t, 'maxPitchDeg', tl, -89, 89);
  if (minPitchDeg >= maxPitchDeg) throw new DataError(`${tl}.maxPitchDeg: expected above minPitchDeg`);
  return {
    chestHeight: num(o, 'chestHeight', L, 0.3, 2),
    grab: { reach: num(g, 'reach', gl, 0.3, 4), coneDeg: num(g, 'coneDeg', gl, 5, 90) },
    passengerPreference: num(o, 'passengerPreference', L, 0.1, 1),
    situation: (() => { const sl = `${L}.situation`, s = obj(o.situation, sl, ['reach', 'coneDeg']); return { reach: num(s, 'reach', sl, 0.3, 5), coneDeg: num(s, 'coneDeg', sl, 10, 180) }; })(),
    hit: {
      reach: num(h, 'reach', hl, 0.3, 4), coneDeg: num(h, 'coneDeg', hl, 5, 90), impulse: num(h, 'impulse', hl, 0.1, 100),
      upFraction: num(h, 'upFraction', hl, 0, 2), maxSpeed: num(h, 'maxSpeed', hl, 0.5, 40),
      cooldownSeconds: num(h, 'cooldownSeconds', hl, 0, 3), swingSeconds: num(h, 'swingSeconds', hl, 0.05, 2),
    },
    hold: hold('hold'), holdPassenger: hold('holdPassenger'),
    throw: {
      speed, liftDeg: num(t, 'liftDeg', tl, 0, 60), minPitchDeg, maxPitchDeg, spin: num(t, 'spin', tl, 0, 50),
      ignorePlayerSeconds: num(t, 'ignorePlayerSeconds', tl, 0, 2), swingSeconds: num(t, 'swingSeconds', tl, 0.05, 2),
      arcPoints: int(t, 'arcPoints', tl, 2, 128), arcStepSeconds: num(t, 'arcStepSeconds', tl, 0.005, 0.5),
    },
  };
}
export const interactionConfig = validateInteraction(raw);
