import raw from '../../data/rules.json';
import { EFFECTS, EVENTS, type Effect, type Rule, type RulesConfig, type Verb } from '../sim/rules';
import { NOISE_KINDS, type NoiseKind } from '../sim/npc';
import type { TagsConfig } from '../sim/objects';
import { tagsConfig } from './tags';
import { arr, DataError, num, obj, status, str } from './check';

/** Verbs and rules; every rule names a known trigger (a verb or an event), a known tag, known effects and a known
 *  noise; every situation verb is used by a rule; no trigger and tag pair appears twice. */
export function validateRules(v: unknown, tags: TagsConfig = tagsConfig): RulesConfig {
  const L = 'rules', o = obj(v, L, ['status', 'verbs', 'rules']);
  status(o, L);
  const tagIds = new Set(tags.tags.map((t) => t.id));
  const rv = obj(o.verbs, `${L}.verbs`, Object.keys(o.verbs ?? {}));
  const verbs: Record<string, Verb> = {};
  for (const [id, x] of Object.entries(rv)) {
    const l = `${L}.verbs.${id}`, vo = obj(x, l, ['name', 'situation']);
    if (!/^[a-z][a-zA-Z]*$/.test(id) || (EVENTS as readonly string[]).includes(id)) throw new DataError(`${l}: expected a lowerCamel id that is not an event name`);
    let situation: Verb['situation'] = null;
    if (vo.situation !== null) {
      const sl = `${l}.situation`, s = obj(vo.situation, sl, ['label', 'interest']), label = str(s, 'label', sl);
      if (!label.includes('{name}')) throw new DataError(`${sl}.label: expected {name} in the label`);
      situation = { label, interest: num(s, 'interest', sl, 0, 100) };
    }
    verbs[id] = { id, name: str(vo, 'name', l), situation };
  }
  const triggers = new Set<string>([...Object.keys(verbs), ...EVENTS]), seen = new Set<string>();
  const rules = arr(o, 'rules', L, 1).map((x, i): Rule => {
    const l = `${L}.rules[${i}]`, r = obj(x, l, ['when', 'tag', 'effects', 'noise']);
    const when = str(r, 'when', l), tag = str(r, 'tag', l);
    if (!triggers.has(when)) throw new DataError(`${l}.when: unknown verb or event ${when}`);
    if (!tagIds.has(tag)) throw new DataError(`${l}.tag: unknown tag ${tag}`);
    if (seen.has(`${when}/${tag}`)) throw new DataError(`${l}: ${when} + ${tag} appears twice`);
    seen.add(`${when}/${tag}`);
    const effects = arr(r, 'effects', l, 1).map((e, k) => {
      if (typeof e !== 'string' || !(EFFECTS as readonly string[]).includes(e)) throw new DataError(`${l}.effects[${k}]: unknown effect ${String(e)}`);
      return e as Effect;
    });
    let noise: NoiseKind | null = null;
    if (r.noise !== null) {
      const n = str(r, 'noise', l);
      if (!(NOISE_KINDS as readonly string[]).includes(n)) throw new DataError(`${l}.noise: unknown noise ${n}`);
      noise = n as NoiseKind;
    }
    return { when, tag, effects, noise };
  });
  for (const vb of Object.values(verbs)) {
    if (vb.situation && !rules.some((r) => r.when === vb.id)) throw new DataError(`${L}.verbs.${vb.id}: a situation verb without any rule`);
  }
  return { verbs, rules };
}
export const rulesConfig = validateRules(raw);
