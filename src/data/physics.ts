import raw from '../../data/physics.json';
import type { PhysicsConfig } from '../sim/debris';
import { int, num, obj, status } from './check';

export function validatePhysics(v: unknown): PhysicsConfig {
  const L = 'physics', o = obj(v, L, ['status', 'gravity', 'stepHz', 'maxSubSteps', 'friction', 'restitution', 'linearDamping', 'angularDamping', 'burst', 'piecePool', 'pieceShrinkSeconds', 'breakGraceSeconds']);
  status(o, L);
  const b = obj(o.burst, `${L}.burst`, ['speed', 'up', 'inherit', 'spin']), bl = `${L}.burst`;
  return {
    gravity: num(o, 'gravity', L, 1, 40), stepHz: int(o, 'stepHz', L, 30, 240), maxSubSteps: int(o, 'maxSubSteps', L, 1, 10),
    friction: num(o, 'friction', L, 0, 2), restitution: num(o, 'restitution', L, 0, 1),
    linearDamping: num(o, 'linearDamping', L, 0, 5), angularDamping: num(o, 'angularDamping', L, 0, 5),
    burst: { speed: num(b, 'speed', bl, 0, 20), up: num(b, 'up', bl, 0, 20), inherit: num(b, 'inherit', bl, 0, 1), spin: num(b, 'spin', bl, 0, 50) },
    piecePool: int(o, 'piecePool', L, 1, 512), pieceShrinkSeconds: num(o, 'pieceShrinkSeconds', L, 0.05, 5),
    breakGraceSeconds: num(o, 'breakGraceSeconds', L, 0, 1),
  };
}
export const physicsConfig = validatePhysics(raw);
