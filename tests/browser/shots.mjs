// Look check (S9 quality pass): screenshots of the built game in portrait (390x844) and landscape (844x390), 1st and
// 3rd person, at fixed spots, for a person to look at (no assertions besides the game booting). Headless Chromium with
// SwiftShader: colours and anti-aliasing are close to a phone, frame rate is not.
// Usage: npm run build && node tests/browser/shots.mjs <out dir> [quality: low|mid|high] [spot names...]
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { preview } from 'vite';

const out = resolve(process.argv[2] || 'docs/sprints/sprint-009/evidence');
const quality = process.argv[3] || 'high';
const only = process.argv.slice(4);
// Narrow a run while iterating: SHOTS_VIEWS=portrait,landscape SHOTS_MODES=third,first
const views = (process.env.SHOTS_VIEWS || 'portrait,landscape').split(','), modes = (process.env.SHOTS_MODES || 'third,first').split(',');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'silent' });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

// Spots: where the player stands and faces (x, z, yaw degrees; yaw 0 = toward the nose).
const SPOTS = {
  start: null,                       // the spawn, with the start card and the guide (fresh profile)
  aisle: [0, 7.6, 0],                // economy aisle looking forward
  seats: [0, 7.6, -90],              // turned toward a seat row
  back: [0, 5, 180],                 // looking back down the aisle
  galley: [0, 2.2, 0],               // galley and the cockpit door
};
const VIEWS = [
  { name: 'portrait', viewport: { width: 390, height: 844 } },
  { name: 'landscape', viewport: { width: 844, height: 390 } },
];

async function open(viewport, fresh) {
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${url}?start=data`);
  await page.waitForFunction(() => window.__fp && window.__fp.snapshot().frame > 5, null, { timeout: 60000 });
  if (!fresh) await page.evaluate(() => window.__fp.skipCards?.());
  return { ctx, page };
}
const setQuality = (page, q) => page.evaluate((v) => window.__fp.quality?.(v), q);
const setMode = (page, m) => page.evaluate((v) => window.__fp.view?.(v), m);
const frames = (page, n) => page.evaluate((k) => new Promise((r) => { const f0 = window.__fp.snapshot().frame; const t = () => (window.__fp.snapshot().frame >= f0 + k ? r() : requestAnimationFrame(t)); t(); }), n);

try {
  for (const v of VIEWS.filter((x) => views.includes(x.name))) {
    for (const mode of modes) {
      for (const [spot, at] of Object.entries(SPOTS)) {
        if (only.length && !only.includes(spot)) continue;
        const { ctx, page } = await open(v.viewport, spot === 'start');
        await setQuality(page, quality); await setMode(page, mode);
        if (at) await page.evaluate(([x, z, y]) => window.__fp.place(x, z, y), at);
        await frames(page, 12); await sleep(300);
        const file = `${out}/${v.name}-${mode === 'third' ? '3p' : '1p'}-${spot}.png`;
        await page.screenshot({ path: file, timeout: 240000 });
        console.log(file);
        await ctx.close();
      }
    }
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
if (errors.length) { console.log('page errors:', [...new Set(errors)].join('\n')); process.exitCode = 1; }
