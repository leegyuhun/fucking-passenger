# Sprint 9 — graphics, camera and UI quality (no new features)

## 요청 원문 / Request (verbatim, 2026-12-15)

````
지금 그래픽이 임시 도형 수준이라 못 봐주겠어. 기능 추가는 멈추고 "그래픽·카메라·UI 퀄리티 스프린트"로 아래를 처리해줘. 목표 톤은 밝은 카툰 로우폴리(Human Fall Flat, Totally Reliable Delivery Service 느낌), 피 없는 슬랩스틱.
[1. 에셋 교체] 사람 캐릭터: 구/캡슐 조립 대신 CC0 로우폴리 리깅 캐릭터(Quaternius, Kenney 등)를 glTF로 가져와서 걷기·뛰기·맞기·기절 애니메이션 연결. 승객 유형별로 옷 색, 머리 모양, 체형 바리에이션. 라이선스는 docs/ASSETS.md에 출처와 함께 기록 / 기내: 좌석(쿠션 굴곡, 팔걸이, 헤드레스트, 베벨), 머리 위 짐칸, 창문(창틀+블라인드), 통로 카펫, 천장 조명 패널, 카트, 병·컵 같은 소품을 제대로 된 모델로 교체. 박스 하나짜리 오브젝트 금지 / 바닥·좌석·벽에 단색 대신 은은한 텍스처나 버텍스 컬러 그라데이션
[2. 렌더링] 안티앨리어싱 켜고 devicePixelRatio 최대 2, 품질 설정 3단계에 연동 / ACES 톤매핑, sRGB 감마, 환경광(IBL 또는 반구광) + 방향광 그림자(소프트), SSAO / 머리카락·얼굴 경계 깨짐(z-fighting, 계단 현상) 해결
[3. 카메라] 3인칭은 어깨 너머 시점, 캐릭터가 화면 높이 1/3 이하로 보이게 거리 조정 / 카메라 충돌 시 앞으로 당기기, 카메라와 캐릭터 사이 물체·NPC 반투명, 카메라가 물체 속에 들어가 화면이 한 색으로 덮이는 일 절대 없게 / 1인칭은 팔이 보이게, 근거리 클리핑 정리
[4. UI 정리] 화면 위 카드는 동시에 하나만 (우선순위: 이벤트 배너 > 튜토리얼 > 미션 안내). 튜토리얼 중엔 하단 조작 힌트 숨김 / 미션 카드는 시작 시 3초 표시 후 상단 HUD로 접힘 / 이벤트 배너는 작게, 1.5초 후 자동 사라짐, 화면 중앙 가리지 않기 / 하단 버튼은 safe-area 안에 완전히 들어오게. 점프 버튼 잘림 수정 / 세로·가로 둘 다 확인
[5. 검수 방법] 고칠 때마다 Playwright로 세로(390x844)와 가로(844x390), 1인칭·3인칭 각각 스크린샷 찍어서 직접 보고 확인해 / 확인 항목: 도형 티 나는 오브젝트 없음, 계단 현상 없음, 카메라 박힘 없음, UI 겹침 없음, 버튼 잘림 없음 / 최종 스샷은 docs/sprints/해당 스프린트/ 에 저장하고 NOTES에 전후 비교 기록 / npm run check 통과 후 커밋, 푸시
````

**Decision recorded:** AGENTS.md said "there is no separate art Sprint (decided 2026-12-14)". The user now asks for
one, so this is S9 (ROADMAP: the old "S9+" row is now S10+). The per-Sprint art rule stays for everything after it;
AGENTS.md and ROADMAP say so.

## 계획 / Plan
Done when: screenshots in portrait 390×844 and landscape 844×390, 1st and 3rd person, show no box-like object, no
jagged edges, no camera inside geometry, no overlapping UI and no cut-off button. Phone look check by the user.

## 바꾼 것 / Changed

