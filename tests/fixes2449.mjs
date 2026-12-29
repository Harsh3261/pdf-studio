// 2.44.9: Book (two facing pages in one photo → two pages, split at the fold) and ID card (front, then back → both on
// one Letter page at the card's true size). Photos from the library and the camera. node tests/fixes2449.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2449'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
from PIL import Image, ImageDraw
import numpy as np
# an open book: two pages, a shadow at the fold a little left of the middle, a red mark on the left page, blue on the right
im = Image.new('RGB', (2400, 1800), (80, 72, 64)); d = ImageDraw.Draw(im)
d.rectangle((200, 200, 2200, 1600), fill=(240, 236, 226))
for i in range(16):
    d.rectangle((300, 300 + i * 70, 1000, 318 + i * 70), fill=(30, 30, 30)); d.rectangle((1300, 300 + i * 70, 2050, 318 + i * 70), fill=(30, 30, 30))
d.rectangle((300, 1400, 600, 1500), fill=(210, 30, 30)); d.rectangle((1800, 1400, 2050, 1500), fill=(30, 60, 210))
a = np.asarray(im).astype(float); g = 1150
for x in range(g - 60, g + 60): a[200:1600, x] *= 0.55 + 0.45 * (abs(x - g) / 60) ** 1.5
Image.fromarray(a.clip(0, 255).astype('uint8')).save('${OUT}/book.jpg', quality=92)
# a card, front red and back blue, on a grey desk
for name, col in (('front', (200, 40, 40)), ('back', (40, 70, 200))):
    im = Image.new('RGB', (2000, 1500), (95, 95, 100)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((300, 380, 1700, 1263), 40, fill=col)
    for i in range(5): d.rectangle((420, 520 + i * 120, 1300, 560 + i * 120), fill=(250, 250, 250))
    im.save('${OUT}/' + name + '.jpg', quality=92)
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
// the colours of a page's picture: share of strongly red and strongly blue pixels, and the red block's width share
const look = (p, i) => p.evaluate(async (i) => { const { S } = window.__pdfstudio; const e = S.pages[i], a = S.assets.get(e.objs.find(o => o.base).asset);
  const bm = await createImageBitmap(a.blob || new Blob([a.bytes], { type: a.mime })); const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
  let red = 0, blue = 0, rx0 = 1e9, rx1 = -1, ry0 = 1e9, by0 = 1e9; for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const k = (y * c.width + x) * 4, R = d[k], G = d[k + 1], B = d[k + 2];
    if (R > 140 && G < 90 && B < 90) { red++; rx0 = Math.min(rx0, x); rx1 = Math.max(rx1, x); ry0 = Math.min(ry0, y); } if (B > 140 && R < 90 && G < 120) { blue++; by0 = Math.min(by0, y); } }
  return { w: c.width, h: c.height, red, blue, redW: (rx1 - rx0) / c.width, redTop: ry0 / c.height, blueTop: by0 / c.height, page: e.blank }; }, i);
