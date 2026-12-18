// Controls out of the way (2.20). node tests/less.mjs [base]   Desktop + phone touch.
// Selection handles are small dots (the grab area stays finger-sized and see-through) and still resize; the zoom /
// page pill fades when untouched and steps aside while drawing; the tool hint shrinks to its Done button after the
// first stroke; the tool options bar folds to an "Options" chip and back (remembered); long documents get a page
// handle on the right edge that drags through the pages with "Page n / N"; short ones don't.
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/less'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
for (const [n, name] of [[30, 'long'], [2, 'short']]) {
  const doc = await PL.PDFDocument.create(), F = await doc.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) { const p = doc.addPage([612, 792]); p.drawText(`Page ${i + 1}`, { x: 72, y: 700, size: 24, font: F }); }
  fs.writeFileSync(`${OUT}/${name}.pdf`, await doc.save());
}
async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  await ctx.addInitScript(() => { try { sessionStorage.clear(); } catch { } }); // (each visit as a new tab: unsaved work is not brought back by itself)
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const pick = async (tab, tool) => {
    await p.click(`.tab[data-tab="${tab}"]`);
    if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
    else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
    await p.waitForTimeout(200);
  };
  const open = async (f, n) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n, n); await p.waitForTimeout(600); };
  await open(`${OUT}/long.pdf`, 30);
  // pill fades when untouched
  await p.waitForTimeout(3800);
  const op1 = await p.evaluate(() => [document.querySelector('#zoomPill').classList.contains('idle'), +getComputedStyle(document.querySelector('#zoomPill')).opacity]);
  if (mobile) await p.tap('#zVal').catch(() => { }); else await p.hover('#zVal');
  await p.waitForTimeout(400);
  const op2 = await p.evaluate(() => +getComputedStyle(document.querySelector('#zoomPill')).opacity);
  await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('#zmenu')?.remove());
  ok(op1[0] && op1[1] < 0.5 && op2 > 0.9, `${tag} zoom pill fades when untouched (${op1[1].toFixed(2)}) and comes back when touched (${op2.toFixed(2)})`);
  // draw a rectangle: pill steps aside while the finger is down, hint shrinks
  await pick('comment', 'rect');
  const bannerFull = await p.isVisible('#bannerText');
  const r0 = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); pv.el.scrollIntoView(); const r = pv.el.getBoundingClientRect(); return [r.left + r.width * 0.3, r.top + r.height * 0.3, r.width]; });
  await p.waitForTimeout(200);
  const r1 = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const r = V.views.get(S.pages[0].key).el.getBoundingClientRect(); return [r.left + r.width * 0.3, r.top + r.height * 0.3, r.width]; });
  await p.mouse.move(r1[0], r1[1]); await p.mouse.down(); await p.mouse.move(r1[0] + 60, r1[1] + 40, { steps: 4 });
  const away = await p.evaluate(() => document.querySelector('#zoomPill').classList.contains('away'));
  await p.mouse.move(r1[0] + 120, r1[1] + 80, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(400);
  const back = await p.evaluate(() => !document.querySelector('#zoomPill').classList.contains('away'));
  ok(away && back, `${tag} the pill steps aside while drawing and returns after`);
  const mini = await p.evaluate(() => [document.querySelector('#banner').classList.contains('mini'), getComputedStyle(document.querySelector('#bannerText')).display, !!document.querySelector('#bannerDone').offsetWidth]);
  ok(bannerFull && mini[0] && mini[1] === 'none' && mini[2], `${tag} the tool hint shows, then shrinks to its Done button after the first stroke`);
  // handles: small dots, see-through grab areas, still resize (with Select; the rectangle tool would draw another)
  await pick('comment', 'select');
  if (!(await p.$('.ovl .handle-dot'))) { const c = await p.evaluate(() => { const { S } = window.__pdfstudio; const g = document.querySelector(`[data-id="${S.pages[0].objs.at(-1).id}"]`); const r = g.getBoundingClientRect(); return [r.left + 2, r.top + r.height / 2]; }); await p.mouse.click(...c); await p.waitForTimeout(300); }
  const h = await p.evaluate(() => {
    const dots = [...document.querySelectorAll('.ovl .handle-dot')], grabs = [...document.querySelectorAll('.ovl .handle')];
    return { dots: dots.length, dotPx: Math.max(...dots.map(d => d.getBoundingClientRect().width)), grabPx: Math.min(...grabs.map(g => g.getBoundingClientRect().width)), fill: getComputedStyle(grabs[0]).fill, br: (() => { const g = grabs.find(x => x.dataset.h === '23'); const r = g.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })() };
  });
  ok(h.dots === 4 && h.dotPx <= 14 && h.grabPx >= (mobile ? 22 : 10) && /rgba\(0, 0, 0, 0\)|transparent/.test(h.fill), `${tag} handles: 4 dots ${h.dotPx.toFixed(0)} px, grab areas ${h.grabPx.toFixed(0)} px and see-through (${h.fill})`);
  const w0 = await p.evaluate(() => { const { S } = window.__pdfstudio; const o = S.pages[0].objs.at(-1); return o.rect[2] - o.rect[0]; });
  await p.mouse.move(h.br[0], h.br[1]); await p.mouse.down(); await p.mouse.move(h.br[0] + 40, h.br[1] + 20, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(300);
  const w1 = await p.evaluate(() => { const { S } = window.__pdfstudio; const o = S.pages[0].objs.at(-1); return o.rect[2] - o.rect[0]; });
  ok(w1 > w0 + 10, `${tag} dragging a corner still resizes (${w0.toFixed(0)} → ${w1.toFixed(0)} pt)`);
  // options fold / unfold, remembered
  ok(await p.isVisible('#propbar') && await p.isVisible('#propbar [data-act="props-fold"]'), `${tag} the options bar has a fold button`);
  await p.click('#propbar [data-act="props-fold"]'); await p.waitForTimeout(200);
  const folded = [await p.isHidden('#propbar'), await p.isVisible('#propChip')];
  await p.click('#propChip'); await p.waitForTimeout(200);
  const unfolded = [await p.isVisible('#propbar'), await p.isHidden('#propChip')];
  await p.click('#propbar [data-act="props-fold"]'); await p.waitForTimeout(100);
  ok(folded.every(Boolean) && unfolded.every(Boolean), `${tag} fold → just an “Options” chip; chip → the bar is back`);
  await open(`${OUT}/long.pdf`, 30); await pick('comment', 'rect');
  const kept = [await p.isHidden('#propbar'), await p.isVisible('#propChip')];
  await p.click('#propChip'); await p.waitForTimeout(100);
  ok(kept.every(Boolean), `${tag} the folded bar is remembered after reopening`);
  await pick('view', 'hand');
  // page handle on a long document
  await p.evaluate(() => { window.__pdfstudio.V.scroller.scrollTop = 200; }); await p.waitForTimeout(300);
  const on = await p.evaluate(() => document.querySelector('#scrub').classList.contains('on'));
  const tb = await p.evaluate(() => { const r = document.querySelector('#scrub').getBoundingClientRect(), m = document.querySelector('#main').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, m.bottom]; });
  if (mobile) {
    const cdp = await ctx.newCDPSession(p);
    const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await tp('touchStart', tb[0], tb[1]); for (let k = 1; k <= 8; k++) await tp('touchMove', tb[0], tb[1] + (tb[2] - 90 - tb[1]) * k / 8);
    await p.waitForTimeout(120); var tip = await p.textContent('#scrubTip'); await tp('touchEnd'); // moves are coalesced to the next frame
  } else {
    await p.mouse.move(tb[0], tb[1]); await p.mouse.down(); await p.mouse.move(tb[0], tb[2] - 60, { steps: 8 });
    await p.waitForTimeout(120); var tip = await p.textContent('#scrubTip'); await p.mouse.up();
  }
  await p.waitForTimeout(400);
  const end = await p.evaluate(() => { const sc = window.__pdfstudio.V.scroller; return [sc.scrollTop / (sc.scrollHeight - sc.clientHeight), window.__pdfstudio.V.current]; });
  ok(on && end[0] > 0.95 && /Page (29|30) \/ 30/.test(tip), `${tag} long document: the page handle shows while scrolling and drags to the end (“${tip}”, ${(end[0] * 100).toFixed(0)} %)`);
  await open(`${OUT}/short.pdf`, 2);
  await p.evaluate(() => { window.__pdfstudio.V.scroller.scrollTop = 100; }); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector('#scrub').hidden), `${tag} short document: no page handle`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nless: ${results.filter(Boolean).length}/${results.length} passed`);
