import raw from '../../data/events.json';
import { BIG_EVENTS, type BigEventSpec, type EventsConfig } from '../sim/events';
import { arr, bool, DataError, int, num, obj, status, str } from './check';

const COLOR = /^#[0-9a-f]{6}$/;

export function validateEvents(v: unknown): EventsConfig {
  const L = 'events', o = obj(v, L, ['status', 'bannerSeconds', 'events', 'landingSites', 'slide', 'engineFire']);
  status(o, L);
  const el = `${L}.events`, e = obj(o.events, el, BIG_EVENTS);
  const extra: Record<string, string[]> = { separation: ['breaches', 'tilts'], stampede: ['animals', 'speed'] };
  const events = {} as Record<string, BigEventSpec & Record<string, number>>;
  for (const id of BIG_EVENTS) {
    const l = `${el}.${id}`, x = obj(e[id], l, ['name', 'bonus', 'ends', 'seconds', ...(extra[id] ?? [])]);
    const spec: BigEventSpec & Record<string, number> = { name: str(x, 'name', l), bonus: num(x, 'bonus', l, 0, 1e6), ends: bool(x, 'ends', l), seconds: num(x, 'seconds', l, 0, 30) } as BigEventSpec & Record<string, number>;
    for (const k of extra[id] ?? []) spec[k] = k === 'speed' ? num(x, k, l, 0.5, 30) : int(x, k, l, 1, 50);
    if (spec.ends && spec.seconds <= 0) throw new DataError(`${l}.seconds: an ending needs time for its cinematic`);
    events[id] = spec;
  }
  const sl = `${L}.slide`, s = obj(o.slide, sl, ['length', 'height', 'color', 'knockSpeed', 'seconds']);
  const fl = `${L}.engineFire`, f = obj(o.engineFire, fl, ['turbulence', 'announcement', 'glow']);
  const c = (x: Record<string, unknown>, k: string, l: string) => { const v2 = str(x, k, l); if (!COLOR.test(v2)) throw new DataError(`${l}.${k}: expected #rrggbb (lower case)`); return v2; };
  return {
    bannerSeconds: num(o, 'bannerSeconds', L, 0.5, 10),
    events: events as unknown as EventsConfig['events'],
    landingSites: arr(o, 'landingSites', L, 1).map((x, i) => { if (typeof x !== 'string' || !x) throw new DataError(`${L}.landingSites[${i}]: expected text`); return x; }),
    slide: { length: num(s, 'length', sl, 0.5, 5), height: num(s, 'height', sl, 0.3, 2.4), color: c(s, 'color', sl), knockSpeed: num(s, 'knockSpeed', sl, 0, 20), seconds: num(s, 'seconds', sl, 1, 120) },
    engineFire: { turbulence: num(f, 'turbulence', fl, 0, 1), announcement: str(f, 'announcement', fl), glow: c(f, 'glow', fl) },
  };
}
export const eventsConfig = validateEvents(raw);
