// Save storage (localStorage; PRD FR-14 local save) and the settings menu's "처음부터 하기" restart flag.
// Reference: Frontline Forge S24 (src/game/save-config.ts there). The restart is a per-channel flag; the next boot
// deletes that channel's save **before opening it** (deleting during play would let a later write put it back), then
// clears the flag and the "guide seen" flag. The store is injected so tests use an in-memory double.
import { defaultSave, parseSave, serializeSave, type Save, type SaveChannel } from '../save/schema';

export interface KeyValueStore { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }

export const saveKey = (ch: SaveChannel): string => `fucking-passenger-save-${ch}`;
export const restartKey = (ch: SaveChannel): string => `fucking-passenger-restart-${ch}`;
export const tutorialKey = (ch: SaveChannel): string => `fucking-passenger-tutorial-${ch}`;
export const corruptKey = (ch: SaveChannel): string => `fucking-passenger-save-${ch}-corrupt`;

/** The dev server saves apart from built pages (`vite build`), so testing never touches a played save. */
export function buildChannel(env: { DEV: boolean } = import.meta.env): SaveChannel { return env.DEV ? 'dev' : 'release'; }

/** The browser store, or null when storage is blocked (private mode, disabled cookies). */
export function browserStore(): KeyValueStore | null {
  try { const s = globalThis.localStorage; s.getItem('probe'); return s; } catch { return null; }
}

export function requestRestart(store: KeyValueStore | null, ch: SaveChannel): boolean {
  if (!store) return false;
  try { store.setItem(restartKey(ch), '1'); return store.getItem(restartKey(ch)) === '1'; } catch { return false; }
}

export type OpenStatus = 'new' | 'loaded' | 'migrated' | 'corrupt' | 'newer' | 'restarted' | 'nostorage';
export interface OpenedSave { save: Save; status: OpenStatus; /** false: never write (a newer version is kept as is, or no storage). */ writable: boolean }

/** Boot: apply a pending restart, then read and migrate. A corrupt save is kept under `…-corrupt` and play starts
 *  fresh; a save from a newer build is left untouched and this session does not write. */
export function openSave(store: KeyValueStore | null, ch: SaveChannel, defaults: () => Save): OpenedSave {
  if (!store) return { save: defaults(), status: 'nostorage', writable: false };
  let restarted = false;
  try {
    if (store.getItem(restartKey(ch)) === '1') {
      store.removeItem(saveKey(ch)); store.removeItem(tutorialKey(ch)); store.removeItem(restartKey(ch)); restarted = true;
    }
    const text = store.getItem(saveKey(ch));
    if (text === null) return { save: defaults(), status: restarted ? 'restarted' : 'new', writable: true };
    const r = parseSave(text);
    if (r.status === 'loaded') return { save: r.save, status: r.from < r.save.schemaVersion ? 'migrated' : 'loaded', writable: true };
    if (r.status === 'newer') return { save: defaults(), status: 'newer', writable: false };
    store.setItem(corruptKey(ch), text);
    return { save: defaults(), status: 'corrupt', writable: true };
  } catch {
    return { save: defaults(), status: 'nostorage', writable: false };
  }
}

export function writeSave(store: KeyValueStore | null, ch: SaveChannel, opened: OpenedSave): boolean {
  if (!store || !opened.writable) return false;
  try { store.setItem(saveKey(ch), serializeSave(opened.save)); return true; } catch { return false; }
}

export const tutorialSeen = (store: KeyValueStore | null, ch: SaveChannel): boolean => { try { return store?.getItem(tutorialKey(ch)) === 'done'; } catch { return false; } };
export const rememberTutorial = (store: KeyValueStore | null, ch: SaveChannel): void => { try { store?.setItem(tutorialKey(ch), 'done'); } catch { /* shown again next time */ } };

export { defaultSave };
