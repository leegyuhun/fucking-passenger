import raw from '../../data/tutorial.json';
import type { TutorialConfig } from '../sim/tutorial';
import { num, obj, status } from './check';

export function validateTutorial(v: unknown): TutorialConfig {
  const L = 'tutorial', o = obj(v, L, ['status', 'moveMeters', 'doneSeconds', 'finishSeconds']);
  status(o, L);
  return { moveMeters: num(o, 'moveMeters', L, 0.5, 50), doneSeconds: num(o, 'doneSeconds', L, 0, 10), finishSeconds: num(o, 'finishSeconds', L, 1, 30) };
}
export const tutorialConfig = validateTutorial(raw);
