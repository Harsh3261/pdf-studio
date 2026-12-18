// Live camera scan: the camera is replaced by a stream of synthetic camera frames (tests/live-frames.py: invented pages
// photographed on a cluttered desk with known corners), fed through the browser's own getUserMedia / video path.
// Checks: outline traced live and following a moving page; no capture while it moves; automatic capture when it holds
// still, corners to the pixel; the same page (even in dimmer light) never captured twice; next page after a hand swap and
// after a swap in place; page cut off → "move back", no capture; Auto off + shutter; Retake; clean-up mode; Done stops
// the camera; saved PDF; camera stopped in the background and restarted; denied / missing camera → honest message and
// the phone camera / Photos; scanning into an open PDF; phone touch layout. node tests/livescan.mjs [base]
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

// ---------------- desktop: the whole flow ----------------
{
  const tag = '[desktop]'; const { b, p, errs, st, show, tap, until } = await session(false);
  await show('desk');
  await p.click('.tile[data-tile="scan"]');
  const [s0] = await until(s => s?.running && s.vw === 1920, 6000);
  // zoom (2.43.8): 2× then back to 1× (this camera has no zoom of its own: the view is enlarged)
  { await tap('[data-zoom="2"]'); await p.waitForTimeout(250); const z = await st(); const tr = await p.evaluate(() => document.querySelector('.cam-zoomer').style.transform);
    ok(z.zoom === 2 && /scale\(2\)/.test(tr) && await p.getAttribute('[data-zoom="2"]', 'aria-pressed') === 'true', `${tag} zoom 2×: the picture enlarged, 2× lit (${tr})`);
    if (tag.includes('phone')) { const cdp = await p.context().newCDPSession(p); const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      await T('touchStart', [[150, 400], [240, 400]]); for (let i = 1; i <= 5; i++) await T('touchMove', [[150 + i * 8, 400], [240 - i * 8, 400]]); await T('touchEnd', []); await p.waitForTimeout(200);
      const z2 = await st(); ok(z2.zoom < 2 && z2.zoom >= 1, `${tag} pinch in: zoomed out (${z2.zoom})`); }
    await tap('[data-zoom="1"]'); await p.waitForTimeout(250); ok((await st()).zoom === 1 && !(await p.evaluate(() => document.querySelector('.cam-zoomer').style.transform)), `${tag} 1×: back to the whole picture`); }
  const calls = await p.evaluate(() => window.__cam.calls);
  ok(s0?.running && s0.vw === 1920 && s0.vh === 1440 && await p.isVisible('#cam video'), `${tag} Scan opens the live camera (${s0?.vw}×${s0?.vh}), asking for the back camera at up to 4K (${JSON.stringify(calls[0]?.video?.facingMode)}, ${calls[0]?.video?.width?.ideal}×${calls[0]?.video?.height?.ideal})`);
  await p.waitForTimeout(700);
  { const s = await st(); ok(!s.shown && /Point at a page/.test(s.hint) && s.count === 0, `${tag} empty desk: no outline, "${s.hint}"`); }

  // a page sliding in and turning: the outline follows, nothing is captured
  let worst = 0, seen = 0; const lag = [];
  for (let i = 0; i < 10; i++) { await show(`move${i}`); await p.waitForTimeout(170); const s = await st(); if (s.shown) { seen++; if (i >= 2) { const e = qerr(s.shown, TRUTH[`move${i}`]); worst = Math.max(worst, e); lag.push(e); } } }
  { const s = await st(); ok(seen >= 8 && worst < 0.04, `${tag} moving page traced live in ${seen}/10 frames; outline within ${pct(worst)} of the page's true corners while moving (frame diagonal; median ${pct(lag.sort((a, b) => a - b)[lag.length >> 1] || 0)})`); ok(s.count === 0, `${tag} nothing captured while the page moves`); }

  // holds still → captured by itself, corners to the pixel
  const t0 = Date.now(); await show('A');
  const [sA, msA] = await until(s => s.count === 1, 5000);
  ok(sA.count === 1, `${tag} page held still → captured by itself after ${msA} ms`);
  ok(qerr(sA.last, TRUTH.A) < 0.004, `${tag} captured corners within ${pct(qerr(sA.last, TRUTH.A))} of the true corners (${(qerr(sA.last, TRUTH.A) * DIAG).toFixed(1)} px)`);
  const pg = await p.evaluate(() => { const { S } = window.__pdfstudio; const e = S.pages[0]; const a = S.assets.get(e.objs[0].asset); return { n: S.pages.length, name: S.fileName, blank: e.blank, img: [a.w, a.h] }; });
  ok(pg.n === 1 && pg.name === 'Scan.pdf' && pg.blank.w === 612 && pg.blank.h === 792 && pg.img[1] > pg.img[0] * 1.25, `${tag} page added to ${pg.name}: Letter ${pg.blank.w}×${pg.blank.h}, picture ${pg.img.join('×')} (upright)`);
  { const v = await p.evaluate(() => ({ thumb: !document.querySelector('.cam-thumb').classList.contains('empty'), count: document.querySelector('.cam-count').textContent, done: document.querySelector('.cam-done').textContent, retake: !document.querySelector('[data-act="cam-retake"]').hidden })); ok(v.thumb && v.count === '1' && v.done === 'Done (1)' && v.retake, `${tag} thumbnail shows 1, "${v.done}", Retake offered`); }

  // same page stays (and in dimmer light): never a second automatic capture
  await p.waitForTimeout(1800); await show('Adim'); await p.waitForTimeout(1800);
  { const s = await st(); ok(s.count === 1 && /captured – show the next page/.test(s.hint), `${tag} same page left in view 3.6 s (also dimmer): still 1 page – "${s.hint}"`); }

  // hand swaps the page → next page captured
  await show('hand'); await p.waitForTimeout(700); await show('B');
  { const [s, ms] = await until(s => s.count === 2, 5000); ok(s.count === 2 && qerr(s.last, TRUTH.B) < 0.004, `${tag} hand swaps in the next page → captured after ${ms} ms (corners within ${pct(qerr(s.last, TRUTH.B))})`); }
  // swapped in place without the outline ever breaking → still recognised as a new page
  await show('C');
  { const [s, ms] = await until(s => s.count === 3, 5000); ok(s.count === 3, `${tag} page replaced in the same spot (outline never broke) → new page captured after ${ms} ms`); }
  await p.waitForTimeout(2000); { const s = await st(); ok(s.count === 3, `${tag} …and not captured twice (${s.count})`); }

  // cut off at the edge → asked to move back, nothing captured
  await show('cut'); await p.waitForTimeout(2200);
  { const s = await st(); ok(s.count === 3 && /Move back/.test(s.hint), `${tag} page cut off at the edge: "${s.hint}", no capture`); }

  // Auto off → nothing by itself; shutter captures
  await tap('[data-act="cam-auto"]'); await show('A'); await p.waitForTimeout(2200);
  { const s = await st(); ok(s.count === 3 && !s.auto && /tap the button/.test(s.hint) && await p.getAttribute('[data-act="cam-auto"]', 'aria-pressed') === 'false', `${tag} Auto capture off: page held 2.2 s, nothing captured – "${s.hint}"`); }
  await tap('[data-act="cam-shot"]');
  { const [s] = await until(s => s.count === 4, 4000); ok(s.count === 4 && qerr(s.last, TRUTH.A) < 0.004, `${tag} shutter captures it (corners within ${pct(qerr(s.last, TRUTH.A))})`); }

  // Retake: last page removed; with Auto back on the page in view is captured again
  await tap('[data-act="cam-retake"]');
  { const v = await p.evaluate(() => ({ n: window.__pdfstudio.S.pages.length, s: window.__pdfstudio.Scan.Live.liveState() })); ok(v.n === 3 && v.s.count === 3 && /removed/.test(v.s.hint), `${tag} Retake removes the last page (${v.n} left) – "${v.s.hint}"`); }
  await tap('[data-act="cam-auto"]');
  { const [s, ms] = await until(s => s.count === 4, 5000); ok(s.count === 4, `${tag} Auto back on: the page in view captured again after ${ms} ms`); }

  // clean-up mode for the next pages
  if (!(await p.isVisible('[data-mode="bw"]'))) await tap('[data-act="cam-filter-toggle"]'); await tap('[data-mode="bw"]'); await show('hand'); await p.waitForTimeout(600); await show('B');
  { const [s] = await until(s => s.count === 5, 5000);
    const gray = await p.evaluate(async () => { const { S } = window.__pdfstudio; const a = S.assets.get(S.pages.at(-1).objs[0].asset); const i = new Image(); i.src = a.url; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); /* full size: a shrunk copy greys the edges itself */ const d = g.getImageData(0, 0, c.width, c.height).data; let col = 0, mid = 0; for (let k = 0; k < d.length; k += 4) { if (Math.abs(d[k] - d[k + 1]) > 12 || Math.abs(d[k + 1] - d[k + 2]) > 12) col++; if (d[k] > 60 && d[k] < 190) mid++; } c.width = 0; return { col: col / (d.length / 4), mid: mid / (d.length / 4) }; });
    ok(s.count === 5 && gray.col < 0.01 && gray.mid < 0.08, `${tag} "Black & white" chosen → next page is black and white (colour ${pct(gray.col)}, greys ${pct(gray.mid)})`); }

  // the phone takes the camera away in the background; it comes back
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await p.waitForTimeout(300);
  const bg = await p.evaluate(() => ({ s: window.__pdfstudio.Scan.Live.liveState(), ended: window.__cam.streams.at(-1).getTracks().every(t => t.readyState === 'ended') }));
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  const [back] = await until(s => s.running && s.vw === 1920, 5000);
  ok(!bg.s.running && bg.ended && back.running && await p.evaluate(() => window.__cam.calls.length) === 2, `${tag} app in the background → camera released; back → camera restarted`);

  // cost of tracing a frame
  { const s = await st(); ok(s.cost > 0 && s.cost < 80, `${tag} tracing costs ${s.cost} ms a frame here (outline refreshed ~${Math.round(1000 / Math.max(70, s.cost * 1.5))}× a second)`); }

  // Done → camera off, pages in the document, nothing left holding memory
  await show('desk'); await p.waitForTimeout(400);
  await tap('[data-act="cam-done"]');
  await p.waitForTimeout(400);
  { const t = await offerOCR(p); ok(/Make the scan searchable/.test(t) && /5 scanned pages/.test(t), `${tag} Done offers to make the 5 scanned pages searchable (answered Not now)`); }
  const said = await p.textContent('#toast'); await p.waitForFunction(() => window.__pdfstudio.S.pages.every(e => e.ocr), null, { timeout: 120000 }).catch(() => { }); await p.waitForTimeout(600); // (the words are read in the background since 2.45: its picture is let go once read)
  const fin = await p.evaluate(() => ({ cam: !!document.querySelector('#cam'), ended: window.__cam.streams.every(s => s.getTracks().every(t => t.readyState === 'ended')), n: window.__pdfstudio.S.pages.length, toast: document.querySelector('#toast').textContent, held: window.__canvases.filter(c => !c.isConnected && c !== window.__cam.canvas && c.width * c.height > 50000).length }));
  ok(!fin.cam && fin.ended && fin.n === 5 && /5 (pages scanned|picture pages)/.test(said), `${tag} Done: camera off, ${fin.n} pages in the document – "${said}"`);
  ok(fin.held === 0, `${tag} no full-size camera frames left holding memory (${fin.held})`);
  await tap('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const out = `${DIR}/live-scan.pdf`; await dl.saveAs(out); await p.click('#sheetClose').catch(() => { });
  const info = spawnSync('pdfinfo', [out], { encoding: 'utf8' }).stdout, imgs = spawnSync('pdfimages', ['-list', out], { encoding: 'utf8' }).stdout.split('\n').filter(l => /^\s+\d+\s+\d+\s+image/.test(l));
  ok(/Pages:\s+5/.test(info) && imgs.length === 5 && /612 x 792/.test(info), `${tag} saved PDF: 5 Letter pages, ${imgs.length} scanned pictures (${imgs.map(l => l.trim().split(/\s+/).slice(3, 5).join('×')).join(', ')})`);

  // into an open PDF from Pages → Scan page; Escape closes
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.setInputFiles('#fileOpen', LETTER);
  try { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 2500 }); for (const bt of await p.$$('#modalActions button')) if (/Open as new/.test(await bt.textContent())) { await bt.click(); break; } } catch { }
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(400);
  await show('A'); await p.evaluate(() => window.__pdfstudio.Scan.startScan());
  { const [s] = await until(s => s?.count === 1, 6000); await p.keyboard.press('Escape'); await p.waitForTimeout(300); await offerOCR(p);
    const v = await p.evaluate(() => ({ n: window.__pdfstudio.S.pages.length, name: window.__pdfstudio.S.fileName, cam: !!document.querySelector('#cam') }));
    ok(s?.count === 1 && v.n === 3 && /letter/.test(v.name) && !v.cam, `${tag} Scan page with a PDF open: page added to ${v.name} (${v.n} pages); Escape closes the camera`); }
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}

