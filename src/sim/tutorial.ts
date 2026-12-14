// First-play step guide logic (pure). Reference implementation: Frontline Forge S24 (src/game/tutorial.ts there).
// PRD PART 3: move → grab and throw a passenger → open an overhead bin with the situation button → spill coffee so
// someone slips → a 3 combo, then a closing card. Each step finishes only by doing it (never a tap or a timer); a
// step already done counts as soon as it comes up.

export interface TutorialConfig { moveMeters: number; doneSeconds: number; finishSeconds: number }

export type TutorialStepId = 'move' | 'throw' | 'bin' | 'coffee' | 'combo';
export const TUTORIAL_STEPS: readonly { readonly id: TutorialStepId; readonly title: string; readonly text: string }[] = Object.freeze([
  { id: 'move', title: '이동', text: '화면 왼쪽 아래를 누른 채 끌면 걸어갑니다. PC는 WASD.' },
  { id: 'throw', title: '잡아서 던지기', text: '승객 가까이에서 [잡기]를 누르고, 한 번 더 누르면 던집니다.' },
  { id: 'bin', title: '상황 버튼', text: '짐칸 아래에서 큰 상황 버튼을 누르면 짐칸이 열립니다.' },
  { id: 'coffee', title: '첫 연쇄', text: '커피를 쏟아 바닥을 미끄럽게 만들고, 누군가 미끄러지게 해 보세요.' },
  { id: 'combo', title: '3콤보', text: '3초 안에 사고를 이어서 일으켜 3콤보를 만드세요.' },
]);
export const TUTORIAL_TEXT = Object.freeze({
  skip: '건너뛰기', done: '완료!',
  finishTitle: '준비 완료', finish: '이제 마음대로 해봐. 기장은 조종실에 있어.',
});

/** Which steps happened, and the first one not done yet (-1: all done). */
export class TutorialProgress {
  readonly done = new Uint8Array(TUTORIAL_STEPS.length);
  mark(id: TutorialStepId): void { this.done[TUTORIAL_STEPS.findIndex((s) => s.id === id)] = 1; }
  current(): number { for (let i = 0; i < this.done.length; i++) if (this.done[i] === 0) return i; return -1; }
}

/** Card state over time: the current step, a short "완료!" on a finished step, the closing card, then hidden. */
export class TutorialFlow {
  readonly progress = new TutorialProgress();
  /** Step shown (-1 closing card, -2 hidden). */
  shown = 0; doneLeft = 0; finishLeft = 0; finished = false;
  constructor(private readonly cfg: TutorialConfig) {}
  /** Advances by `dt` seconds; true when what the card shows changed. */
  update(dt: number): boolean {
    if (this.shown === -2) return false;
    if (this.shown === -1) { this.finishLeft -= dt; if (this.finishLeft <= 0) { this.shown = -2; this.finished = true; return true; } return false; }
    if (this.doneLeft > 0) { this.doneLeft -= dt; if (this.doneLeft > 0) return false; this.doneLeft = 0; return this.next(); }
    if (this.progress.done[this.shown] === 1) { this.doneLeft = this.cfg.doneSeconds; if (this.doneLeft > 0) return true; return this.next(); }
    return false;
  }
  private next(): boolean {
    const c = this.progress.current();
    if (c >= 0) this.shown = c; else { this.shown = -1; this.finishLeft = this.cfg.finishSeconds; }
    return true;
  }
  skip(): void { this.shown = -2; this.finished = true; }
}
