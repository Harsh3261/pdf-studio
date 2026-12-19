// Camera review: move the corners (2.24). Shared harness from livereview.mjs (2.21). After a page is captured the camera pauses on the straightened, cleaned page –
// Retake (nothing added, the page is captured again), Keep & scan next (added; the same page is not taken twice), a
// clean-up change in the check re-cleans the shown page, Done (added, camera closes, OCR offered). "Check each page"
// off goes back to continuous capture and is remembered.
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



// where corner i of the adjuster is on screen, and the adjuster's picture scale (screen px per picture px)
const dot = (p, i) => p.evaluate((i) => { const r = document.querySelector(`.cam-adj-dot[data-corner="${i}"]`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, i);
const drag = async (p, mobile, i, dx, dy) => {
  const [x, y] = await dot(p, i);
  if (mobile) {
    const cdp = await p.context().newCDPSession(p);
    const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await tp('touchStart', x, y); for (let k = 1; k <= 6; k++) await tp('touchMove', x + dx * k / 6, y + dy * k / 6); await p.waitForTimeout(80); await tp('touchEnd'); await cdp.detach();
  } else { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 6 }); await p.mouse.up(); }
  await p.waitForTimeout(120);
};
// (the same page: the same shape – since 2.45.4 the review's quick copy is followed by a sharper one, so its pixel size grows)
const sameShape = (a, b) => !!a && !!b && Math.abs(a[0] / a[1] - b[0] / b[1]) < 0.01;
const picSize = (p) => p.evaluate(() => { const c = document.querySelector('.cam-review-pic canvas'); return c ? [c.width, c.height] : null; });
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const { b, p, errs, st, show, tap, until } = await session(mobile);
  await p.evaluate(() => localStorage.removeItem('pdfstudio.camReview'));
  await show('desk'); await tap('.tile[data-tile="scan"]'); await until(s => s?.running && s.vw === 1920, 6000);
  await show('A'); let [s] = await until(s => s.reviewing, 6000);
  const q0 = s.last, size0 = await picSize(p);
  ok(s.reviewing && qerr(q0, TRUTH.A) < 0.02 && await p.isVisible('[data-act="cam-review-adjust"]'), `${tag} captured page A (corners ${pct(qerr(q0, TRUTH.A))} off); the check offers Corners`);
  await tap('[data-act="cam-review-adjust"]'); await p.waitForSelector('.cam-adjust');
  // the four dots sit on the found corners
  const scale = await p.evaluate(() => { const c = document.querySelector('.cam-adj-stage canvas').getBoundingClientRect(); return c.width / 1920; });
  const view = await p.evaluate(() => { const r = document.querySelector('.cam-adj-stage canvas').getBoundingClientRect(); return [r.left, r.top]; });
  const onDots = [];
  for (let i = 0; i < 4; i++) { const [x, y] = await dot(p, i); onDots.push(Math.hypot((x - view[0]) / scale - q0[i][0], (y - view[1]) / scale - q0[i][1])); }
  ok(Math.max(...onDots) < 6, `${tag} the corner dots sit on the found corners (worst ${Math.max(...onDots).toFixed(1)} px)`);
  if (mobile) { const lay = await p.evaluate(() => [...document.querySelectorAll('.cam-adjust .cam-review-acts button')].map(b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && r.height >= 44; })); ok(lay.length === 3 && lay.every(Boolean), `${tag} Whole picture / Cancel / Straighten on screen and finger-sized`); }
  await p.screenshot({ path: `${DIR}/adjust-${mobile ? 'phone' : 'desk'}.png` });
  // Escape / Cancel leave everything as it was (and Escape does not retake)
  await drag(p, mobile, 0, 40, 40);
  if (mobile) await tap('[data-act="cam-adjust-cancel"]'); else await p.keyboard.press('Escape');
  await p.waitForTimeout(200); s = await st();
  ok(!(await p.$('.cam-adjust')) && s.reviewing && qerr(s.last, q0) < 1e-6 && sameShape(await picSize(p), size0), `${tag} ${mobile ? 'Cancel' : 'Escape'} closes the corners without changing the page (still checking it)`);
  // pull the top-left corner in, straighten: only that corner moves, by the amount dragged; the page is re-made
  await tap('[data-act="cam-review-adjust"]'); await p.waitForSelector('.cam-adjust');
  const DX = 60, DY = 45; await drag(p, mobile, 0, DX, DY);
  await tap('[data-act="cam-adjust-apply"]'); await p.waitForTimeout(400); s = await st();
  const moved = s.last.map((c, i) => Math.hypot(c[0] - q0[i][0], c[1] - q0[i][1]));
  const want = Math.hypot(DX, DY) / scale;
  ok(!(await p.$('.cam-adjust')) && Math.abs(moved[0] - want) < want * 0.08 && Math.max(...moved.slice(1)) < 2, `${tag} Straighten: top-left moved ${moved[0].toFixed(0)} px (dragged ${want.toFixed(0)}), the others stayed`);
  const size1 = await picSize(p);
  ok(size1 && JSON.stringify(size1) !== JSON.stringify(size0) && /straightened from your corners/.test(await p.textContent('.cam-review > .cam-review-top')), `${tag} the page is straightened again from the new corners (${size0} → ${size1}) and says so`);
  // drag it back onto the true corner: the page comes back to the right shape
  await tap('[data-act="cam-review-adjust"]'); await p.waitForSelector('.cam-adjust');
  { const [x, y] = await dot(p, 0), v = await p.evaluate(() => { const r = document.querySelector('.cam-adj-stage canvas').getBoundingClientRect(); return [r.left, r.top]; }); await drag(p, mobile, 0, view[0] + TRUTH.A[0][0] * scale - x, view[1] + TRUTH.A[0][1] * scale - y); }
  await tap('[data-act="cam-adjust-apply"]'); await p.waitForTimeout(400); s = await st();
  ok(qerr(s.last, TRUTH.A) < 0.01, `${tag} corner put back on the page corner → ${pct(qerr(s.last, TRUTH.A))} off the true page`);
  // "Whole picture" + Straighten = the full frame
  await tap('[data-act="cam-review-adjust"]'); await p.waitForSelector('.cam-adjust'); await tap('[data-act="cam-adjust-reset"]'); await tap('[data-act="cam-adjust-apply"]'); await p.waitForTimeout(400); s = await st();
  ok(qerr(s.last, [[0, 0], [1920, 0], [1920, 1440], [0, 1440]]) < 0.002, `${tag} Whole picture uses the full frame`);
  // a twisted shape can't be straightened: the button refuses with a message, nothing changes
  await tap('[data-act="cam-review-adjust"]'); await p.waitForSelector('.cam-adjust');
  { const a = await dot(p, 0), c2 = await dot(p, 2); await drag(p, mobile, 0, c2[0] - a[0] + 5, c2[1] - a[1] + 5); }
  const dis = await p.evaluate(() => document.querySelector('[data-act="cam-adjust-apply"]').getAttribute('aria-disabled') === 'true');
  if (mobile) await p.tap('[data-act="cam-adjust-apply"]', { force: true }); else await p.click('[data-act="cam-adjust-apply"]', { force: true }); // looks off, still answers a tap
  await p.waitForTimeout(200);
  ok(dis && /don’t make a page/.test(await p.textContent('#toast')) && await p.$('.cam-adjust'), `${tag} a crossed shape: Straighten is greyed and a tap says why`);
  await tap('[data-act="cam-adjust-cancel"]');
  // Keep: the corrected page is what gets added
  await tap('[data-act="cam-review-keep"]'); [s] = await until(s => s.count === 1 && !s.reviewing, 15000);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.at(-1)?.objs.some(o => o.base), null, { timeout: 15000 }); // (the page is added once its picture is made)
  const pg = await p.evaluate(() => { const e = window.__pdfstudio.S.pages.at(-1); const im = e.objs.find(o => o.base); const a = window.__pdfstudio.S.assets.get(im.asset); return [a.w, a.h]; });
  ok(s.count === 1 && Math.abs(pg[0] / pg[1] - 1920 / 1440) < 0.02, `${tag} Keep adds the page as straightened (${pg.join('×')}, the full frame's shape)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
const f = results.filter(x => !x).length; console.log(`\ncornerfix: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
