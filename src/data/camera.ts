import raw from '../../data/camera.json';
import type { CameraConfig, ThirdPersonShape } from '../sim/camera';
import { DataError, num, obj, oneOf, status, type Obj } from './check';

const VIEWS = ['first', 'third'] as const;

function shape(v: unknown, L: string): ThirdPersonShape {
  const o = obj(v, L, ['distance', 'pitchDeg', 'lookLiftDeg', 'shoulder']);
  return { distance: num(o, 'distance', L, 0.5, 10), pitchDeg: num(o, 'pitchDeg', L, -80, 30), lookLiftDeg: num(o, 'lookLiftDeg', L, 0, 30), shoulder: num(o, 'shoulder', L, 0, 1.5) };
}

export function validateCamera(v: unknown): CameraConfig {
  const L = 'camera', o = obj(v, L, ['status', 'defaults', 'look', 'firstPerson', 'thirdPerson']);
  status(o, L);
  const d = obj(o.defaults, `${L}.defaults`, ['portrait', 'landscape']);
  const look = obj(o.look, `${L}.look`, ['pitchMinDeg', 'pitchMaxDeg']);
  const f = obj(o.firstPerson, `${L}.firstPerson`, ['eyeHeight', 'eyeForward', 'fovOptions', 'fovDefault']);
  const t: Obj = obj(o.thirdPerson, `${L}.thirdPerson`, ['portrait', 'landscape', 'fovDeg', 'pivotHeight', 'wallMargin', 'nearFade', 'peopleNearFade', 'peopleClearance', 'minDistance', 'fadeOpacity', 'fadeSeconds', 'avatarFadeStart', 'avatarFadeEnd', 'followRate', 'followDelaySeconds']);
  const fov = f.fovOptions;
  if (!Array.isArray(fov) || fov.length < 1 || !fov.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 50 && x <= 110)) throw new DataError(`${L}.firstPerson.fovOptions: expected numbers 50..110`);
  const fovDefault = num(f, 'fovDefault', `${L}.firstPerson`, 50, 110);
  if (!fov.includes(fovDefault)) throw new DataError(`${L}.firstPerson.fovDefault: must be one of fovOptions`);
  const T = `${L}.thirdPerson`;
  const c: CameraConfig = {
    defaults: { portrait: oneOf(d, 'portrait', `${L}.defaults`, VIEWS), landscape: oneOf(d, 'landscape', `${L}.defaults`, VIEWS) },
    look: { pitchMinDeg: num(look, 'pitchMinDeg', `${L}.look`, -89, 0), pitchMaxDeg: num(look, 'pitchMaxDeg', `${L}.look`, 0, 89) },
    firstPerson: { eyeHeight: num(f, 'eyeHeight', `${L}.firstPerson`, 0.5, 2.5), eyeForward: num(f, 'eyeForward', `${L}.firstPerson`, 0, 0.5), fovOptions: fov as number[], fovDefault },
    thirdPerson: {
      portrait: shape(t.portrait, `${T}.portrait`), landscape: shape(t.landscape, `${T}.landscape`), fovDeg: num(t, 'fovDeg', T, 40, 110),
      pivotHeight: num(t, 'pivotHeight', T, 0.3, 2.5), wallMargin: num(t, 'wallMargin', T, 0, 1), nearFade: num(t, 'nearFade', T, 0, 2), peopleNearFade: num(t, 'peopleNearFade', T, 0, 3), peopleClearance: num(t, 'peopleClearance', T, 0, 1.5), minDistance: num(t, 'minDistance', T, 0.05, 3),
      fadeOpacity: num(t, 'fadeOpacity', T, 0, 1), fadeSeconds: num(t, 'fadeSeconds', T, 0.01, 2),
      avatarFadeStart: num(t, 'avatarFadeStart', T, 0, 5), avatarFadeEnd: num(t, 'avatarFadeEnd', T, 0, 5),
      followRate: num(t, 'followRate', T, 0, 20), followDelaySeconds: num(t, 'followDelaySeconds', T, 0, 30),
    },
  };
  if (c.thirdPerson.avatarFadeEnd >= c.thirdPerson.avatarFadeStart) throw new DataError(`${T}.avatarFadeEnd: must be below avatarFadeStart`);
  return c;
}
export const cameraConfig = validateCamera(raw);