### 1. Assets
- **Characters:** Kenney *Mini Characters 2.0* (CC0, [docs/ASSETS.md](../../ASSETS.md)), 13 rigged low-poly models
  plus 12 clips, prepared by `tools/prepare_characters.mjs` into `public/models/characters/` (1.5 MB).
  - The skeleton (torso, head, arms, legs) maps one-to-one to the sim's six parts, so physics, ragdolls and the replay
    are unchanged. Each bone's mesh is refitted at load to the part sizes in `data/character.json`
    (`src/sim/rig.ts` `fitBones`). The bones are driven from the part transforms every frame.
  - Animation is computed in the pure sim (`src/sim/animator.ts`) and becomes the same part transforms the old poses
    produced: idle, walk → run blended by speed, sit (hands on the lap), jump, fall, carry with both arms, punch,
    throw.
  - A hit stays the physics reaction (startle, then a ragdoll). A knock-out stays the ragdoll with X eyes and stars.
  - Variation per passenger type: the model (face, hair, clothes), body width (0.9–1.2), shirt colour (crew red, and
    others), and a pilot cap (`data/npcs.json` looks).
- **Cabin** (`src/game/cabin-models.ts`, vertex-coloured meshes from `src/game/mesh-kit.ts`):
  - seats with bulging cushions, frames, legs and shared armrests;
  - seat backs with headrest cover, tray and pocket;
  - bins with PSU lamps and call buttons;
  - windows with bezel, sky panel and blind;
  - a carpet texture with an aisle runner;
  - ceiling panels with light coves;
  - galley counters with drawers, toilet and sink, cockpit console.
  - Every surface has a soft bottom-to-top gradient; the carpet, seat fabric and floors have subtle canvas patterns.
- **Props:** every object type is one bevelled model built from its data parts (`objects-view.ts`). Debris pieces are
  bevelled too. Bin doors are curved panels with a recessed latch. The cockpit, exit doors, masks, fire, slide and
  blanket (`plane-view.ts`) are bevelled meshes; no primitive box is left on screen.

### 2. Rendering (`src/game/scene.ts`, `data/quality.json`)
- Pixel ratio per quality level: 1 / 1.5 / 2, capped by `devicePixelRatio`. MSAA is on by default.
- Lighting:
  - ACES tone mapping and sRGB output;
  - image-based ambient light from a procedural sky cube;
  - a warm key light with soft PCF shadows (mid 1024 px, high 2048 px) and a fill light.
- High quality adds SSAO and 4× MSAA through a post-processing frame (`postFx`).
- Fix: the key light's angle was set as a rotation, not as the sun's height. The sun stood 28° above the horizon, and
  seats and heads threw stripes across the aisle and over the characters. It now stands at the intended 62°.
- Faces are part of the model texture (no separate eye planes to z-fight). State marks (wide eyes, X eyes) sit a few
  millimetres in front of the face.

### 3. Camera (`data/camera.json`, `src/sim/camera.ts`)
- 3rd person over the right shoulder (0.55 m portrait, 0.6 m landscape), 4.4 m / 4.2 m back, pitch −9° / −8° under
  the 2.4 m ceiling. The character takes about a third of the screen height or less.
- `nearFade` 0.8 m: seats and bins near the camera fade, objects near it hide; passengers within `peopleNearFade`
  1.6 m of the camera or within `peopleClearance` 0.5 m of the camera-to-player line fade too (a seated head under
  the camera filled the bottom of the portrait view). The pull-in in front of
  walls is unchanged. The camera never ends up inside something that fills the screen with one colour.
- The economy rear space grew from 2.4 to 3.6 m (`data/cabin.json`), so the camera fits at full distance behind the
  start point. The start point, the rows and everything placed by row did not move.
- 1st person: the player's own model arms at the bottom corners, drawn at 0.62× so they read as arms. They reach
  forward for a punch or a throw and lift while carrying. Near clip 0.05 m.

### 4. UI
- One card at a time (`src/sim/card-slot.ts`): event banner > guide > start card. A covered guide card steps aside
  and keeps counting; the start card waits and its time does not run.
- The control hint hides while the guide or a banner shows. It sits low, above the cluster in portrait and along the
  bottom in landscape, not mid-screen.
- Start card: 3 s, then it folds into the score pill's "미션 n/3", which pulses.
- Banner: small, under the top row, 1.5 s.
- In landscape the guide card sits top-left under the score pill, so the way ahead stays clear.
- Buttons:
  - the layout follows the visible viewport (`visualViewport`);
  - the bottom row keeps at least `minBottomInsetPx` (12 px) plus the edge margin under it even when the browser
    reports no safe-area inset (the cut-off jump button).

## 전후 비교 / Before → after (screenshots in this folder)
`before/` = the S8 build, `after/` = this Sprint. Same spots and names (`<orientation>-<3p|1p>-<spot>.png`, spots
start / aisle / seats / back / galley), taken with `node tests/browser/shots.mjs <dir> <quality>` (headless Chromium,
SwiftShader, device pixel ratio 2).