// ---------------- no camera allowed / no camera API ----------------
{
  const tag = '[desktop]'; const { b, p, errs, st } = await session(false);
  await p.evaluate(() => { window.__cam.mode = 'deny'; });
  await p.click('.tile[data-tile="scan"]');
  await p.waitForSelector('#cam .cam-err:not([hidden])', { timeout: 5000 }).catch(() => { });
  const msg = await p.textContent('#cam .cam-err').catch(() => '');
  ok(/Camera access is blocked/.test(msg) && /phone camera or pick one from Photos/.test(msg), `${tag} camera access refused → says so and how to allow it: "${msg.slice(0, 110)}…"`);
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), p.click('[data-act="cam-native2"]')]);
  ok(fc && !(await p.$('#cam')), `${tag} …"Phone camera" opens the phone's camera / file picker, live camera closed`);
  await p.evaluate(() => { window.__cam.mode = 'none'; });
  await p.click('.tile[data-tile="scan"]'); await p.waitForSelector('#cam .cam-err:not([hidden])', { timeout: 5000 }).catch(() => { });
  ok(/No camera was found/.test(await p.textContent('#cam .cam-err').catch(() => '')), `${tag} no camera → "No camera was found on this device." with the same alternatives`);
  await p.click('[data-act="cam-close"]');
  await p.evaluate(() => { navigator.mediaDevices.getUserMedia = undefined; });
  const [fc2] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), p.click('.tile[data-tile="scan"]')]);
  ok(fc2 && !(await p.$('#cam')), `${tag} browser without live camera → goes straight to the phone camera / photo flow (as before)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}

// ---------------- phone touch ----------------
{
  const tag = '[phone touch]'; const { b, p, errs, st, show, tap, until } = await session(true);
  await show('desk'); await p.tap('.tile[data-tile="scan"]');
  await until(s => s?.running && s.vw === 1920, 6000);
  const lay = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const vw = innerWidth, vh = innerHeight; const els = ['.cam-shot', '.cam-done', '[data-act="cam-close"]', '[data-act="cam-auto"]', '[data-act="cam-photos"]', '[data-act="cam-native"]'].map(s => [s, r(s)]); return { inView: els.every(([, b]) => b.left >= 0 && b.top >= 0 && b.right <= vw + 0.5 && b.bottom <= vh + 0.5 && b.width >= 36 && b.height >= 36), shot: r('.cam-shot'), vid: r('.cam-video'), vw, vh, bad: els.filter(([, b]) => !(b.left >= 0 && b.top >= 0 && b.right <= vw + 0.5 && b.bottom <= vh + 0.5 && b.width >= 36 && b.height >= 36)).map(([s]) => s) }; });
  ok(lay.inView && lay.shot.width >= 70, `${tag} camera screen fits the phone: every control on screen and at least 36 px (shutter ${Math.round(lay.shot.width)} px)${lay.bad.length ? ' – off: ' + lay.bad.join(', ') : ''}`);
  await show('A'); { const [s, ms] = await until(s => s.count === 1, 5000); ok(s.count === 1 && qerr(s.last, TRUTH.A) < 0.004, `${tag} page captured by itself after ${ms} ms`); }
  await show('hand'); await p.waitForTimeout(600); await show('B'); { const [s] = await until(s => s.count === 2, 5000); ok(s.count === 2, `${tag} next page captured`); }
  await p.tap('[data-act="cam-retake"]'); await p.waitForTimeout(200); { const s = await st(); ok(s.count === 1, `${tag} Retake by touch (${s.count} left)`); }
  await p.tap('[data-act="cam-auto"]'); await p.tap('[data-act="cam-shot"]'); { const [s] = await until(s => s.count === 2, 4000); ok(s.count === 2, `${tag} shutter by touch`); }
  await p.tap('.cam-bottom .cam-mini'); await p.waitForSelector('.cam-view'); await p.tap('[data-act="cam-view-all"]'); await p.waitForTimeout(400); ok(await p.isVisible('.cam-tray') && await p.locator('.cam-tray-card').count() === 2, `${tag} tapping the thumbnail shows the pages taken so far`);
  await p.tap('[data-act="tray-save"]'); await p.waitForTimeout(400); await offerOCR(p);
  const v = await p.evaluate(() => ({ cam: !!document.querySelector('#cam'), n: window.__pdfstudio.S.pages.length, ended: window.__cam.streams.every(s => s.getTracks().every(t => t.readyState === 'ended')) }));
  ok(!v.cam && v.n === 2 && v.ended, `${tag} Save PDF there finishes: camera off, ${v.n} pages`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
console.log(`\nlivescan: ${results.filter(Boolean).length}/${results.length} passed`);
