# Sprint 0 — repository, rules, skeleton

## 요청 원문 / Request (verbatim, 2026-12-14)

````
@"/home/leegh/.claude/uploads/eab70f13-7254-4c42-a4f8-1c622635e7c4/17926121-fucking-passenger_PRD.md" https://github.com/leegyuhun/fucking-passenger

빈 레포인데 git_source에 클론해서

첨부한 PRD.md는 새 게임 "Fucking Passenger" 기획서야. Frontline Forge를 베이스로 새 리파지토리 바로 개발 들어갈 수 있게 세팅해서 커밋 푸시해줘. 

[가져올 것]
- PlayCanvas + TypeScript + Vite + vitest + playwright 구성, tsconfig, .gitignore
- 의존성 체커(순환 import 금지, src/sim 순수성 검사)
- data/*.json + 검증기 패턴. 앞으로 동사·태그·규칙·오브젝트·NPC·미션·시작 조건·대형 이벤트 테이블은 전부 이 방식으로
- 플로팅 조이스틱 + WASD 조작, 입력 리셋 처리(손 뗌, blur, pagehide, 탭 숨김)
- AGENTS.md, CLAUDE.md, HARNESS_WORKFLOW: 코드 규칙, 세이브 규칙(버전/마이그레이션/구버전 픽스처 테스트), 플레이 체크, 커밋 조건, 표준 기능(설정 메뉴 "처음부터 하기", 첫 플레이 단계 가이드)은 유지
- 설정 메뉴/튜토리얼은 Frontline Forge S24 구현을 참고 구현으로 지정

[바꿀 것]
- AGENTS.md Product rules를 이 게임에 맞게 다시 써줘:
  · 모바일 웹 세로·가로 둘 다 지원, PC는 WASD + 마우스(PRD 6.2)
  · 1인칭/3인칭 즉시 전환. 기본값은 세로=3인칭, 가로=1인칭(최초 1회만)
  · 3인칭은 벽 충돌 시 카메라 당김 + 가리는 오브젝트 반투명 필수
  · 상황 버튼 1개 + 잡기/던지기, 때리기, 점프 버튼. 화면 회전 시 게임 유지, UI만 재배치
  · 톤: 카툰 슬랩스틱, 피·부상 묘사 없음, 항공사·철도·선사는 가상 브랜드
  · 성능 기준: Galaxy A42 기준은 제거. 중상급 스마트폰 기준, 품질 3단계
  · 첫 플레이 가이드 단계: 이동 → 승객 잡아 던지기 → 상황 버튼으로 짐칸 열기 → 커피 쏟아 미끄러뜨리기 → 3콤보
- 고정 쿼터뷰 추적 카메라 대신 1인칭/3인칭 카메라로 교체하고, docs/design/CONTROLS.md를 새로 작성

[S0 범위 (PRD PART 4)]
- PRD.md는 첨부 파일 그대로(verbatim) 넣기
- ROADMAP.md는 PRD PART 4 마일스톤 기준
- 뼈대: 비행기 일반석 한 구역(좁은 통로 + 좌석 몇 줄, 로우폴리 placeholder), 캐릭터 이동, 1·3인칭 전환 버튼, 3인칭 벽 당김·반투명, 세로/가로 UI 재배치, 설정 버튼
- 카메라·입력 로직은 순수 함수로 분리하고 단위 테스트 작성
- docs/sprints/sprint-000/NOTES.md에 이 요청을 원문 그대로 기록

[마무리]
- npm run check 통과 후 커밋(한글 메시지 + conventional prefix)하고 main에 푸시
- 끝나면 폰에서 세로/가로 돌려가며 통로 걷기, 시점 전환 플레이 체크하는 방법 알려줘
````

## 계획 / Plan
Repository from the Frontline Forge setup (same PlayCanvas/TypeScript/Vite/Vitest/Playwright versions, tsconfig, CI), its
rules rewritten for this game, and a playable S0: one economy section, walking, 1st/3rd person, portrait/landscape
layout, settings, guide. Logic in pure `src/sim/` with unit tests; numbers in `data/`; save v1 with fixtures. Checked by
`npm run check`, `npm run test:browser`, then the user's phone play check.

## 바꾼 것 / Changed
- Setup: `package.json` (scripts `check`, `test:browser`), `tsconfig.json`, `vite.config.mjs` (+ git-ignored
  `vite.allowed-hosts.local.json`), `.gitignore`, `.github/workflows/ci.yml`.
- Rules and docs: `AGENTS.md` (product rules rewritten for this game; code, save, play-check, commit and standard-feature
  rules kept; the Galaxy A42 baseline replaced by mid-to-upper phones with three quality levels), `CLAUDE.md`,
  `docs/HARNESS_WORKFLOW.md`, `ROADMAP.md` (PRD PART 4), `docs/TRACEABILITY.md`, `docs/design/CONTROLS.md` (new),
  `docs/architecture/MODULES.md` (layers and the data-table pattern), `docs/decisions/ADR-001-local-save-v1.md`,
  `tests/README.md`, `PRD.md` (the attachment, byte for byte).
- Checks: `tools/check_dependencies.mjs` (layers main → game → data → sim, save separate; `src/sim` and `src/save`
  purity incl. `Date`/`Math.random`/browser globals; `data/<name>.json` only through `src/data/<name>.ts`, every table
  needs a loader; playcanvas only in game/main; no cycles), `tools/check_data.mjs` (status, finite numbers, product rules
  kept in data), `tools/check_dependencies.test.mjs` (each rule fails on a seeded violation).
- Data + loaders: `data/{movement,input,camera,cabin,controls,quality,tutorial}.json`, `src/data/*.ts`, helpers
  `src/data/check.ts`.
- Pure logic: `src/sim/geom.ts`, `cabin.ts` (8 rows of 3+3 seats, one aisle, bins, windows; parts flagged solid /
  camera-blocking / fading), `movement.ts` (camera-relative walk/run, slide along seats and walls, jump, stand on seat
  cushions, ceiling), `camera.ts` (orientation defaults on first start, look drag, auto-follow, 1st/3rd person poses,
  wall pull, see-through marking, fades, character fade when the camera is close), `input.ts` (floating stick, keys,
  presses, reset), `layout.ts` (portrait/landscape control layout), `tutorial.ts` (PRD PART 3 steps), `quality.ts`.
- Save: `src/save/schema.ts` (v1 preferences: view, quality, FOV, shake; strict parse, migration chain, newer refused),
  `src/game/save-store.ts` (localStorage per channel, corrupt kept aside, restart flag), fixtures in
  `tests/fixtures/save/`.
- Game layer: `src/game/run.ts` (frame loop, no allocation), `scene.ts` (low-poly placeholder cabin, 2.5-head character,
  1st-person arms, opacity), `hud.ts` (situation / grab / hit / jump / view buttons, stick, toast, hint),
  `input-dom.ts` (touch stick and look zones, PC keys, pointer-lock mouse look, resets on lift / cancel / blur / pagehide
  / hidden tab), `settings-menu.ts` (quality 3 levels, view, FOV, shake, 안내 다시 보기, 처음부터 하기 with
  confirmation, 닫기), `tutorial-card.ts`; `src/main.ts`, `index.html`, `src/style.css`.
- The Frontline Forge fixed quarter-view follow camera was not carried over; S0 starts with the 1st/3rd person camera.

## 확인한 것 / Checked
- `npm run check`: typecheck, 78 unit tests, dependency checks (25 modules, 7 tables), data checks, 10 tool tests, build —
  all pass.
- `npm run test:browser` (headless Chromium, SwiftShader, emulated touch; functional only): 27 checks pass, three runs in
  a row. Covered: portrait first start → 3rd person, landscape first start → 1st person; stick drag walks the aisle and
  lifting the finger stops; upper-screen drag turns the camera; camera turned across the seats → seats see-through;
  view button switches at once; rotating 390×844 ↔ 844×390 keeps the game running with the same view and every button on
  screen; walking back into the rear wall pulls the camera in and it never leaves the cabin; reload keeps the chosen view
  and does not show the guide again; settings items, "처음부터 하기" asks first, "취소" changes nothing, confirm erases the
  save and restarts with the orientation default and the guide from step 1; desktop W walks, blur releases a held key,
  V switches the view, Space jumps; no page errors.
- Screenshot review found and fixed: faded seats turned black when they came back (opaque blend set to the wrong mode),
  the spawn point put the 3rd-person camera against the rear wall with the head filling the screen (spawn moved among the
  last rows, camera aim lifted), oversized 1st-person arms, the movement hint over the jump button.
- Play check on a phone: **pending** (the user's words go here verbatim). Phone address: port 8089 on the always-on dev server (`deploy/`; host name in the git-ignored `vite.allowed-hosts.local.json`).

## 결정 / Decisions
- **그래픽 진행 방식 (2026-12-14).** 질문 "그래픽이 여기서 끝이야?"에 세 가지 안(① 지금 S0.5로 다듬기 ② 기능 먼저 하고
  그래픽은 S8 앞에 한 번에 ③ 스프린트마다 그 단계에 나오는 것만 바로 제대로 만들기)을 드렸고, 사용자 답: "3번으로 하자".
  → AGENTS.md "Art per Sprint" 규칙, ROADMAP의 Sprint별 그래픽 열. S0의 상자 객실·캐릭터는 S2(캐릭터), S5(객실)에서 교체.

## 남은 문제 / Open
- Phone play check of walking the aisle in both orientations and switching views (S0 gate).
- Guide steps 2–5 cannot complete yet: their signals come in S1 (throw), S3 (bin, coffee), S4 (combo). Until then a new
  player sees step 2 after walking and can skip.
- Grab / hit / situation buttons only show a toast; kick button for landscape comes with the kick verb (S1+).
- Screen shake has its setting but no effect until there is something to shake (S4).
- Hang and climb (FR-01) are not built; jumping onto seat cushions is.
- Physics engine decision (ammo.js vs Rapier) is S1, recorded as an ADR.
- Box placeholders for the cabin and the player character: replaced in S2 (character) and S5 (cabin) under the art-per-Sprint rule.
- The production bundle is about 1.95 MB (PlayCanvas, 495 kB gzip); code splitting can wait until load time matters.
