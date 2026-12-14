import raw from '../../data/movement.json';
import type { MovementConfig } from '../sim/movement';
import { DataError, num, obj, status } from './check';

export function validateMovement(v: unknown): MovementConfig {
  const L = 'movement', o = obj(v, L, ['status', 'walkSpeed', 'runSpeed', 'runThreshold', 'turnRate', 'radius', 'height', 'stepUp', 'jumpSpeed', 'gravity', 'maxDeltaSeconds']);
  status(o, L);
  const c: MovementConfig = {
    walkSpeed: num(o, 'walkSpeed', L, 0.1, 10), runSpeed: num(o, 'runSpeed', L, 0.1, 15), runThreshold: num(o, 'runThreshold', L, 0.1, 1),
    turnRate: num(o, 'turnRate', L, 0.5, 60), radius: num(o, 'radius', L, 0.05, 1), height: num(o, 'height', L, 0.5, 3),
    stepUp: num(o, 'stepUp', L, 0, 1), jumpSpeed: num(o, 'jumpSpeed', L, 0, 20), gravity: num(o, 'gravity', L, 1, 50), maxDeltaSeconds: num(o, 'maxDeltaSeconds', L, 0.005, 0.25),
  };
  if (c.runSpeed < c.walkSpeed) throw new DataError('movement.runSpeed: must be at least walkSpeed');
  return c;
}
export const movementConfig = validateMovement(raw);
