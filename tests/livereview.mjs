// Camera: check each capture (2.21). After a page is captured the camera pauses on the straightened, cleaned page –
// Retake (nothing added, the page is captured again), Keep & scan next (added; the same page is not taken twice), a
// clean-up change in the check re-cleans the shown page, Done (added, camera closes, OCR offered). "Check each page"
// off goes back to continuous capture and is remembered. Photo Report: "Take photos with the camera" (and its Camera
// button) opens the same camera for plain photos, always checked: Retake / Keep & take another / Done.
// node tests/livereview.mjs [base]  (same synthetic camera as livescan.mjs)
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const DIR = '/tmp/livescan'; fs.mkdirSync(DIR, { recursive: true });
execFileSync('python3', [new URL('./live-frames.py', import.meta.url).pathname, DIR]);
const TRUTH = JSON.parse(fs.readFileSync(`${DIR}/truth.json`, 'utf8')), NAMES = Object.keys(TRUTH);
const LETTER = '/tmp/livescan/letter.pdf';
{ const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m); const d = await PL.PDFDocument.create(); d.addPage([612, 792]); d.addPage([612, 792]); fs.writeFileSync(LETTER, await d.save()); }
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
// finishing a scan offers OCR ("Make the scan searchable?"): read the question, answer Not now
const offerOCR = async (p) => { const t = await p.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelector('#modal').textContent, null, { timeout: 4000 }).then(h => h.jsonValue()).catch(() => ''); for (const bt of await p.$$('#modalActions button')) if (/Not now/.test(await bt.textContent())) { await bt.click(); break; } await p.waitForTimeout(200); return t; };
const DIAG = Math.hypot(1920, 1440);
const qerr = (q, t) => q && t ? Math.max(...q.map((p, i) => Math.hypot(p[0] - t[i][0], p[1] - t[i][1]))) / DIAG : Infinity;
const pct = (x) => (x * 100).toFixed(2) + '%';

// fake camera: a canvas stream showing one frame at a time (window.__cam.show(name))
const FAKE = () => {
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1440; const g = cv.getContext('2d');
  const imgs = {}; let cur = null;
  const paint = () => { if (cur && imgs[cur]) g.drawImage(imgs[cur], 0, 0); else { g.fillStyle = '#222'; g.fillRect(0, 0, 1920, 1440); } };
  setInterval(paint, 33);
  const cam = window.__cam = { calls: [], mode: 'ok', streams: [], canvas: cv,
    async load(n, url) { const i = new Image(); i.src = url; await i.decode(); imgs[n] = i; },
    show(n) { cur = n; paint(); },
    async gum(c) { cam.calls.push(JSON.parse(JSON.stringify(c))); if (cam.mode === 'deny') throw new DOMException('Permission denied', 'NotAllowedError'); if (cam.mode === 'none') throw new DOMException('No camera', 'NotFoundError'); paint(); const s = cv.captureStream(30); cam.streams.push(s); return s; } };
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
  navigator.mediaDevices.getUserMedia = (c) => cam.gum(c);
  const all = []; window.__canvases = all; const ce = Document.prototype.createElement; Document.prototype.createElement = function (t, o) { const e = ce.call(this, t, o); if (String(t).toLowerCase() === 'canvas') all.push(e); return e; };
};

async function session(mobile) {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } : {}) });
  await ctx.addInitScript(FAKE);
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('rv')) { localStorage.setItem('pdfstudio.camReview', '0'); sessionStorage.setItem('rv', '1'); } } catch { } });
  await ctx.route('**/__live/*', (r) => r.fulfill({ path: `${DIR}/${r.request().url().split('/').pop()}`, contentType: 'image/jpeg' }));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.evaluate(async (names) => { for (const n of names) await window.__cam.load(n, `/__live/${n}.jpg`); }, NAMES);
  const st = () => p.evaluate(() => window.__pdfstudio.Scan.Live.liveState());
  const show = (n) => p.evaluate((n) => window.__cam.show(n), n);
  const tap = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); };
  const until = async (f, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await st(); if (f(s)) return [s, Date.now() - t]; await p.waitForTimeout(60); } return [await st(), -1]; };
  return { b, p, errs, st, show, tap, until };
}


