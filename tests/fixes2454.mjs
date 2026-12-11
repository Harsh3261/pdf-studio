// 2.45.4: (1) Auto on a picture that is not a page (no paper in it) gives it a photo's touch – its range stretched, a
// little more colour – instead of evening its light out as on paper, which made it dull and washed out; a page photo is
// cleaned as before. (2) The camera's review shows a copy as sharp as the screen once the taps stop (the quick copy,
// 900 px, looked soft and smudgy on an iPhone). node tests/fixes2454.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2454'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
rng = np.random.default_rng(4); H, W = 1600, 1200
y, x = np.mgrid[0:H, 0:W]
base = np.stack([150 + 40*np.sin(x/120), 165 + 30*np.cos(y/150), 140 + 35*np.sin((x+y)/170)], -1)
img = (base + rng.normal(0, 18, (H, W, 1))) * (0.75 + 0.25 * (1 - y/H))[..., None]
Image.fromarray(img.clip(0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(0.6)).save('${OUT}/scene.jpg', quality=92)
im = Image.new('RGB', (1200, 1600), (232, 226, 210)); d = ImageDraw.Draw(im)
for i in range(22): d.rectangle((120, 120 + i * 60, 1000, 138 + i * 60), fill=(35, 35, 35))
a = np.asarray(im).astype(float) * (0.7 + 0.3 * (x[:, :] / W))[..., None]
Image.fromarray(a.clip(0,255).astype('uint8')).save('${OUT}/page.jpg', quality=92)
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
{ const p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.route('**/__fx/*', rt => rt.fulfill({ path: `${OUT}/${rt.request().url().split('/').pop()}` }));
  await p.goto(BASE); await p.waitForSelector('.tile');
  const run = (f) => p.evaluate(async (f) => { const S = await import('./js/scan.js?v=' + window.__pdfstudio.version); const im = new Image(); im.src = '/__fx/' + f; await im.decode();
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const src = g.getImageData(0, 0, c.width, c.height);
    const stat = (d) => { let s = 0, s2 = 0, n = 0, sat = 0, lo = 0; for (let i = 0; i < d.length; i += 16) { const Y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; s += Y; s2 += Y * Y; n++; sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); } const m = s / n; return { mean: m, sd: Math.sqrt(s2 / n - m * m), colour: sat / n }; };
    const out = S.enhance(src, 'autocolor', 0.5, 0.5); return { before: stat(src.data), after: stat(out.data) }; }, f);
  const s = await run('scene.jpg');
  ok(Math.abs(s.after.mean - s.before.mean) < 15 && s.after.sd > s.before.sd * 1.2 && s.after.colour > s.before.colour, `a scene: brightness kept (${s.before.mean.toFixed(0)} → ${s.after.mean.toFixed(0)}), more contrast (${s.before.sd.toFixed(0)} → ${s.after.sd.toFixed(0)}) and colour (${s.before.colour.toFixed(0)} → ${s.after.colour.toFixed(0)}) – not washed out`);
  const g = await run('page.jpg');
  ok(g.after.mean > g.before.mean + 15, `a page photo is still cleaned: paper made lighter (${g.before.mean.toFixed(0)} → ${g.after.mean.toFixed(0)})`);
  await p.close(); }
// (2) the camera's review on a phone screen
{ const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
  await ctx.route('**/__fx/*', rt => rt.fulfill({ path: `${OUT}/${rt.request().url().split('/').pop()}` }));
  await ctx.addInitScript(() => { const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1440; const g = cv.getContext('2d'); const im = new Image(); im.onload = () => { const dr = () => { g.fillStyle = '#555'; g.fillRect(0, 0, 1920, 1440); g.drawImage(im, 560, 120, 800, 1066); }; setInterval(dr, 33); dr(); }; im.src = '/__fx/page.jpg';
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true }); delete window.ImageCapture; navigator.mediaDevices.getUserMedia = async () => cv.captureStream(30);
    try { localStorage.setItem('pdfstudio.camReview', '1'); localStorage.setItem('pdfstudio.flash', 'off'); } catch { } });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile');
  await p.click('.tile[data-tile="scan"]'); await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.running, null, { timeout: 8000 });
  await p.click('[data-act="cam-auto"]'); await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.shown, null, { timeout: 30000 }).catch(() => { }); await p.waitForTimeout(500);
  await p.click('[data-act="cam-shot"]'); await p.waitForSelector('.cam-review-pic canvas', { timeout: 30000 });
  const w0 = await p.evaluate(() => Math.max(document.querySelector('.cam-review-pic canvas').width, document.querySelector('.cam-review-pic canvas').height));
  await p.waitForTimeout(1500);
  const w1 = await p.evaluate(() => Math.max(document.querySelector('.cam-review-pic canvas').width, document.querySelector('.cam-review-pic canvas').height));
  ok(w1 > 950, `the review settles on a copy as sharp as the screen, without zooming (${w1} px; the quick copy is 900)`);
  await ctx.close(); }
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2454: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
