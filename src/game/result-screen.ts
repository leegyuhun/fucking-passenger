// Round result (S6, PRD 2.1 step 5): how the round ended, the chaos score, best combo, longest chain and counts, and
// "한 판 더" (a new round). Shown after the highlights. Touch targets ≥ 44 px.
export const RESULT_TEXT = Object.freeze({
  score: '카오스 점수', combo: '최고 콤보', chain: '최장 연쇄', knockouts: '기절시킨 사람', broken: '부순 물건', gone: '창밖으로 보낸 것',
  again: '한 판 더', missions: '미션', events: '대형 이벤트', none: '없음',
  combos: (n: number) => `${n}콤보`, chainSteps: (n: number) => `${n}단계`, count: (n: number) => `${n}`,
});

export interface RoundResult {
  ending: string; score: number; bestCombo: number; deepest: number; knockouts: number; broken: number; gone: number;
  /** S7: the round's missions (done or not) and the big events seen. */
  missions: readonly { text: string; done: boolean }[]; events: readonly string[];
}

export interface ResultScreen {
  show(r: RoundResult): void;
  visible(): boolean;
  dispose(): void;
}

export function installResultScreen(doc: Document, onAgain: () => void): ResultScreen {
  const root = doc.createElement('div'); root.id = 'result'; root.hidden = true;
  const card = doc.createElement('div'); card.className = 'result-card';
  const title = doc.createElement('h2'), big = doc.createElement('div'), list = doc.createElement('dl'), again = doc.createElement('button');
  const goals = doc.createElement('ul'); goals.className = 'result-missions';
  big.className = 'result-score'; again.className = 'result-again'; again.type = 'button'; again.textContent = RESULT_TEXT.again;
  card.append(title, big, list, goals, again); root.append(card); doc.body.append(root);
  again.addEventListener('click', onAgain);
  const row = (k: string, v: string) => { const dt = doc.createElement('dt'), dd = doc.createElement('dd'); dt.textContent = k; dd.textContent = v; list.append(dt, dd); };
  return {
    show(r) {
      title.textContent = r.ending;
      big.innerHTML = '';
      const label = doc.createElement('span'); label.textContent = RESULT_TEXT.score;
      const value = doc.createElement('strong'); value.textContent = r.score.toLocaleString('ko-KR');
      big.append(label, value);
      list.innerHTML = '';
      row(RESULT_TEXT.combo, RESULT_TEXT.combos(r.bestCombo)); row(RESULT_TEXT.chain, RESULT_TEXT.chainSteps(r.deepest));
      row(RESULT_TEXT.knockouts, RESULT_TEXT.count(r.knockouts)); row(RESULT_TEXT.broken, RESULT_TEXT.count(r.broken)); row(RESULT_TEXT.gone, RESULT_TEXT.count(r.gone));
      row(RESULT_TEXT.events, r.events.length ? r.events.join(', ') : RESULT_TEXT.none);
      goals.replaceChildren();
      for (const m of r.missions) { const li = doc.createElement('li'); li.textContent = m.text; li.className = m.done ? 'done' : ''; goals.append(li); }
      root.hidden = false;
    },
    visible: () => !root.hidden,
    dispose() { root.remove(); },
  };
}