const grey = (p) => p.evaluate(() => { const c = document.querySelector('.cam-review-pic canvas'); if (!c) return null; const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; let col = 0, n = 0; for (let i = 0; i < d.length; i += 64) { n++; if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 30) col++; } return col / n; });
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const { b, p, errs, st, show, tap, until } = await session(mobile);
  await p.evaluate(() => localStorage.removeItem('pdfstudio.camReview'));
  await show('desk');
  await tap('.tile[data-tile="scan"]');
  await until(s => s?.running && s.vw === 1920, 6000);
  ok((await st()).review && /Check each page: on/.test(await p.textContent('[data-act="cam-review"]')), `${tag} "Check each page" is on by default`);
  await show('A');
  let [s] = await until(s => s.reviewing, 6000);
  const n0 = await p.evaluate(() => window.__pdfstudio.S.pages.length);
  ok(s.reviewing && s.count === 0 && n0 === 0 && await p.isVisible('.cam-review-pic canvas') && await p.isVisible('[data-act="cam-review-keep"]'), `${tag} page held still → captured, and the camera stops on the cleaned page with Retake / Keep / Done (nothing added yet)`);
  await p.screenshot({ path: `${DIR}/review-${mobile ? 'phone' : 'desk'}.png` });
  if (mobile) {
    const lay = await p.evaluate(() => ['[data-act="cam-review-retake"]', '[data-act="cam-review-keep"]', '[data-act="cam-review-done"]'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, Math.round(r.height)]; }));
    ok(lay.every(([inside, h]) => inside && h >= 44), `${tag} the three buttons are on screen and finger-sized ${JSON.stringify(lay)}`);
  }
  // the page looked at closely (2.43.3): double-tap / pinch zooms about the point, one finger moves it, Fit puts it back
  { const zr = () => p.evaluate(() => { const c = document.querySelector('.cam-review-pic canvas'); const m = /scale\(([\d.]+)\)/.exec(c.style.transform || ''); return { k: m ? +m[1] : 1, pct: document.querySelector('[data-cam="zoom"]')?.hidden === false ? document.querySelector('[data-cam="zoom"]').textContent : '', fit: !document.querySelector('[data-act="cam-zoom-fit"]')?.hidden, hint: !!document.querySelector('[data-cam="zoom-hint"]') }; });
    const box = await p.evaluate(() => { const r = document.querySelector('.cam-review-pic').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    ok((await zr()).hint, `${tag} the check says it can be zoomed`);
    if (mobile) {
      const cdp = await p.context().newCDPSession(p);
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      await touch('touchStart', [[box[0] - 30, box[1]], [box[0] + 30, box[1]]]);
      for (let i = 1; i <= 6; i++) await touch('touchMove', [[box[0] - 30 - i * 15, box[1]], [box[0] + 30 + i * 15, box[1]]]);
      await touch('touchEnd', []); await p.waitForTimeout(200);
      const z = await zr(); ok(z.k > 2 && z.fit && /%$/.test(z.pct), `${tag} pinch: the page zooms in (${JSON.stringify(z)})`);
    } else {
      await p.mouse.dblclick(box[0], box[1]); await p.waitForTimeout(200);
      let z = await zr(); ok(z.k === 2.5 && z.fit && z.pct === '250%', `${tag} double-click: zoomed in (${JSON.stringify(z)})`);
      await p.mouse.move(box[0], box[1]); await p.mouse.down(); await p.mouse.move(box[0] + 60, box[1] + 40, { steps: 4 }); await p.mouse.up();
      const moved = await p.evaluate(() => document.querySelector('.cam-review-pic canvas').style.transform);
      ok(/translate\((?!0px, 0px)/.test(moved), `${tag} dragged while zoomed: the page moves (${moved})`);
      await p.mouse.move(box[0], box[1]); await p.keyboard.down('Control'); await p.mouse.wheel(0, -200); await p.keyboard.up('Control'); await p.waitForTimeout(150);
      z = await zr(); ok(z.k > 2.5, `${tag} Ctrl + wheel zooms further (${z.k.toFixed(2)})`);
    }
    await tap('[data-act="cam-zoom-fit"]'); await p.waitForTimeout(150);
    const z = await zr(); ok(z.k === 1 && !z.fit, `${tag} Fit: the whole page again (${JSON.stringify(z)})`);
  }
  await tap('[data-act="cam-review-retake"]');
  s = await st();
  ok(!s.reviewing && s.count === 0 && !(await p.$('.cam-review')), `${tag} Retake: nothing added, back to the camera ("${s.hint}")`);
  [s] = await until(s => s.reviewing, 6000);
  ok(s.reviewing, `${tag} the page held still is captured again`);
  await tap('[data-act="cam-review-keep"]');
  [s] = await until(s => s.count === 1 && !s.reviewing, 3000);
  ok(s.count === 1 && (await p.evaluate(() => window.__pdfstudio.S.pages.length)) === 1 && /Page 1 added/.test(s.hint), `${tag} Keep & scan next: page 1 added ("${s.hint}")`);
  await p.waitForTimeout(2500); s = await st();
  ok(s.count === 1 && !s.reviewing, `${tag} the kept page left in view is not captured again`);
  await show('hand'); await p.waitForTimeout(600); await show('B');
  [s] = await until(s => s.reviewing, 6000);
  const g0 = await grey(p);
  await tap('.cam-review [data-mode="bw"]'); await p.waitForTimeout(400);
  const g1 = await grey(p);
  ok(s.reviewing && g0 > 0.02 && g1 < 0.005, `${tag} changing the clean-up in the check re-cleans the page (colour ${(g0 * 100).toFixed(1)} % → ${(g1 * 100).toFixed(2)} %)`);
  await tap('[data-act="cam-review-done"]'); await p.waitForTimeout(500);
  const oc = await offerOCR(p);
  const v = await p.evaluate(() => ({ n: window.__pdfstudio.S.pages.length, cam: !!document.querySelector('#cam') }));
  ok(v.n === 2 && !v.cam && /searchable/i.test(oc), `${tag} Done: page 2 added, camera closed, OCR offered (${v.n} pages)`);
  // off → continuous, remembered
  await p.evaluate(() => window.__pdfstudio.Scan.Live.openLive()); await until(s => s?.running, 6000);
  await tap('[data-act="cam-review"]');
  ok(!(await st()).review && /off/.test(await p.textContent('[data-act="cam-review"]')), `${tag} "Check each page" turned off`);
  await p.evaluate(() => window.__pdfstudio.Scan.Live.closeLive()); await p.waitForTimeout(300);
  await p.evaluate(() => window.__pdfstudio.Scan.Live.openLive()); await until(s => s?.running, 6000);
  ok(!(await st()).review, `${tag} …and remembered next time`);
  await show('hand'); await p.waitForTimeout(500); await show('A');
  [s] = await until(s => s.count === 1, 6000);
  ok(s.count === 1 && !s.reviewing, `${tag} with it off, pages are added straight away`);
  await p.evaluate(() => { window.__pdfstudio.Scan.Live.closeLive(); localStorage.removeItem('pdfstudio.camReview'); }); await p.waitForTimeout(300); await offerOCR(p);
  // Photo Report camera
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.goto(BASE); await p.waitForSelector('.tile');
  await p.evaluate(async (names) => { for (const n of names) await window.__cam.load(n, `/__live/${n}.jpg`); }, NAMES);
  await show('desk');
  await tap('.tile[data-tile="report"]'); await p.waitForSelector('#sheet [data-act="first-camera"]');
  await p.fill('#sheet input[aria-label="Report title"]', 'Pump inspection');
  await tap('#sheet [data-act="first-camera"]');
  [s] = await until(s => s?.running, 6000);
  ok(s.photo && s.review && await p.textContent('.cam-title') === 'Photo' && !(await p.$('#cam [data-act="cam-auto"]')) && !(await p.isVisible('#cam .cam-bottom .cam-modes')), `${tag} Photo Report → camera for photos (no page finding, no clean-up choices): "${s.hint}"`);
  await tap('[data-act="cam-shot"]'); [s] = await until(s => s.reviewing, 4000);
  await p.screenshot({ path: `${DIR}/review-photo-${mobile ? 'phone' : 'desk'}.png` });
  ok(s.reviewing && await p.isVisible('.cam-review-pic img') && /Keep & take another/.test(await p.textContent('[data-act="cam-review-keep"]')), `${tag} the photo is shown to check first`);
  await tap('[data-act="cam-review-keep"]'); [s] = await until(s => s.count === 1 && !s.reviewing, 4000);
  const r1 = await p.evaluate(() => ({ report: window.__pdfstudio.S.report, n: window.__pdfstudio.S.pages.length, name: window.__pdfstudio.S.fileName }));
  ok(r1.report && r1.n === 2 && r1.name === 'Pump inspection.pdf', `${tag} Keep: the report starts with its title page and the photo (${r1.n} pages, ${r1.name})`);
  await tap('[data-act="cam-shot"]'); await until(s => s.reviewing, 4000); await tap('[data-act="cam-review-retake"]');
  await tap('[data-act="cam-shot"]'); await until(s => s.reviewing, 4000); await tap('[data-act="cam-review-done"]'); await p.waitForTimeout(400);
  const r2 = await p.evaluate(() => ({ n: window.__pdfstudio.S.pages.length, photos: window.__pdfstudio.S.pages.filter(e => e.report === 'photo').length, cam: !!document.querySelector('#cam') }));
  ok(r2.photos === 2 && !r2.cam, `${tag} Retake added nothing; Done added photo 2 and closed (${r2.photos} photos)`);
  await tap('#reportbar .rb[data-t="@camera"]'); [s] = await until(s => s?.running, 6000);
  ok(s?.photo, `${tag} the report bar's Camera button opens it again`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
console.log(`\nlivereview: ${results.filter(Boolean).length}/${results.length} passed`);