| Item | Before (S8) | After (S9) |
|---|---|---|
| Characters | spheres and capsules, flat colours, block arms | rigged models with faces, hair and clothes; walk, run, sit and carry clips; body and shirt variations |
| Seats | boxes | bulging cushions, headrests with covers, armrests, trays, legs, soft gradient |
| Floor, walls, ceiling | flat single colours | patterned carpet with runner, gradients, ceiling panels with light coves |
| Windows | a blue box | bezel, sky with clouds, blind |
| Props | coloured boxes | bevelled models |
| Light | flat, no tone mapping | ACES, IBL ambient, soft key-light shadows, SSAO on high |
| 3rd-person camera | 2.7 m, the character filled half the portrait screen | 4.4 m over the shoulder, the character about 1/3 high |
| 1st person | two box arms | the player's own arms, smaller, at the bottom corners |
| Cards | the guide and the start card stacked; the hint mid-screen | one card at a time; the hint low; the start card folds into the HUD |
| Buttons | bottom row at 16 px from the edge | at least 28 px from the visible bottom |

## 확인한 것 / Checked
- Screenshots after every fix (`tests/browser/shots.mjs`, portrait and landscape × 1st and 3rd person), looked at
  one by one. Found and fixed along the way:
  - stripes across the aisle (the key-light angle);
  - seated passengers' arms out over the aisle (the sit clip's arms; now on the lap);
  - the character at almost half the screen (the camera distance);
  - a seated head under the camera filling the bottom of the portrait view (the people fades);
  - the hint bar mid-screen;
  - the guide card over the way ahead in landscape;
  - huge 1st-person arms.
- Final set in `after/` at the high level. The checklist:
  - no box-like object;
  - no jagged edges (MSAA on every level, plus 4× in the post frame on high);
  - the camera never inside geometry;
  - one card at a time;
  - every button inside the screen with room below.
- `npm run check` passes:
  - 224 unit tests (new: `tests/unit/rig.test.ts` covers joints ↔ part layout, model → game frame, clip sampling,
    masked mixing, model fit, animator sit / cross-fade / punch / carry, card priority; layout bottom room; data
    validation of the new keys);
  - tools tests 16 (new: `tools/prepare_characters.test.mjs`).
- `npm run test:browser` 75/75. Two later runs, after only the passenger-fade change, each had one different
  wall-clock check fail:
  - 74/75 with "past 50 %: crew and security come after the player" (stage 2, not 1: more incidents during the wait);
  - 74/75 with "the knocked-out passenger gets up again after a while" (not within 30 s).
  Neither touches what changed. Like the S8 throw check, they depend on the headless frame rate; watch them.
- Smoke changes:
  - the start card waits while the guide shows (new check);
  - the camera may look through a doorway into the next zone but never leaves the plane (the check used the economy
    bounds);
  - every check opens with `?lite=1` (see below).

### Performance note
The new look is about four times heavier for the headless software renderer (SwiftShader: ~2 fps against ~8 before
at the default level). The costs are spread: more triangles, image-based light, skinned characters, textured floors.
- Cheap levers already taken:
  - bevels at one segment (the cabin went from ~465k to ~236k triangles);
  - no anisotropic filtering.
- The browser checks wait in wall-clock time and the physics runs at most 4 steps a frame. So they now render at a
  small resolution without image-based light (`?lite=1`, checks only; only the picture changes). At that setting they
  run at the old frame rate again.
- A phone GPU is a different class of machine. Per AGENTS, performance is measured when stutter is noticed: if the
  phone check shows stutter, the next levers are image-based light off on 낮음, fewer seat triangles and the shadow
  size. All of them are visual only.

### Data changes worth knowing
- `cabin.rearSpace` 2.4 → 3.6 m: more floor behind the last row. The start point, the rows and everything placed by
  row did not move.
- `events.bannerSeconds` 2.4 → 1.5; `start.cardSeconds` 3.5 → 3.
- `controls.minBottomInsetPx` (12).
- `camera.thirdPerson`: distances, pitches, `nearFade`, `peopleNearFade`, `peopleClearance`.
- `quality.levels.*`: `shadowSize`, `postFx`; 보통 now has shadows.
- No save-structure change: the save keeps the view, quality, FOV and shake as before.

## 플레이 체크 / Look check (pending)
Waiting for the user's look check on a phone. Their words go here verbatim.
