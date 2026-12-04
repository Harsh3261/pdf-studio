// 2.43.0: text flows on to the next page. Lines pushed past the footer zone continue at the top of the next page, under
// its header, in order and in the PDF's font; the next page's own text moves down to make room. A paragraph that grows
// past the footer zone keeps the lines that fit and continues on the next page. In the saved file the carried lines
// are taken out of the first page and written on the second. Carried text is edited where it comes from.
// node tests/nextpage.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/nextpage'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./nextpage-fixture.py', import.meta.url).pathname, `${OUT}/n.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const words = (f) => JSON.parse(spawnSync('python3', ['-c', `import pdfplumber,json
pdf=pdfplumber.open('${f}'); print(json.dumps([[ [l['text'], round(pg.height-l['bottom'],1)] for l in pg.extract_text_lines()] for pg in pdf.pages]))`], { encoding: 'utf8' }).stdout || '[]');
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/n.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(1200);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(800);
  const tap = async (y, x) => { const pt = await p.evaluate(([y, x]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y + 3); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [y, x]); const go = () => mobile ? p.touchscreen.tap(...pt) : p.mouse.click(...pt); await go(); if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true; await go(); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); };
  const typeEnd = async (t) => { await p.evaluate(() => { const a = document.querySelector('textarea'); a.focus(); a.setSelectionRange(a.value.length, a.value.length); }); await p.keyboard.type(t); };
  const done = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(700); for (let k = 0; k < 3; k++) { await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(300); } };
  const st = () => p.evaluate(async () => { const { S, Flow } = window.__pdfstudio; const [a, b2] = S.pages; const c2 = await Flow.pageCtx(b2); const P2 = Flow.layout(c2, b2.objs); const dy = (t) => { const L = c2.lines.find(l => l.str.trim() === t); return L ? +(P2.lineDy.get(L.id) || 0).toFixed(1) : null; };
    const para = a.objs.find(o => o.type === 'textedit' && o.para);
    return { carried: b2.objs.filter(o => o.carried).map(o => [o.text.slice(0, 30), +o.rect[3].toFixed(1)]), gone: a.objs.filter(o => o.gone).map(o => o.text), fit: para?.fit ?? null, bodyA: dy('Second page body line A'), head: dy('QP-7.5 Work instruction'), over: a.flowOver || 0 }; });
  // 1) the paragraph grows by three lines: the last line under it is pushed off page 1
  ok(await tap(150, 100), `${tag} the paragraph opens`);
  await typeEnd(' Any reading outside the limits stops the tube, and the honing machine is checked before the next tube is cut.'); await done();
  let s = await st();
  ok(s.gone.includes('After line two') && !s.gone.includes('After line one'), `${tag} the line pushed past the footer zone leaves page 1 (${JSON.stringify(s.gone)})`);
  ok(s.carried.length === 1 && s.carried[0][0] === 'After line two' && s.carried[0][1] < 725 && s.carried[0][1] > 690, `${tag} …and continues at the top of page 2, under its header (${JSON.stringify(s.carried)})`);
  ok(s.bodyA < -8 && s.head === 0, `${tag} page 2's body moves down to make room, its header stays (${s.bodyA}, ${s.head})`);
  ok(!s.over, `${tag} nothing marked red`);
  // 2) more: the paragraph itself runs past the footer zone – its tail continues on page 2, before the lines under it
  ok(await tap(150, 100), `${tag} the paragraph opens again`);
  await typeEnd(' The traveller goes with the tube to final inspection, where the readings are checked against the drawing and the tube is released or held for review by quality. A held tube is tagged, kept apart from good stock, and written up so the cause is found before more tubes are made. The review decides whether the tube is reworked, used as it is under a deviation, or scrapped, and the decision is kept with the lot.'); await done();
  s = await st();
  ok(s.fit != null && s.fit >= 3, `${tag} the paragraph keeps the lines that fit on page 1 (${s.fit})`);
  ok(s.carried.length === 3 && !/^After/.test(s.carried[0][0]) && s.carried[1][0] === 'After line one' && s.carried[2][0] === 'After line two' && s.carried[0][1] > s.carried[1][1], `${tag} page 2 starts with the paragraph's continuation, then the two lines, in order (${JSON.stringify(s.carried)})`);
  // carried text: a tap says where it is edited
  const pt2 = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const o = S.pages[1].objs.find(o => o.carried); const pv = V.views.get(S.pages[1].key); const [vx, vy] = pv.vp.convertToViewportPoint(o.rect[0] + 10, (o.rect[1] + o.rect[3]) / 2); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; });
  await p.evaluate(() => window.__pdfstudio.setTool('select')); await p.waitForTimeout(300);
  if (mobile) await p.touchscreen.tap(...pt2); else await p.mouse.click(...pt2); await p.waitForTimeout(500);
  const tt = await p.textContent('#toast');
  ok(/continues from page 1/.test(tt) && !(await p.$('textarea')), `${tag} a tap on carried text says where it is edited (“${tt.trim().slice(0, 60)}”)`);
  // 3) the saved file
  const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
  const f = `${OUT}/out-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f);
  const W = words(f), p1 = W[0].map(x => x[0]).join(' | '), p2 = W[1].map(x => x[0]);
  ok(!/After line/.test(p1) && !/kept with the lot/.test(p1) && /The bore is honed/.test(p1), `saved ${tag}: page 1 keeps the paragraph's start, no longer has the carried lines (${p1.slice(-160)})`);
  const iA = p2.findIndex(t => /After line one/.test(t)), iB = p2.findIndex(t => /After line two/.test(t)), iBody = p2.findIndex(t => /Second page body line A/.test(t)), iT = p2.findIndex(t => /kept with the lot/.test(t));
  ok(p2[0].startsWith('QP-7.5') && iT > 0 && iT < iA && iA < iB && iB < iBody, `saved ${tag}: page 2 – header, the paragraph's continuation, the two lines, then its own body (${JSON.stringify(p2.slice(0, 6))})`);
  ok(/Page 2 of 2/.test(W[1].map(x => x[0]).join(' ')) && /Page 1 of 2/.test(p1), `saved ${tag}: the footers where they were`);
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await b.close();
}
// 2.43.1: a tall header repeated on both pages (a report's patient block, its table's title bar): carried text goes
// under all of it, not into it; the header does not move
{
  spawnSync('python3', [new URL('./nextpage-fixture.py', import.meta.url).pathname, `${OUT}/tall.pdf`, 'tall']);
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/tall.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(1200);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(800);
  const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(100, 153); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; });
  await p.mouse.click(...pt); await p.waitForSelector('textarea');
  await p.evaluate(() => { const a = document.querySelector('textarea'); a.focus(); a.setSelectionRange(a.value.length, a.value.length); }); await p.keyboard.type(' Any reading outside the limits stops the tube, and the honing machine is checked before the next tube is cut.');
  await p.keyboard.press('Escape'); await p.waitForTimeout(700); for (let k = 0; k < 3; k++) { await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(300); }
  const s = await p.evaluate(async () => { const { S, Flow } = window.__pdfstudio; const b2 = S.pages[1]; const c2 = await Flow.pageCtx(b2); const P2 = Flow.layout(c2, b2.objs); const dy = (t) => { const L = c2.lines.find(l => l.str.trim().startsWith(t)); return L ? +(P2.lineDy.get(L.id) || 0).toFixed(1) : null; };
    return { carried: b2.objs.filter(o => o.carried).map(o => [o.text, +o.rect[3].toFixed(1), +o.rect[1].toFixed(1)]), head: ['Part: HX-100 Cylinder', 'Date: Dec 01 2026', 'Test'].map(dy), body: dy('Second page body line A'), blocks: P2.blockDy.filter(Boolean).length }; });
  ok(s.carried.length === 1 && s.carried[0][1] < 660 && s.carried[0][1] > 640, `[tall header] the carried line goes under the repeated header and its title bar, not into it (${JSON.stringify(s.carried)})`);
  ok(s.head.every(d => d === 0) && !s.blocks && s.body < -8, `[tall header] the header lines and the bar stay; the body moves down (${JSON.stringify(s.head)}, body ${s.body})`);
  ok(!errs.length, `[tall header] no page errors ${errs.join('; ')}`);
  await b.close();
}
const f = results.filter(r => !r).length; console.log(`nextpage: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
