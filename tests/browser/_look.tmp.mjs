import { chromium } from '@playwright/test';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = process.argv[2];
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('ERR', String(e)));
  await page.goto('http://127.0.0.1:8089');
  await page.waitForFunction(() => window.__fp && window.__fp.snapshot().frame > 5, null, { timeout: 60000 });
  await page.evaluate(() => window.__fp.autoReplay(false));
  const snap = () => page.evaluate(() => window.__fp.snapshot());
  const tap = async (id) => { const r = (await snap()).layout.buttons[id]; await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2); await sleep(250); };
  return { ctx, page, snap, tap };
}
{ // slide
  const { ctx, page, snap, tap } = await open();
  await page.evaluate(() => window.__fp.place(-1.2, 4.0, 90)); await sleep(900);
  let s = await snap(); console.log('exit sit', s.situation.label, s.situation.kind);
  await tap('situation'); await sleep(1500);
  s = await snap(); console.log('slide', s.slide, s.events, s.breaches, s.npcs.out, s.cards.banner);
  await page.evaluate(() => window.__fp.place(0, 6, 180)); await sleep(1200);
  await page.screenshot({ path: `${dir}/s7-slide.png` });
  // parachute: go grab it
  const p = await page.evaluate(() => { for (let i = 0; i < 80; i++) { const o = window.__fp.object(i); if (o && o.type === 'parachute') return { i, ...o }; } });
  for (const [dx, dz, yaw] of [[0.5, 0, 90], [-0.5, 0, -90], [0, -0.5, 180], [0, 0.5, 0]]) {
    await page.evaluate(([x, z, a]) => { window.__fp.suppress(0); window.__fp.place(x, z, a); }, [p.x + dx, p.z + dz, yaw]); await sleep(900);
    s = await snap(); console.log('target', s.objects.targetType, JSON.stringify(await page.evaluate((i) => window.__fp.object(i), p.i)), s.x.toFixed(2), s.z.toFixed(2));
    if (s.objects.targetType === 'parachute') break;
  }
  await tap('grab'); await sleep(600);
  s = await snap(); console.log('held', s.objects.held, s.situation.label);
  await tap('situation'); await sleep(1000);
  s = await snap(); console.log('end', JSON.stringify(s.round), s.events, s.cards.banner);
  await page.screenshot({ path: `${dir}/s7-parachute.png` });
  await page.waitForFunction(() => window.__fp.snapshot().round.result, null, { timeout: 60000 }).catch(() => console.log('no result'));
  console.log(await page.locator('#result h2').textContent(), await page.locator('#result .result-missions').textContent());
  await page.screenshot({ path: `${dir}/s7-result.png` });
  await ctx.close();
}
await browser.close();
