import raw from '../../data/character.json';
import { CHARACTER_MODELS, HATS, LOOK_WIDTH, type AnimationConfig, type CharacterConfig, type Look } from '../sim/character';
import { DataError, num, obj, oneOf, status, str, type Obj } from './check';

const COLOR = /^#[0-9a-f]{6}$/;
const color = (x: Obj, k: string, l: string): string => {
  const c = str(x, k, l);
  if (!COLOR.test(c)) throw new DataError(`${l}.${k}: expected #rrggbb (lower case)`);
  return c;
};

/** A look: model, body width, hat and shirt colour (null: the model's own) (shared with data/npcs.json). */
export function look(v: unknown, l: string): Look {
  const x = obj(v, l, ['model', 'width', 'hat', 'shirt']);
  return { model: oneOf(x, 'model', l, CHARACTER_MODELS), width: num(x, 'width', l, LOOK_WIDTH.min, LOOK_WIDTH.max), hat: oneOf(x, 'hat', l, HATS), shirt: x.shirt === null ? null : color(x, 'shirt', l) };
}

const CLIP_KEYS = ['idle', 'walk', 'run', 'sit', 'jump', 'fall', 'punch', 'throw', 'hold'] as const;
function animation(v: unknown, l: string): AnimationConfig {
  const x = obj(v, l, ['clips', 'walkSpeed', 'runSpeed', 'runFrom', 'blendSeconds', 'liftScale']);
  const cl = `${l}.clips`, c = obj(x.clips, cl, [...CLIP_KEYS]);
  const clips = Object.fromEntries(CLIP_KEYS.map((k) => [k, str(c, k, cl)])) as AnimationConfig['clips'];
  const walkSpeed = num(x, 'walkSpeed', l, 0.2, 5), runSpeed = num(x, 'runSpeed', l, 0.5, 10), runFrom = num(x, 'runFrom', l, 0.2, 10);
  if (!(walkSpeed < runFrom && runFrom <= runSpeed)) throw new DataError(`${l}: expected walkSpeed < runFrom <= runSpeed`);
  return { clips, walkSpeed, runSpeed, runFrom, blendSeconds: num(x, 'blendSeconds', l, 0, 1), liftScale: num(x, 'liftScale', l, 0, 5) };
}

export function validateCharacter(v: unknown): CharacterConfig {
  const L = 'character', o = obj(v, L, ['status', 'headRadius', 'neckGap', 'torso', 'arm', 'leg', 'mass', 'massShare', 'walk', 'seatedLegDeg', 'player', 'animation']);
  status(o, L);
  const tl = `${L}.torso`, t = obj(o.torso, tl, ['width', 'height', 'depth']);
  const al = `${L}.arm`, a = obj(o.arm, al, ['length', 'radius']);
  const ll = `${L}.leg`, g = obj(o.leg, ll, ['length', 'radius', 'spread']);
  const ml = `${L}.massShare`, m = obj(o.massShare, ml, ['torso', 'head', 'arm', 'leg']);
  const wl = `${L}.walk`, w = obj(o.walk, wl, ['strideDeg', 'cyclesPerMeter', 'armSwingDeg']);
  const massShare = { torso: num(m, 'torso', ml, 0.05, 0.9), head: num(m, 'head', ml, 0.02, 0.5), arm: num(m, 'arm', ml, 0.01, 0.3), leg: num(m, 'leg', ml, 0.01, 0.3) };
  const sum = massShare.torso + massShare.head + 2 * massShare.arm + 2 * massShare.leg;
  if (Math.abs(sum - 1) > 1e-6) throw new DataError(`${ml}: torso + head + 2 arms + 2 legs must add up to 1 (got ${sum})`);
  const arm = { length: num(a, 'length', al, 0.1, 1.5), radius: num(a, 'radius', al, 0.02, 0.3) };
  const leg = { length: num(g, 'length', ll, 0.1, 1.5), radius: num(g, 'radius', ll, 0.02, 0.3), spread: num(g, 'spread', ll, 0, 0.5) };
  if (arm.radius * 2 >= arm.length || leg.radius * 2 >= leg.length) throw new DataError(`${L}: a limb must be longer than it is thick`);
  return {
    headRadius: num(o, 'headRadius', L, 0.05, 0.6), neckGap: num(o, 'neckGap', L, 0, 0.2),
    torso: { width: num(t, 'width', tl, 0.1, 1.5), height: num(t, 'height', tl, 0.1, 1.5), depth: num(t, 'depth', tl, 0.05, 1) },
    arm, leg, mass: num(o, 'mass', L, 5, 200), massShare,
    walk: { strideDeg: num(w, 'strideDeg', wl, 0, 80), cyclesPerMeter: num(w, 'cyclesPerMeter', wl, 0.1, 5), armSwingDeg: num(w, 'armSwingDeg', wl, 0, 80) },
    seatedLegDeg: num(o, 'seatedLegDeg', L, 0, 120), player: look(o.player, `${L}.player`), animation: animation(o.animation, `${L}.animation`),
  };
}
export const characterConfig = validateCharacter(raw);