// ---- 1) from the library ----
{ const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  const straighten = async (f) => { await p.setInputFiles('#fileScan', f); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(300); await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]'); };
  await p.setInputFiles('#fileScan', `${OUT}/book.jpg`); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(300);
  ok(await p.isVisible('#sheet .scan-kinds [data-kind="book"]'), 'the edges screen offers Document / Book / ID card');
  await p.click('#sheet .scan-kinds [data-kind="book"]'); await p.waitForTimeout(300); await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]');
  ok(/Add 2 pages/.test(await p.textContent('#sheet [data-act="scan-add"]')), 'Book: the button says "Add 2 pages"');
  await p.click('#sheet [data-act="scan-add"]'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2, null, { timeout: 30000 }).catch(() => { });
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 2, 'one photo of an open book → two pages');
  const L = await look(p, 0), R = await look(p, 1);
  ok(L.red > 50 && L.blue < 20 && R.blue > 50 && R.red < 20, `split at the fold: the left page has its red mark only, the right its blue (${L.red}/${L.blue}, ${R.red}/${R.blue})`);
  ok(L.h > L.w && R.h > R.w, `both pages upright (${L.w}×${L.h}, ${R.w}×${R.h})`);
  ok(/Pages 1 and 2/.test(await p.textContent('#sheet')), 'it says both pages were added');
  await p.click('#sheet [data-act="scan-done"]').catch(() => { });
  // ID card
  await straighten(`${OUT}/front.jpg`); await p.click('#sheet .scan-kinds [data-kind="id"]'); await p.waitForTimeout(200);
  ok(/Keep the front/.test(await p.textContent('#sheet [data-act="scan-add"]')), 'ID card: the first is the front ("Keep the front")');
  await p.click('#sheet [data-act="scan-add"]'); await p.waitForSelector('#sheet [data-act="scan-back-side"]', { timeout: 15000 });
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 2, '…kept, no page yet; asks for the back');
  await p.click('#sheet [data-act="scan-back-side"]'); await p.waitForTimeout(700); await p.evaluate(() => { for (const id of ['#fileScan', '#fileScanPick']) document.querySelector(id).click = () => { }; }); await p.evaluate(() => document.querySelector('[data-act="cam-photos2"], [data-act="cam-photos"]')?.click()); await p.waitForTimeout(400); // (the back comes from the library; × on the question adds the front alone since 3.1.6)
  await p.setInputFiles('#fileScan', `${OUT}/back.jpg`); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(300); await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]');
  ok(await p.isVisible('#sheet [data-scan="card-back"]'), '…the next photo is its back');
  await p.click('#sheet [data-act="scan-add"]'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 3, null, { timeout: 30000 }).catch(() => { });
  const C = await look(p, 2);
  ok(C.page && C.page.w === 612 && C.page.h === 792, `both sides on one Letter page (${JSON.stringify(C.page)})`);
  ok(C.red > 50 && C.blue > 50 && C.redTop < C.blueTop, `the front above, the back below (top ${C.redTop.toFixed(2)} / ${C.blueTop.toFixed(2)})`);
  ok(Math.abs(C.redW - 85.6 / 25.4 / 8.5) < 0.03, `the card at its true size: ${(C.redW * 8.5 * 25.4).toFixed(1)} mm wide (85.6 mm)`);
  await p.close(); }
// ---- 2) from the camera ----
const FAKE = (file) => { window.__img = file; const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1440; const g = cv.getContext('2d');
  const im = new Image(); im.onload = () => { const draw = () => g.drawImage(im, 0, 0, 1920, 1440); setInterval(draw, 33); draw(); }; im.src = file;
  window.__setImg = (f) => { im.src = f; };
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
  delete window.ImageCapture; navigator.mediaDevices.getUserMedia = async () => cv.captureStream(30); };
{ const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/__fx/*', (rt) => rt.fulfill({ path: `${OUT}/${rt.request().url().split('/').pop()}`, headers: { 'content-type': 'image/jpeg' } }));
  await ctx.addInitScript(FAKE, 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'); await ctx.addInitScript(() => { try { localStorage.setItem('pdfstudio.camReview', '0'); localStorage.setItem('pdfstudio.flash', 'off'); } catch { } });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile');
  await p.click('.tile[data-tile="scan"]'); await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.running, null, { timeout: 8000 });
  await p.click('[data-act="cam-auto"]'); await p.click('.cam-bottom [data-kind="book"]');
  ok(/both facing pages/.test(await p.evaluate(() => window.__pdfstudio.Scan.Live.liveState()?.hint || '')), 'camera: Book chosen, it says what to do');
  await p.evaluate(() => window.__setImg('/__fx/book.jpg')); // (only now: Auto would take it as a page before it is off)
  await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.shown, null, { timeout: 30000 }).catch(() => { }); await p.waitForTimeout(500); await p.click('[data-act="cam-shot"]'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2 && /Pages 1 and 2/.test(window.__pdfstudio.Scan.Live.liveState()?.hint || ''), null, { timeout: 60000 }).catch(() => { });
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 2 && /Pages 1 and 2/.test(await p.evaluate(() => window.__pdfstudio.Scan.Live.liveState()?.hint || '')), 'camera: one shot of a book → two pages');
  await p.click('[data-act="cam-retake"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 0, 'Retake takes back both pages of the shot');
  // ID card front only, then close: the front is not lost
  await p.click('.cam-bottom [data-kind="id"]'); await p.evaluate(() => window.__setImg('/__fx/front.jpg')); await p.waitForTimeout(1500);
  await p.click('[data-act="cam-shot"]'); await p.waitForFunction(() => /Front of the card kept/.test(window.__pdfstudio.Scan.Live.liveState()?.hint || ''), null, { timeout: 45000 }).catch(() => { });
  ok(/Front of the card kept/.test(await p.evaluate(() => window.__pdfstudio.Scan.Live.liveState()?.hint || '')), 'camera: ID card – the front kept, asks for the back');
  await p.click('[data-act="cam-done"]'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 45000 }).catch(() => { });
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 1 && /front was added as a page on its own/.test(await p.textContent('#toast')), 'closed with only the front: it is added on its own, and said so');
  await ctx.close(); }
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2449: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
