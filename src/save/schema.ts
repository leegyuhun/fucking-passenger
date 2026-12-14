// Save schema v1 (pure: imports nothing outside src/save/, no browser globals). AGENTS.md save rules: every change to
// the stored structure bumps SAVE_VERSION, adds a migration from the previous version to MIGRATIONS, and adds an
// old-version fixture test (tests/fixtures/save/, tests/unit/save.test.ts).
//
// v1 (S0): device preferences that must survive a reload. `view` is null until the first start picks the orientation
// default (PRD 6.1: portrait 3rd person, landscape 1st person, first start only), then the player's choice.

export const SAVE_VERSION = 1;
export type SaveChannel = 'dev' | 'release';
export type SavedView = 'first' | 'third';
export type SavedQuality = 'low' | 'mid' | 'high';

export interface SaveV1 {
  schemaVersion: 1;
  prefs: { view: SavedView | null; quality: SavedQuality; fovDeg: number; shake: boolean };
}
export type Save = SaveV1;

/** Bounds of stored values (structural sanity, not tunables). */
export const FOV_RANGE = Object.freeze({ min: 50, max: 110 });

export function defaultSave(quality: SavedQuality, fovDeg: number): Save {
  return { schemaVersion: 1, prefs: { view: null, quality, fovDeg, shake: true } };
}

/** n → n+1 migrations. v1 is the first version, so the chain is empty; v2 adds `2: (v1) => v2` here. */
export const MIGRATIONS: Readonly<Record<number, (old: Record<string, unknown>) => Record<string, unknown>>> = Object.freeze({});

export type LoadResult =
  | { status: 'loaded'; save: Save; from: number }
  | { status: 'corrupt'; reason: string }
  | { status: 'newer'; version: number };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function exactKeys(o: Record<string, unknown>, keys: readonly string[], label: string): string | null {
  for (const k of Object.keys(o)) if (!keys.includes(k)) return `${label}.${k}: unknown field`;
  for (const k of keys) if (!(k in o)) return `${label}.${k}: missing field`;
  return null;
}

/** Strict v1 check: exact keys and valid values. Returns the reason it fails, or null. */
export function checkV1(o: Record<string, unknown>): string | null {
  const top = exactKeys(o, ['schemaVersion', 'prefs'], 'save'); if (top) return top;
  if (o.schemaVersion !== 1) return 'save.schemaVersion: expected 1';
  const p = o.prefs; if (!isObject(p)) return 'save.prefs: expected object';
  const keys = exactKeys(p, ['view', 'quality', 'fovDeg', 'shake'], 'save.prefs'); if (keys) return keys;
  if (p.view !== null && p.view !== 'first' && p.view !== 'third') return 'save.prefs.view';
  if (p.quality !== 'low' && p.quality !== 'mid' && p.quality !== 'high') return 'save.prefs.quality';
  if (typeof p.fovDeg !== 'number' || !Number.isFinite(p.fovDeg) || p.fovDeg < FOV_RANGE.min || p.fovDeg > FOV_RANGE.max) return 'save.prefs.fovDeg';
  if (typeof p.shake !== 'boolean') return 'save.prefs.shake';
  return null;
}

/** Parses stored text: migrates older versions step by step, refuses newer versions (never overwritten), reports
 *  anything else as corrupt. */
export function parseSave(text: string): LoadResult {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { status: 'corrupt', reason: 'not JSON' }; }
  if (!isObject(raw)) return { status: 'corrupt', reason: 'expected object' };
  const v = raw.schemaVersion;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1) return { status: 'corrupt', reason: 'schemaVersion' };
  if (v > SAVE_VERSION) return { status: 'newer', version: v };
  let cur: Record<string, unknown> = raw;
  for (let n = v + 1; n <= SAVE_VERSION; n++) {
    const step = MIGRATIONS[n];
    if (!step) return { status: 'corrupt', reason: `no migration to v${n}` };
    cur = step(cur);
  }
  const bad = checkV1(cur);
  return bad ? { status: 'corrupt', reason: bad } : { status: 'loaded', save: cur as unknown as Save, from: v };
}

export const serializeSave = (s: Save): string => JSON.stringify(s);
