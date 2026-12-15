// Browser smoke check of the built game (npm run test:browser builds first). Headless Chromium with SwiftShader and
// emulated touch: it is a functional check, not device or performance evidence. Screenshots go to
// docs/sprints/sprint-008/evidence/ (git-ignored).
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { preview } from 'vite';

const evidence = resolve(process.env.FP_EVIDENCE || 'docs/sprints/sprint-008/evidence');
await mkdir(evidence, { recursive: true });
const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'silent' });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [], errors = [];
const check = (ok, name, detail = '') => { results.push({ ok, name }); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) process.exitCode = 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Checks before S7 run on the data's own start (`?start=data`: first weather and time of day, the passengers as placed);
// the S7 checks open a random start. Every check renders light (`lite=1`: a small render resolution, no image-based
// light; S9) so the software renderer keeps the frame rate the timings below were written for.
async function open(viewport, touch, storage, random = false) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, storageState: storage });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const q = url.includes('?') ? '&' : '?';
  await page.goto(random ? `${url}${q}lite=1` : `${url}${q}start=data&lite=1`);
  await page.waitForFunction(() => window.__fp && window.__fp.snapshot().frame > 5, null, { timeout: 30000 });
  return { ctx, page, snap: () => page.evaluate(() => window.__fp.snapshot()) };
}
async function touchDrag(page, from, to, holdMs, id = 1) {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x, y) => [{ x, y, id }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from[0], from[1]) });
  const steps = 8;
  for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps) }); await sleep(16); }
  await sleep(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
const tapButton = async (page, id) => { const r = (await page.evaluate(() => window.__fp.snapshot().layout)).buttons[id]; await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2); await sleep(150); };
// Presses are taken by the next game frame; headless frames are slow, so wait for the state instead of a fixed time.
const waitMode = (page, mode) => page.waitForFunction((m) => window.__fp.snapshot().mode === m, mode, { timeout: 5000 }).catch(() => {});
const inside = (l) => Object.values(l.buttons).every((r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= l.width && r.y + r.h <= l.height);

try {
  // ── Portrait phone, first start ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true);
    let s = await snap();
    check(s.mode === 'third' && s.orientation === 'portrait', 'first start in portrait: 3rd person', `${s.mode}/${s.orientation}`);
    check(s.save === 'new' && s.tutorial === 'move', 'fresh profile: new save, guide at step 1 (move)', `${s.save}/${s.tutorial}`);
    check(await page.locator('#tutorial').isVisible() && await page.locator('#settings-toggle').isVisible(), 'guide card and settings button are visible');
    check(!s.pulled && s.avatarOpacity === 1, 'spawn: the 3rd-person camera has room behind the player', `distance ${s.cameraDistance.toFixed(2)} m`);
    await page.screenshot({ path: `${evidence}/portrait-3p-start.png` });
    const z0 = s.z;
    // Hold the stick until 3 m are walked (headless frames are slow and long frames are clamped).
    // Headless frames are slow: drag again (up to three times) until 2 m are walked.
    for (let k = 0; k < 3 && z0 - (await snap()).z <= 2; k++) await touchDrag(page, [90, 720], [90, 640], 2600, 30 + k);
    s = await snap();
    check(z0 - s.z > 2 && Math.abs(s.x) < 0.5, 'stick drag up walks up the aisle', `moved ${(z0 - s.z).toFixed(2)} m, x ${s.x.toFixed(2)}`);
    // Step 1 needs 3 m walked in all; on a slow frame rate walk back down the aisle for the rest.
    for (let k = 0; k < 3 && (await snap()).tutorial === 'move'; k++) await touchDrag(page, [90, 720], [90, 800], 1500, 40 + k);
    await page.waitForFunction(() => window.__fp.snapshot().tutorial === 'throw', null, { timeout: 15000 }).catch(() => {});
    s = await snap();
    check(s.tutorial === 'throw', 'walking finishes guide step 1 and shows step 2', s.tutorial);
    const z1 = s.z; await sleep(400); s = await snap();
    check(Math.abs(s.z - z1) < 1e-3, 'lifting the finger stops the player');
    const yaw0 = s.yawDeg;
    await touchDrag(page, [200, 250], [300, 250], 100, 2);
    s = await snap();
    check(Math.abs(s.yawDeg - yaw0) > 10, 'dragging the upper screen turns the camera', `${(s.yawDeg - yaw0).toFixed(1)}°`);
    await page.screenshot({ path: `${evidence}/portrait-3p-looked.png` });
    // Turn the camera toward the seats: they fade when they hide the player.
    // (Where the drag ends depends on the frame rate: keep turning a quarter at a time until seats come between.)
    await touchDrag(page, [200, 250], [200 + 360, 250], 100, 3);
    for (let k = 0; k < 4; k++) {
      const hid = await page.waitForFunction(() => { const q = window.__fp.snapshot(); return q.faded > 0 || q.pulled; }, null, { timeout: 3000 }).then(() => true, () => false);
      if (hid) break;
      await touchDrag(page, [200, 250], [290, 250], 100, 3);
    }
    s = await snap();
    await page.screenshot({ path: `${evidence}/portrait-3p-side.png` });
    check(s.faded > 0 || s.pulled, 'camera turned across the seats: pulled in or seats see-through', `faded ${s.faded}, pulled ${s.pulled}, player ${s.x.toFixed(2)},${s.z.toFixed(2)} yaw ${s.yawDeg.toFixed(0)} camera ${JSON.stringify(s.camera)} score ${s.score.total}`);
    await tapButton(page, 'view'); await waitMode(page, 'first');
    s = await snap();
    check(s.mode === 'first', 'view button: 3rd → 1st person at once', s.mode);
    await page.screenshot({ path: `${evidence}/portrait-1p.png` });
    // Turn the phone: the game keeps running, only the controls move.
    const f0 = s.frame;
    await page.setViewportSize({ width: 844, height: 390 });
    await sleep(600); s = await snap();
    check(s.orientation === 'landscape' && s.mode === 'first' && s.frame > f0 + 10, 'rotate to landscape: game keeps going, view unchanged', `${s.orientation}/${s.mode}, +${s.frame - f0} frames`);
    check(inside(s.layout), 'landscape: every button on screen');
    await page.screenshot({ path: `${evidence}/landscape-1p.png` });
    await tapButton(page, 'view'); await waitMode(page, 'third'); s = await snap();
    check(s.mode === 'third', 'landscape view button: back to 3rd person');
    await page.screenshot({ path: `${evidence}/landscape-3p.png` });
    // Walk backward into a bulkhead in 3rd person: whatever the auto-follow does, the camera never leaves the plane (it
    // may look through a doorway into the next zone).
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(300);
    const cams = [];
    const watch = setInterval(() => { snap().then((v) => cams.push(v)).catch(() => {}); }, 100);
    await touchDrag(page, [90, 640], [90, 760], 3000, 4);
    clearInterval(watch); s = await snap(); cams.push(s);
    const out = cams.filter((v) => v.mode === 'third' && !(Math.abs(v.camera.x) < v.cabin.halfWidth && v.camera.y > 0 && v.camera.y < v.cabin.height && v.camera.z > v.cabin.zMin && v.camera.z < v.cabin.zMax));
    check(out.length === 0 && cams.some((v) => v.pulled), 'walking back into a bulkhead: the camera is pulled in and never leaves the plane', `${cams.length} samples, pulled ${cams.filter((v) => v.pulled).length}${out.length ? `, out ${JSON.stringify(out[0].camera)} player ${out[0].x.toFixed(2)},${out[0].z.toFixed(2)}` : ''}`);
    await page.screenshot({ path: `${evidence}/portrait-3p-rear-wall.png` });
    // Reload keeps the choice.
    await tapButton(page, 'view'); await waitMode(page, 'first');
    await page.reload(); await page.waitForFunction(() => window.__fp && window.__fp.snapshot().frame > 5);
    s = await snap();
    check(s.mode === 'first' && s.save === 'loaded', 'reload: saved view choice is kept (not the orientation default)', `${s.mode}/${s.save}`);
    check(s.tutorial === 'hidden', 'reload: a returning save does not show the guide again', s.tutorial);
    // Settings: open, the danger item asks first, cancel changes nothing, confirm restarts.
    await page.click('#settings-toggle');
    const items = await page.locator('#settings-menu .settings-main .settings-item:visible').allTextContents();
    check(items.length === 7 && items.some((t) => t.startsWith('화질')) && items.includes('처음부터 하기') && items.includes('안내 다시 보기') && items.includes('닫기'), 'settings panel items', items.join(' | '));
    await page.screenshot({ path: `${evidence}/settings.png` });
    // Quality (S8): low draws less of the cabin (a shorter view into a haze) than the level before; it is kept.
    {
      const q = page.locator('#settings-menu .settings-main .settings-item').first();
      await page.evaluate(() => window.__fp.place(0, 9, 0));
      const at = async () => { await sleep(1500); return (await snap()).render.drawCalls; };
      const seen = {};
      for (let k = 0; k < 3; k++) { const label = await q.textContent(); await page.click('#settings-menu .settings-item.quiet'); seen[label] = await at(); await page.click('#settings-toggle'); await q.click(); }
      const low = seen['화질: 낮음'], mid = seen['화질: 보통'], high = seen['화질: 높음'];
      check(low < mid && mid < high, 'quality levels: low draws less than mid, mid less than high (shadows)', JSON.stringify(seen));
      await page.click('#settings-menu .settings-item.quiet'); await page.click('#settings-toggle');
    }
    await page.click('text=처음부터 하기');
    check(await page.locator('.settings-confirm').isVisible(), '"처음부터 하기" asks for confirmation first');
    await page.click('.settings-confirm .settings-item:not(.danger)'); // 취소
    check(await page.locator('#settings-menu').isHidden(), '"취소" closes without changes');
    await page.click('#settings-toggle'); await page.click('text=처음부터 하기');
    await page.evaluate(() => { window.__beforeRestart = true; });
    await page.click('.settings-confirm .settings-item.danger'); // "처음부터 시작" (the message text also contains those words)
    await page.waitForFunction(() => !window.__beforeRestart && window.__fp && window.__fp.snapshot().frame > 5, null, { timeout: 30000 });
    s = await snap();
    check(s.save === 'restarted' && s.mode === 'third' && s.tutorial === 'move', 'restart: save erased, orientation default again, guide from step 1', `${s.save}/${s.mode}/${s.tutorial}`);
    await ctx.close();
  }
  // ── S1: grab, throw, hit (portrait, 3rd person, fresh profile) ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true);
    await sleep(800);
    let s = await snap();
    check(s.objects.count > 10 && s.objects.targetType !== '', 'objects placed; something to grab right at the start', `${s.objects.count} objects, target ${s.objects.targetType}`);

    await page.screenshot({ path: `${evidence}/s1-start.png` });
    const t0 = s.objects.target, o0 = await page.evaluate((i) => window.__fp.object(i), t0);
    await tapButton(page, 'grab');
    await page.waitForFunction(() => window.__fp.snapshot().objects.held >= 0, null, { timeout: 5000 }).catch(() => {});
    s = await snap();
    check(s.objects.held === t0 && await page.locator('#btn-grab').textContent() === '던지기', 'grab button picks up the marked thing; the button now says 던지기', `held ${s.objects.held}`);
    await sleep(300); await page.screenshot({ path: `${evidence}/s1-holding-arc.png` });
    await tapButton(page, 'grab');
    await page.waitForFunction(() => window.__fp.snapshot().objects.thrown === 1, null, { timeout: 5000 }).catch(() => {});
    await sleep(1500);
    s = await snap(); const o1 = await page.evaluate((i) => window.__fp.object(i), t0);
    check(s.objects.thrown === 1 && s.objects.held === -1 && Math.hypot(o1.x - o0.x, o1.z - o0.z) > 2, 'second press throws it up the aisle', `flew ${Math.hypot(o1.x - o0.x, o1.z - o0.z).toFixed(2)} m`);
    await page.screenshot({ path: `${evidence}/s1-thrown.png` });
    await tapButton(page, 'hit');
    await page.waitForFunction(() => window.__fp.snapshot().objects.broken > 0, null, { timeout: 5000 }).catch(() => {});
    s = await snap();
    check(s.objects.broken === 1 && s.objects.pieces > 2, 'hit breaks the breakable next to the aisle into pieces', `broken ${s.objects.broken}, pieces ${s.objects.pieces}`);
    await sleep(150); await page.screenshot({ path: `${evidence}/s1-broken.png` });
    await tapButton(page, 'grab');
    await page.waitForFunction(() => window.__fp.snapshot().objects.held >= 0, null, { timeout: 3000 }).catch(() => {});
    await page.setViewportSize({ width: 844, height: 390 }); await sleep(600);
    s = await snap();
    check(inside(s.layout) && s.orientation === 'landscape', 'rotating while holding keeps the game and every button on screen', `held ${s.objects.held}`);
    await page.screenshot({ path: `${evidence}/s1-landscape-holding.png` });
    await ctx.close();
  }
  // ── S2: passengers (portrait, 3rd person, fresh profile) ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true);
    await sleep(800);
    let s = await snap();
    check(s.npcs.count >= 10 && s.npcs.out === 0 && s.npcs.panic === 0, 'passengers sit calmly in their seats at the start', `${s.npcs.count} passengers`);
    // Walk up the aisle in short steps until a passenger is marked.
    for (let k = 0; k < 60 && s.objects.targetType !== 'passenger'; k++) { await touchDrag(page, [90, 720], [90, 690], 30, 10 + k); s = await snap(); }
    check(s.objects.targetType === 'passenger', 'walking up the aisle: a passenger gets the grab marker', `z ${s.z.toFixed(2)}`);
    await page.screenshot({ path: `${evidence}/s2-target.png` });
    await tapButton(page, 'grab');
    await page.waitForFunction(() => window.__fp.snapshot().npcs.held >= 0, null, { timeout: 5000 }).catch(() => {});
    s = await snap();
    check(s.npcs.held >= 0 && await page.locator('#btn-grab').textContent() === '던지기', 'grab picks the passenger up (they dangle); the button says 던지기', `held ${s.npcs.held}`);
    await sleep(400); await page.screenshot({ path: `${evidence}/s2-carry.png` });
    const who = s.npcs.held, p0 = await page.evaluate((i) => window.__fp.npc(i), who);
    await tapButton(page, 'grab');
    await page.waitForFunction(() => window.__fp.snapshot().npcs.thrown === 1, null, { timeout: 5000 }).catch(() => {});
    await sleep(250); await page.screenshot({ path: `${evidence}/s2-flying.png` });
    await sleep(1500);
    s = await snap(); const p1 = await page.evaluate((i) => window.__fp.npc(i), who);
    check(s.npcs.thrown === 1 && Math.hypot(p1.x - p0.x, p1.z - p0.z) > 1.5 && p1.state === 'out', 'the throw sends the passenger flying; they are knocked out', `flew ${Math.hypot(p1.x - p0.x, p1.z - p0.z).toFixed(2)} m, ${p1.state}`);
    await page.screenshot({ path: `${evidence}/s2-knocked-out.png` });
    // Guide: step 1 (walk 3 m) was not finished yet; once it is, the throw already done counts at once.
    for (let k = 0; k < 4 && (await snap()).tutorial === 'move'; k++) await touchDrag(page, [90, 720], [90, k % 2 ? 640 : 800], 2000, 90 + k);
    await page.waitForFunction(() => window.__fp.snapshot().tutorial === 'bin', null, { timeout: 10000 }).catch(() => {});
    s = await snap();
    check(s.tutorial === 'bin', 'the thrown passenger counts for guide step 2 as soon as step 1 is done', s.tutorial);
    const up = await page.waitForFunction((i) => window.__fp.npc(i).state !== 'out', who, { timeout: 30000 }).then(() => true, () => false);
    check(up, 'the knocked-out passenger gets up again after a while');
    s = await snap();
    check(s.npcs.panic + s.npcs.surprised > 0 || s.npcs.knockouts > 1, 'the noise surprised or panicked other passengers', `panic ${s.npcs.panic}, surprised ${s.npcs.surprised}`);
    await page.screenshot({ path: `${evidence}/s2-after.png` });
    await ctx.close();
  }
  // ── S3: situation button, bins, coffee and slipping (portrait, fresh profile; __fp.place moves the player) ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true);
    await sleep(800);
    const sit = async () => { await tapButton(page, 'situation'); await sleep(300); };
    await page.evaluate(() => window.__fp.autoReplay(false));   // S4's replay would pause these checks
    // Row 5: stand in the aisle facing the right-hand bin.
    await page.evaluate(() => window.__fp.place(0, 6.3, -60)); await sleep(400);
    let s = await snap();
    check(s.situation.label === '짐칸 열기' && await page.locator('#btn-situation').evaluate((b) => b.classList.contains('ready')), 'next to a bin the situation button reads 짐칸 열기 and glows', s.situation.label);
    await page.screenshot({ path: `${evidence}/s3-bin-ready.png` });
    await sit(); await sleep(1200);
    // A long chain plays the slow-motion replay (S4); the game waits meanwhile.
    await page.waitForFunction(() => !window.__fp.snapshot().replaying, null, { timeout: 20000 }).catch(() => {});
    await sleep(600);
    s = await snap();
    check(s.binsOpened === 1 && s.npcs.knockouts >= 1, 'the button opens the bin; the luggage tips out onto the passenger below', `opened ${s.binsOpened}, knock-outs ${s.npcs.knockouts}`);
    await page.screenshot({ path: `${evidence}/s3-bin-open.png` });
    // Row 7: the coffee pot on the aisle seat; spill it into the aisle.
    await page.evaluate(() => window.__fp.place(0, 7.5, -100)); await sleep(400);
    s = await snap();
    check(s.situation.label === '커피포트 쏟기', 'next to the coffee pot the button reads 커피포트 쏟기', s.situation.label);
    const pot = s.situation.target;
    await sit();
    await page.waitForFunction((p) => window.__fp.snapshot().situation.target !== p, pot, { timeout: 5000 }).catch(() => {});
    s = await snap();
    check(s.puddles >= 1 && s.situation.target !== pot, 'spilling leaves a puddle in the aisle; the empty pot is not offered again', `puddles ${s.puddles}, now ${s.situation.label}`);
    // Panic at the front: passengers run to the rear along the aisle, through the puddle.
    await page.evaluate(() => window.__fp.place(0, 2.6, 90)); await sleep(300);
    for (let k = 0; k < 3; k++) { await tapButton(page, 'hit'); await sleep(450); }
    const slipped = await page.waitForFunction(() => window.__fp.snapshot().slips > 0, null, { timeout: 30000 }).then(() => true, () => false);
    s = await snap();
    check(slipped, 'a passenger running through the puddle slips and is knocked out (the first chain: coffee → slip)', `slips ${s.slips}, knock-outs ${s.npcs.knockouts}`);
    await page.evaluate(() => window.__fp.place(0, 9.6, 0)); await sleep(300);
    await page.screenshot({ path: `${evidence}/s3-slip.png` });
    await ctx.close();
  }
  // ── S4: chaos score, combo, pop-ups, slow-motion replay (portrait, fresh profile) ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true);
    await sleep(800);
    let s = await snap();
    check(s.score.total === 0 && await page.locator('#score strong').textContent() === '0', 'a fresh round starts at score 0, shown top left');
    // Open the row 5 bin over a passenger, then punch the passenger beside: several incidents inside the combo window.
    await page.evaluate(() => window.__fp.place(0, 6.3, -60)); await sleep(400);
    await tapButton(page, 'situation');
    await page.waitForFunction(() => window.__fp.snapshot().score.incidents >= 2, null, { timeout: 8000 }).catch(() => {});
    const pops = await page.locator('#score-hud .popup:not([hidden])').count();
    await page.screenshot({ path: `${evidence}/s4-popups.png` });
    s = await snap();
    check(s.score.total > 0 && pops > 0, 'incidents score with pop-ups where they happen', `score ${s.score.total}, ${pops} pop-ups, deepest chain ${s.score.deepest}`);
    check(s.score.bestCombo >= 2, 'incidents close together build a combo', `best combo ${s.score.bestCombo}`);
    await page.waitForFunction(() => !window.__fp.snapshot().replaying, null, { timeout: 15000 }).catch(() => {});
    const before = (await snap()).replays;
    await page.evaluate(() => window.__fp.replayNow());
    const started = await page.waitForFunction(() => window.__fp.snapshot().replaying, null, { timeout: 5000 }).then(() => true, () => false);
    await sleep(300); await page.screenshot({ path: `${evidence}/s4-replay.png` });
    const letterbox = await page.locator('#replay:not([hidden])').count();
    const ended = await page.waitForFunction(() => !window.__fp.snapshot().replaying, null, { timeout: 20000 }).then(() => true, () => false);
    const f0 = (await snap()).frame; await sleep(500); s = await snap();
    check(started && letterbox === 1 && ended && s.replays === before + 1 && s.frame > f0, 'the slow-motion replay plays with its letterbox and hands the game back', `replays ${s.replays}`);
    await ctx.close();
  }
  // ── S5: the whole plane — knocked-out captain → autopilot off → tilt → things slide (the S5 chain); a window
  //    breaks: suction and oxygen masks ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true);
    await page.evaluate(() => window.__fp.autoReplay(false));
    await sleep(800);
    let s = await snap();
    check(s.cabin.zMin < -3 && s.cabin.zMax > s.cabin.length + 4 && s.flight.autopilot, 'the plane runs from the cockpit to the cargo hold; the autopilot is on', `z ${s.cabin.zMin.toFixed(1)}..${s.cabin.zMax.toFixed(1)}`);
    // Between the pilot seats, facing the captain (left seat).
    await page.evaluate(() => window.__fp.place(0, -3.3, 90)); await sleep(700);
    s = await snap();
    check(s.situation.label === '조종간 꺾기', 'in the cockpit the situation button offers the yoke', s.situation.label);
    await page.screenshot({ path: `${evidence}/s5-cockpit.png` });
    await tapButton(page, 'hit');
    const off = await page.waitForFunction(() => !window.__fp.snapshot().flight.autopilot, null, { timeout: 8000 }).then(() => true, () => false);
    const banked = await page.waitForFunction(() => Math.abs(window.__fp.snapshot().flight.roll) > 15, null, { timeout: 20000 }).then(() => true, () => false);
    await sleep(1500);
    s = await snap();
    await page.screenshot({ path: `${evidence}/s5-tilt.png` });
    check(off && banked && s.flight.chain === 2 && s.score.deepest >= 3, 'punching the captain: autopilot off (step 2), the plane banks, the tilt scores one step deeper', `roll ${s.flight.roll.toFixed(1)}, deepest ${s.score.deepest}, score ${s.score.total}`);
    // The chain fills the suppression gauge (S6); keep it empty here so the round does not end mid-check.
    let level = false;
    for (let k = 0; k < 80 && !level; k++) { await page.evaluate(() => window.__fp.suppress(0)); await sleep(500); level = (await snap()).flight.autopilot; }
    check(level, 'the copilot levels the plane and the autopilot comes back on');
    // A window seat on the right, facing the window: break it.
    await page.evaluate(() => { window.__fp.suppress(0); window.__fp.place(1.3, 7.6, -90); }); await sleep(700);
    s = await snap();
    check(s.situation.kind === 'window' && s.situation.label === '창문 깨기', 'by a window the button reads 창문 깨기', s.situation.label);
    await tapButton(page, 'situation');
    await page.waitForFunction(() => window.__fp.snapshot().breaches > 0, null, { timeout: 8000 }).catch(() => {});
    await sleep(1500);
    s = await snap();
    await page.screenshot({ path: `${evidence}/s5-breach.png` });
    check(s.breaches === 1 && s.masks, 'the window breaks open: suction starts and the oxygen masks drop', `breaches ${s.breaches}, masks ${s.masks}, sucked out ${s.suckedOut}`);
    await ctx.close();
  }
  // ── S6: one round start to end — the gauge brings chasers, a full gauge ends it (blanket, highlights, result),
  //    "한 판 더" starts a new round; the clock running out ends one too ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true);
    await page.evaluate(() => window.__fp.autoReplay(false));
    await sleep(800);
    let s = await snap();
    const pill = await page.locator('#score').boundingBox(), card = await page.locator('#tutorial').boundingBox();
    check(s.gauge === 0 && s.round.left > 290 && s.round.phase === 'play' && pill && card && pill.y + pill.height <= card.y, 'a round starts with an empty gauge and the clock running; the guide card stays below the score', `left ${s.round.left.toFixed(0)}`);
    await page.evaluate(() => window.__fp.place(0, 6.3, -60)); await sleep(400);
    await tapButton(page, 'situation'); await sleep(2500);
    s = await snap();
    check(s.gauge > 0, 'incidents raise the suppression gauge', s.gauge.toFixed(2));
    await page.evaluate(() => window.__fp.suppress(0.6));
    await page.waitForFunction(() => window.__fp.snapshot().chasing >= 3, null, { timeout: 5000 }).catch(() => {});
    s = await snap();
    await page.screenshot({ path: `${evidence}/s6-chase.png` });
    check(s.chasing >= 3 && s.stage === 1, 'past 50 %: crew and security come after the player', `chasing ${s.chasing}, stage ${s.stage}`);
    const ended = await page.waitForFunction(() => window.__fp.snapshot().round.end === 'suppressed', null, { timeout: 40000 }).then(() => true, () => false);
    s = await snap();
    check(ended && s.catches >= 1, 'they catch the player until the gauge is full: the round ends suppressed', `catches ${s.catches}`);
    await sleep(900); await page.screenshot({ path: `${evidence}/s6-blanket.png` });
    const shown = await page.waitForFunction(() => window.__fp.snapshot().round.result, null, { timeout: 60000 }).then(() => true, () => false);
    await page.screenshot({ path: `${evidence}/s6-result.png` });
    const title = await page.locator('#result h2').textContent();
    check(shown && title === '제압당했다!', 'after the highlights the result screen shows how it ended and the score', `${title}`);
    const again = await page.locator('#result .result-again').boundingBox();
    check(again && again.height >= 44, '"한 판 더" is a big enough button');
    await page.locator('#result .result-again').click();
    await page.waitForFunction(() => window.__fp && window.__fp.snapshot().frame > 5 && window.__fp.snapshot().round.phase === 'play', null, { timeout: 60000 }).catch(() => {});
    s = await snap();
    check(s.score.total === 0 && s.gauge === 0, '"한 판 더" starts a new round');
    await page.evaluate(() => window.__fp.timeLeft(1));
    const timeUp = await page.waitForFunction(() => window.__fp.snapshot().round.result, null, { timeout: 30000 }).then(() => true, () => false);
    check(timeUp && await page.locator('#result h2').textContent() === '착륙했다 — 운항 종료', 'the clock running out ends the round too');
    await ctx.close();
  }
  // ── S7: the random start card and missions; big events from rules — cages (stampede), the exit (slide), the
  //    parachute ending; free yokes after both pilots are down (emergency landing) ──
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true, undefined, true);
    await page.evaluate(() => window.__fp.autoReplay(false));
    let s = await snap();
    // One card at a time (S9): while the guide shows, the start card waits; skipping the guide brings it up.
    check(s.cards.start === '' && await page.locator('#tutorial').isVisible(), 'one card at a time: the start card waits while the guide shows', `start "${s.cards.start}"`);
    await page.click('#tutorial .tutorial-skip'); await sleep(600);
    s = await snap();
    check(s.start.missions.length === 3 && s.cards.start.includes('이번 판 미션'),
      'a round starts with a start card: weather, time of day and three missions (after the guide)', `${s.start.weather} ${s.start.time} ${s.start.missions}`);
    await page.screenshot({ path: `${evidence}/s7-start.png` });
    await page.evaluate(() => window.__fp.setMissions(['slide', 'pets', 'parachute']));
    // The exit at the front of the exit row.
    await page.evaluate(() => window.__fp.place(-1.2, 4.0, 90)); await sleep(900);
    s = await snap();
    check(s.situation.kind === 'exit', 'by the emergency exit the button reads 비상구 열기', s.situation.label);
    await tapButton(page, 'situation'); await sleep(1500);
    s = await snap();
    check(s.slide && s.events.includes('slide') && s.breaches >= 1 && s.start.done[0], 'opening it blows the slide into the cabin and the air out: a big event and a mission', `breaches ${s.breaches}, banner ${s.cards.banner}`);
    await page.evaluate(() => window.__fp.place(-0.2, 6.2, 0)); await sleep(1000);
    await page.screenshot({ path: `${evidence}/s7-slide.png` });
    // Every cage in the hold opened: the stampede.
    const objs = await page.evaluate(() => { const o = []; for (let i = 0; i < window.__fp.snapshot().objects.count; i++) { const x = window.__fp.object(i); if (x.type === 'petCage' || x.type === 'parachute') o.push({ i, ...x }); } return o; });
    for (const c of objs.filter((o) => o.type === 'petCage')) {
      await page.evaluate(([x, z]) => { window.__fp.suppress(0); window.__fp.place(x > 0 ? x - 0.8 : x + 0.8, z, x > 0 ? -90 : 90); }, [c.x, c.z]); await sleep(900);
      await tapButton(page, 'situation'); await sleep(600);
    }
    await sleep(1200);
    s = await snap();
    check(s.cagesOpened === 3 && s.animalsOut >= 3 && s.events.includes('stampede') && s.start.done[1], 'every cage opened: the animals run loose (stampede)', `animals ${s.animalsOut}`);
    await page.screenshot({ path: `${evidence}/s7-stampede.png` });
    // The parachute, with the exit open: jump.
    const p = objs.find((o) => o.type === 'parachute');
    for (const [dx, dz, yaw] of [[0.5, 0, 90], [-0.5, 0, -90], [0, -0.5, 180]]) {
      await page.evaluate(([x, z, a]) => { window.__fp.suppress(0); window.__fp.place(x, z, a); }, [p.x + dx, p.z + dz, yaw]); await sleep(900);
      if ((await snap()).objects.targetType === 'parachute') break;
    }
    await tapButton(page, 'grab'); await sleep(600);
    s = await snap();
    check(s.situation.label.includes('뛰어내리기'), 'holding the parachute the button reads 낙하산 메고 뛰어내리기', s.situation.label);
    await tapButton(page, 'situation');
    const jumped = await page.waitForFunction(() => window.__fp.snapshot().round.end === 'parachute', null, { timeout: 10000 }).then(() => true, () => false);
    check(jumped, 'jumping ends the round with the parachute escape');
    const shown = await page.waitForFunction(() => window.__fp.snapshot().round.result, null, { timeout: 60000 }).then(() => true, () => false);
    await page.screenshot({ path: `${evidence}/s7-result.png` });
    const done = await page.locator('#result .result-missions li.done').count();
    check(shown && await page.locator('#result h2').textContent() === '낙하산 탈출!' && done === 3, 'the result screen shows the escape ending and the three missions done', `${done} done`);
    await ctx.close();
  }
  {
    const { ctx, page, snap } = await open({ width: 390, height: 844 }, true, undefined, true);
    await page.evaluate(() => window.__fp.autoReplay(false));
    const pilots = await page.evaluate(() => { const o = []; for (let i = 0; i < window.__fp.snapshot().npcs.count; i++) if (window.__fp.npc(i).cockpit) o.push(i); return o; });
    await page.evaluate(() => window.__fp.place(-0.6, -3.2, 0)); await sleep(900);
    let s = await snap();
    const before = s.situation.label;
    for (const i of pilots) await page.evaluate((k) => window.__fp.knockOut(k), i);
    await page.evaluate(() => window.__fp.suppress(0)); await sleep(900);
    s = await snap();
    check(!before.includes('착륙') && s.situation.label.includes('비상 착륙'), 'with both pilots down the yoke offers the emergency landing', `${before} → ${s.situation.label}`);
    await tapButton(page, 'situation');
    const landed = await page.waitForFunction(() => window.__fp.snapshot().round.result, null, { timeout: 60000 }).then(() => true, () => false);
    const title = await page.locator('#result h2').textContent();
    check(landed && title.startsWith('비상 착륙!'), 'it ends the round with the emergency landing', title);
    await ctx.close();
  }
  // ── Landscape phone, first start ──
  {
    const { ctx, page, snap } = await open({ width: 844, height: 390 }, true);
    const s = await snap();
    check(s.mode === 'first' && s.orientation === 'landscape', 'first start in landscape: 1st person', `${s.mode}/${s.orientation}`);
    check(inside(s.layout), 'landscape: every button on screen');
    await page.screenshot({ path: `${evidence}/landscape-first-start.png` });
    await ctx.close();
  }
  // ── Desktop keyboard ──
  {
    const { ctx, page, snap } = await open({ width: 1280, height: 720 }, false);
    await page.mouse.click(640, 360, { button: 'right' });
    const grabbed = await page.waitForFunction(() => window.__fp.snapshot().objects.held >= 0, null, { timeout: 5000 }).then(() => true, () => false);
    check(grabbed, 'right click grabs');
    await page.mouse.click(640, 360, { button: 'right' });
    const threw = await page.waitForFunction(() => window.__fp.snapshot().objects.thrown === 1, null, { timeout: 5000 }).then(() => true, () => false);
    check(threw, 'right click again throws');
    let s = await snap(); const z0 = s.z;
    await page.keyboard.down('KeyW');
    await page.waitForFunction((z) => z - window.__fp.snapshot().z > 1, z0, { timeout: 4000 }).catch(() => {});
    s = await snap();
    check(z0 - s.z > 0.8, 'W walks forward', `${(z0 - s.z).toFixed(2)} m`);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const z1 = (await snap()).z; await sleep(400); s = await snap();
    check(Math.abs(s.z - z1) < 1e-3, 'window blur releases a held key (no walking on alone)');
    await page.keyboard.up('KeyW');
    const m0 = s.mode; await page.keyboard.press('KeyV'); await waitMode(page, m0 === 'first' ? 'third' : 'first'); s = await snap();
    check(s.mode !== m0, 'V switches the view', `${m0} → ${s.mode}`);
    await page.keyboard.press('Space');
    const peak = await page.waitForFunction(() => window.__fp.snapshot().y > 0.05, null, { timeout: 5000 }).then(() => true, () => false);
    check(peak, 'Space jumps');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.screenshot({ path: `${evidence}/desktop.png` });
    await ctx.close();
  }
  check(errors.length === 0, 'no page errors', errors.slice(0, 3).join(' / '));
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
console.log(`\n${results.filter((r) => r.ok).length} passed, ${results.filter((r) => !r.ok).length} failed`);
