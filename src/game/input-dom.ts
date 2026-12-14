// DOM input → the pure input state (src/sim/input.ts). Touch: a finger landing in the stick zone becomes the floating
// stick, one landing in the look zone drags the look. PC (PRD 6.2): WASD move, mouse look (click the game to capture
// the pointer; Esc releases it), left click hit, right click grab/throw, E situation, Space jump, V view.
// Everything held is released when the finger lifts or is cancelled, the window loses focus, the page is hidden or
// left (pagehide), so the player never keeps walking on their own.
import { KEY_ACTIONS, isMoveKey, resetInput, type InputState } from '../sim/input';
import { inRect, type ControlLayout } from '../sim/layout';

export interface DomInputOptions {
  canvas: HTMLCanvasElement; input: InputState; layout: () => ControlLayout;
  edgeMarginCssPx: number; mouseToTouchLook: number;
  onActivity: () => void; onStick: () => void;
}

export function installDomInput(o: DomInputOptions): () => void {
  const { canvas, input } = o;
  const offs: (() => void)[] = [];
  const on = <E extends Event>(t: EventTarget, name: string, fn: (e: E) => void, opts?: AddEventListenerOptions) => { t.addEventListener(name, fn as EventListener, opts); offs.push(() => t.removeEventListener(name, fn as EventListener, opts)); };
  const reset = () => {
    for (const id of [input.stick.pointer, input.lookPointer]) if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    resetInput(input); mouseDown = false; o.onStick();
  };
  let mouseDown = false, lastX = 0, lastY = 0;
  const locked = () => document.pointerLockElement === canvas;

  on<PointerEvent>(canvas, 'pointerdown', (e) => {
    o.onActivity();
    if (e.pointerType === 'mouse') {
      // Right click grabs / throws at any time; the first left click captures the mouse for looking.
      if (e.button === 2) { input.presses.grab++; return; }
      if (!locked()) {
        if (e.button === 0) { mouseDown = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); canvas.requestPointerLock?.()?.catch?.(() => { /* drag look stays */ }); }
        return;
      }
      if (e.button === 0) input.presses.hit++;
      return;
    }
    const l = o.layout(), m = o.edgeMarginCssPx;
    if (input.stick.pointer === null && inRect(l.stickZone, e.clientX, e.clientY)) {
      const x = Math.max(m, Math.min(l.width - m, e.clientX)), y = Math.max(m, Math.min(l.height - m, e.clientY));
      if (input.stick.start(e.pointerId, x, y)) { canvas.setPointerCapture(e.pointerId); input.stick.update(e.pointerId, e.clientX, e.clientY); o.onStick(); }
    } else if (input.lookPointer === null && inRect(l.lookZone, e.clientX, e.clientY)) {
      input.lookPointer = e.pointerId; input.lookX = e.clientX; input.lookY = e.clientY; canvas.setPointerCapture(e.pointerId);
    }
  });
  on<PointerEvent>(canvas, 'pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      if (locked()) { input.lookDx += e.movementX * o.mouseToTouchLook; input.lookDy += e.movementY * o.mouseToTouchLook; }
      else if (mouseDown) { input.lookDx += (e.clientX - lastX) * o.mouseToTouchLook * 2; input.lookDy += (e.clientY - lastY) * o.mouseToTouchLook * 2; lastX = e.clientX; lastY = e.clientY; }
      return;
    }
    if (e.pointerId === input.stick.pointer) { input.stick.update(e.pointerId, e.clientX, e.clientY); o.onStick(); }
    else if (e.pointerId === input.lookPointer) { input.lookDx += e.clientX - input.lookX; input.lookDy += e.clientY - input.lookY; input.lookX = e.clientX; input.lookY = e.clientY; }
  });
  const release = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') { mouseDown = false; return; }
    if (e.pointerId === input.stick.pointer) { input.stick.release(e.pointerId); o.onStick(); }
    if (e.pointerId === input.lookPointer) input.lookPointer = null;
  };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) on<PointerEvent>(canvas, name, release);
  on<Event>(canvas, 'contextmenu', (e) => e.preventDefault());

  on<KeyboardEvent>(window, 'keydown', (e) => {
    if ((e.target as HTMLElement | null)?.closest?.('input,textarea,select,[contenteditable]')) return;
    if (isMoveKey(e.code)) { e.preventDefault(); input.keys.add(e.code); o.onActivity(); return; }
    const a = KEY_ACTIONS[e.code];
    if (a) { e.preventDefault(); if (!e.repeat) input.presses[a]++; o.onActivity(); }
  });
  on<KeyboardEvent>(window, 'keyup', (e) => { input.keys.delete(e.code); });
  on<Event>(window, 'blur', reset);
  on<Event>(window, 'pagehide', reset);
  on<Event>(document, 'visibilitychange', () => { if (document.hidden) reset(); });
  return () => { reset(); if (locked()) document.exitPointerLock(); for (const off of offs) off(); };
}
