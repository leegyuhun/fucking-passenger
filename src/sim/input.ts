// Input state (pure). The game layer feeds DOM events in; the game loop reads axes and takes presses out.
// Floating joystick: the stick appears where the finger lands (inside the stick zone) and follows that one pointer.
// Every way the player can lose the finger or the keyboard (finger lifted, pointer cancelled, window blur, pagehide,
// tab hidden) calls resetInput, so nothing stays pressed.

export class Stick {
  pointer: number | null = null;
  x = 0; y = 0; anchorX = 0; anchorY = 0;
  constructor(readonly radius: number, readonly deadZone: number) {}
  start(id: number, x: number, y: number): boolean {
    if (this.pointer !== null) return false;
    this.pointer = id; this.anchorX = x; this.anchorY = y; this.x = this.y = 0;
    return true;
  }
  update(id: number, x: number, y: number): void {
    if (id !== this.pointer) return;
    const dx = (x - this.anchorX) / this.radius, dy = (y - this.anchorY) / this.radius, m = Math.hypot(dx, dy);
    if (!Number.isFinite(m) || m <= this.deadZone) { this.x = this.y = 0; return; }
    const out = Math.min(1, (m - this.deadZone) / (1 - this.deadZone));
    this.x = dx / m * out; this.y = dy / m * out;
  }
  release(id: number): void { if (id === this.pointer) this.reset(); }
  reset(): void { this.pointer = null; this.x = this.y = 0; }
}

/** PC keys (KeyboardEvent.code) → actions. PRD 6.2: WASD move, Space jump, E situation, V view; mouse buttons are
 *  mapped by the game layer (left = hit, right = grab/throw). */
export const KEY_ACTIONS: Readonly<Record<string, Action>> = Object.freeze({
  Space: 'jump', KeyE: 'situation', KeyV: 'view',
});
export type Action = 'jump' | 'situation' | 'view' | 'grab' | 'hit';
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
export const isMoveKey = (code: string): boolean => MOVE_KEYS.has(code);

export interface InputState {
  stick: Stick;
  keys: Set<string>;
  /** Look pointer (touch drag in the look zone) and the drag not applied yet, in CSS px. */
  lookPointer: number | null; lookX: number; lookY: number; lookDx: number; lookDy: number;
  /** Presses not taken yet by the game loop. */
  presses: Record<Action, number>;
}

export function newInput(radius: number, deadZone: number): InputState {
  return { stick: new Stick(radius, deadZone), keys: new Set(), lookPointer: null, lookX: 0, lookY: 0, lookDx: 0, lookDy: 0, presses: { jump: 0, situation: 0, view: 0, grab: 0, hit: 0 } };
}

/** Clears everything held: stick, keys, look drag and pending presses. */
export function resetInput(s: InputState): void {
  s.stick.reset(); s.keys.clear(); s.lookPointer = null; s.lookDx = 0; s.lookDy = 0;
  for (const k of Object.keys(s.presses) as Action[]) s.presses[k] = 0;
}

/** Movement axes (screen right, screen down): the stick while a finger holds it, otherwise the keys. */
export function moveAxes(s: InputState, out: { x: number; y: number }): { x: number; y: number } {
  if (s.stick.pointer !== null) { out.x = s.stick.x; out.y = s.stick.y; return out; }
  const k = s.keys;
  let x = Number(k.has('KeyD') || k.has('ArrowRight')) - Number(k.has('KeyA') || k.has('ArrowLeft'));
  let y = Number(k.has('KeyS') || k.has('ArrowDown')) - Number(k.has('KeyW') || k.has('ArrowUp'));
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  out.x = x; out.y = y;
  return out;
}

/** Takes one waiting press of an action (true once per press). */
export function takePress(s: InputState, a: Action): boolean {
  if (s.presses[a] <= 0) return false;
  s.presses[a]--;
  return true;
}

/** Takes the look drag accumulated since the last frame. */
export function takeLook(s: InputState, out: { dx: number; dy: number }): { dx: number; dy: number } {
  out.dx = s.lookDx; out.dy = s.lookDy; s.lookDx = 0; s.lookDy = 0;
  return out;
}
