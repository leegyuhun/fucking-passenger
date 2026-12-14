import raw from '../../data/flight.json';
import type { FlightConfig } from '../sim/flight';
import { DataError, int, num, obj, status } from './check';

export function validateFlight(v: unknown): FlightConfig {
  const L = 'flight', o = obj(v, L, ['status', 'autopilot', 'drift', 'recoverDegPerSecond', 'yank', 'slideBoost', 'launchDeg', 'stumbleDeg', 'playerSlideDeg', 'playerShare', 'cameraRollShare', 'turbulence', 'breach', 'cloudSpeed']);
  status(o, L);
  const al = `${L}.autopilot`, a = obj(o.autopilot, al, ['pilotReactSeconds', 'reengageSeconds']);
  const dl = `${L}.drift`, d = obj(o.drift, dl, ['rollDegMin', 'rollDegMax', 'pitchDeg', 'degPerSecond']);
  const yl = `${L}.yank`, y = obj(o.yank, yl, ['rollDeg', 'seconds', 'turbulence', 'turbulenceSeconds']);
  const tl = `${L}.turbulence`, t = obj(o.turbulence, tl, ['meanGapSeconds', 'firstSeconds', 'seconds', 'strength', 'kickHz', 'kickSpeed', 'stumbleAt', 'shakeDeg', 'shakeHz']);
  const bl = `${L}.breach`, b = obj(o.breach, bl, ['slots', 'radius', 'pull', 'exitRadius', 'seconds', 'playerShare']);
  const c: FlightConfig = {
    autopilot: { pilotReactSeconds: num(a, 'pilotReactSeconds', al, 0, 30), reengageSeconds: num(a, 'reengageSeconds', al, 0, 30) },
    drift: { rollDegMin: num(d, 'rollDegMin', dl, 0, 60), rollDegMax: num(d, 'rollDegMax', dl, 0, 60), pitchDeg: num(d, 'pitchDeg', dl, -30, 30), degPerSecond: num(d, 'degPerSecond', dl, 0.5, 90) },
    recoverDegPerSecond: num(o, 'recoverDegPerSecond', L, 0.5, 90),
    yank: { rollDeg: num(y, 'rollDeg', yl, 0, 60), seconds: num(y, 'seconds', yl, 0.1, 30), turbulence: num(y, 'turbulence', yl, 0, 1), turbulenceSeconds: num(y, 'turbulenceSeconds', yl, 0, 30) },
    slideBoost: num(o, 'slideBoost', L, 1, 5), launchDeg: num(o, 'launchDeg', L, 1, 60), stumbleDeg: num(o, 'stumbleDeg', L, 1, 60),
    playerSlideDeg: num(o, 'playerSlideDeg', L, 1, 60), playerShare: num(o, 'playerShare', L, 0, 2), cameraRollShare: num(o, 'cameraRollShare', L, 0, 1),
    turbulence: {
      meanGapSeconds: num(t, 'meanGapSeconds', tl, 5, 3600), firstSeconds: num(t, 'firstSeconds', tl, 0, 3600), seconds: num(t, 'seconds', tl, 0.5, 60),
      strength: num(t, 'strength', tl, 0, 1), kickHz: num(t, 'kickHz', tl, 0, 30), kickSpeed: num(t, 'kickSpeed', tl, 0, 10), stumbleAt: num(t, 'stumbleAt', tl, 0, 2),
      shakeDeg: num(t, 'shakeDeg', tl, 0, 10), shakeHz: num(t, 'shakeHz', tl, 0.5, 30),
    },
    breach: { slots: int(b, 'slots', bl, 1, 16), radius: num(b, 'radius', bl, 0.5, 20), pull: num(b, 'pull', bl, 0, 100), exitRadius: num(b, 'exitRadius', bl, 0.05, 2), seconds: num(b, 'seconds', bl, 0.5, 600), playerShare: num(b, 'playerShare', bl, 0, 2) },
    cloudSpeed: num(o, 'cloudSpeed', L, 0, 5),
  };
  if (c.drift.rollDegMin > c.drift.rollDegMax) throw new DataError(`${dl}.rollDegMin: must not be above rollDegMax`);
  if (c.breach.exitRadius >= c.breach.radius) throw new DataError(`${bl}.exitRadius: must be inside the pull radius`);
  if (c.launchDeg >= c.drift.rollDegMax) throw new DataError(`${L}.launchDeg: a drift must reach it`);
  return c;
}
export const flightConfig = validateFlight(raw);
