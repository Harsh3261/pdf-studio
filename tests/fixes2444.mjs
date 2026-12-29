// 2.44.4 fixes. node tests/fixes2444.mjs [base]
// 1) a form with a ruled table is read in the engine's page-layout mode: its labels come out right (the one-block mode
//    garbled tables); 2) dragging a colour in the colour chooser on text: one undo step for the whole drag (an undo
//    snapshot for every colour filled an iPhone's memory and closed the page), the chooser stays, the text follows;
// 3) the look presets keep whole names on a phone (no cut-off, wrapped words).
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2444'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const here = (f) => new URL(f, import.meta.url).pathname;
let r = spawnSync('python3', [here('./fixes2444-fixture.py'), `${OUT}/form.png`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
r = spawnSync('python3', [here('./flow-fixture.py'), `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const truth = fs.readFileSync(`${OUT}/form.png.txt`, 'utf8').split('\n');
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];

// 1) the form read
{ const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')).catch(() => { });
  await p.setInputFiles('#fileImages', `${OUT}/form.png`); await p.waitForSelector('#sheet[data-kind="photos"]');
  await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext'));
  await p.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr?.words?.length > 10, null, { timeout: 180000 }); await p.waitForTimeout(1500);
  const got = new Set((await p.evaluate(() => window.__pdfstudio.S.pages[0].ocr.words.map(w => w.t))).flatMap(t => t.split(/[^A-Za-z]+/)));
  const hit = truth.filter(w => got.has(w)).length;
  ok(hit / truth.length > 0.9, `a ruled form: ${hit} of ${truth.length} label words read right`);
  await p.close(); }

// 2) colour drag on text
{ const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(500);
  const open = async (re) => { const pt = await p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); if (!L) return null; const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re);
    if (!pt) return false; await p.mouse.click(...pt); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); };
  const drag = (range) => p.evaluate(async (range) => {
    const ta = document.querySelector('textarea'); if (range) { ta.focus(); ta.setSelectionRange(0, 5); ta.dispatchEvent(new Event('select', { bubbles: true })); document.dispatchEvent(new Event('selectionchange')); await new Promise(r => setTimeout(r, 120)); }
    const ci = document.querySelector('#propbar input[type=color]'); if (!ci) return { none: true };
    const d0 = window.__pdfstudio.state.undoDepth();
    ci.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); ci.focus(); ci.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    let gone = 0, last = '';
    for (let i = 0; i < 90; i++) { ci.value = '#' + ((0x203040 + i * 0x020a13) & 0xffffff).toString(16).padStart(6, '0'); last = ci.value; ci.dispatchEvent(new Event('input', { bubbles: true })); if (!ci.isConnected) gone++; await new Promise(r => setTimeout(r, 8)); }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const during = window.__pdfstudio.state.undoDepth() - d0;
    ci.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 200));
    const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit');
    return { gone, during, after: window.__pdfstudio.state.undoDepth() - d0, last, color: o?.color, spanC: o?.spans?.map(s => s.c).filter(Boolean) };
  }, range);
  ok(await open('^Clean the gauge'), 'a line opens');
  const a = await drag(false);
  ok(a && !a.none && a.gone === 0, `whole line: the colour chooser stays in place through 90 colours (${JSON.stringify(a)})`);
  ok(a && a.after <= 2 && a.color === a.last, `…one undo step for the drag, not 90 (${a?.after}); the text takes the last colour (${a?.color})`);
  const c = await drag(true);
  ok(c && !c.none && c.gone === 0 && c.after <= 2, `words chosen: one undo step for the drag (${c?.after}), the chooser stays`);
  ok(c && c.spanC?.includes(c.last), `…the chosen words take the last colour (${JSON.stringify(c?.spanC)})`);
  await p.close(); }

// 3) presets on a phone
{ spawnSync('python3', ['-c', `from PIL import Image, ImageDraw\nim=Image.new('RGB',(1500,2000),(90,85,80)); d=ImageDraw.Draw(im); d.rectangle((200,200,1300,1800),fill=(235,232,225))\nfor i in range(20): d.rectangle((300,300+i*70,1100,320+i*70),fill=(30,30,30))\nim.save('${OUT}/pg.jpg')`]);
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileScan', `${OUT}/pg.jpg`); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(400);
  await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]'); await p.click('#sheet [data-act="scan-add"]');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
  await p.evaluate(() => window.__pdfstudio.Panels.action('lookpage')); await p.waitForSelector('#sheet .look-modes');
  const chips = await p.evaluate(() => [...document.querySelectorAll('#sheet .look-modes button, #sheet .look-tools button')].map(b => ({ t: b.textContent, cut: b.scrollWidth > b.clientWidth + 1 || (b.querySelector('span') || b).getBoundingClientRect().height > 48 || !!b.querySelector('span') && b.querySelector('span').scrollWidth > b.clientWidth + 1 })));
  ok(chips.length >= 8 && chips.every(x => !x.cut), `phone: every preset and tool keeps its whole name on one line (${chips.filter(x => x.cut).map(x => x.t).join(', ') || 'none cut'})`);
  const first = await p.evaluate(() => { const r = document.querySelector('#sheet .look-modes').getBoundingClientRect(), f = document.querySelector('#sheet .look-modes button').getBoundingClientRect(); return f.left >= r.left - 1; });
  ok(first, 'the first preset is not cut off at the left');
  await p.close(); }
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2444: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
