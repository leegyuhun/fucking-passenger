// Strict validation helpers for data/*.json. Every data table is loaded by exactly one module in src/data/ named like
// the file (data/cabin.json → src/data/cabin.ts), which validates it with exact keys and ranges and exports the typed
// value. Gameplay code never imports JSON; it imports these modules. tools/check_dependencies.mjs enforces this.

export type Obj = Record<string, unknown>;

export class DataError extends Error {}

export function obj(v: unknown, label: string, keys: readonly string[]): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new DataError(`${label}: expected object`);
  const o = v as Obj;
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw new DataError(`${label}.${k}: unknown field`);
  for (const k of keys) if (!(k in o)) throw new DataError(`${label}.${k}: missing field`);
  return o;
}

export function num(o: Obj, k: string, label: string, lo: number, hi: number): number {
  const v = o[k];
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new DataError(`${label}.${k}: expected ${lo}..${hi}`);
  return v;
}

export function int(o: Obj, k: string, label: string, lo: number, hi: number): number {
  const v = num(o, k, label, lo, hi);
  if (!Number.isInteger(v)) throw new DataError(`${label}.${k}: expected an integer`);
  return v;
}

export function oneOf<T extends string>(o: Obj, k: string, label: string, values: readonly T[]): T {
  const v = o[k];
  if (typeof v !== 'string' || !values.includes(v as T)) throw new DataError(`${label}.${k}: expected one of ${values.join(', ')}`);
  return v as T;
}

export function bool(o: Obj, k: string, label: string): boolean {
  const v = o[k];
  if (typeof v !== 'boolean') throw new DataError(`${label}.${k}: expected boolean`);
  return v;
}

/** Every table carries a non-empty status (PROVISIONAL, APPROVED …). */
export function status(o: Obj, label: string): string {
  const v = o.status;
  if (typeof v !== 'string' || v === '') throw new DataError(`${label}.status: expected a non-empty string`);
  return v;
}
