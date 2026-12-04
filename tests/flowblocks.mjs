// Drawings move with the text (2.41). node tests/flowblocks.mjs [base]
// A page with a frame, a two-line paragraph, a picture with its caption, a rule, a table and a footer. A sentence
// added to the paragraph (one more line): the picture, its caption, the rule and the table move down by exactly one
// line spacing, the frame and the footer stay; a cell of the moved table is edited where it now is. Saved (read with
// pdfplumber): a table row is never taken for a paragraph (a rule lies between its rows); every one of them exactly one line lower, the frame and footer where they were, the cell's new text
// once, nothing redrawn (the picture is the same picture, the table the same drawing).
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/flowblocks'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
let r = sh('python3', [new URL('./flowblocks-fixture.py', import.meta.url).pathname, `${OUT}/p.pdf`]); if (r.status) { console.log(r.stderr); process.exit(1); }
const READ = `
import sys, json, pdfplumber
pg = pdfplumber.open(sys.argv[1]).pages[0]; H = float(pg.height)
w = {x['text']: round(H - x['bottom'], 2) for x in pg.extract_words()}
print(json.dumps({'words': w, 'img': [round(H - i['bottom'], 2) for i in pg.images], 'lines': sorted(round(H - l['top'], 2) for l in pg.lines), 'rects': sorted([round(H - x['bottom'], 2), round(x['height'], 1)] for x in pg.rects)}))`;
fs.writeFileSync(`${OUT}/read.py`, READ);
const read = (f) => JSON.parse(sh('python3', [`${OUT}/read.py`, f]).stdout);
const A = read(`${OUT}/p.pdf`);

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/p.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
  const editMode = async () => { await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(700); };
  const tap = async (re) => {
    const pt = await p.evaluate((src) => { const re = new RegExp(src); const { S, V } = window.__pdfstudio; const e = S.pages[0], pv = V.views.get(e.key); const L = pv.lines.find(l => re.test(l.str)); if (!L) return null;
      const o = e.objs.find(o => o.type === 'textedit' && (o.lineIds || [o.lineId]).includes(L.id) && o.flowDy); const d = o ? o.flowDy : (e.flowLineDy?.get(L.id) || 0);
      const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 6, L.y + d + 3); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re.source);
    if (!pt) return false;
    for (let k = 0; k < 2; k++) { if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt); if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true; await p.waitForTimeout(300); }
    return false;
  };
  const settle = async () => { await p.waitForTimeout(400); await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(300); };
  await editMode();
  ok(await tap(/^Receiving inspection/), `${tag} the paragraph opens`);
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
  await p.keyboard.type(' Lots that fail are held and reported to the supplier the same day.'); await p.keyboard.press('Escape'); await settle();
  const fb = await p.evaluate(() => (window.__pdfstudio.S.pages[0].flowBlocks || []).map(b => ({ dy: b.dy, h: Math.round(b.box[3] - b.box[1]), line: !!b.line })));
  const blocks = fb.filter(x => !x.line);
  ok(blocks.length === 3 && blocks.every(x => x.dy === -14), `${tag} the picture, the rule and the table move as blocks, 14 pt down (${JSON.stringify(blocks)})`);
  ok(fb.some(x => x.line && x.dy === -14) && !fb.some(x => x.h > 600), `${tag} the caption moves with them; the page frame stays`);
  ok(await p.evaluate(() => document.querySelectorAll('.flowshift image.flow-block').length) >= 4, `${tag} on screen they are the page's own pictures of them, moved`);
  // a cell of the moved table, edited where it now is
  await editMode(); ok(await tap(/^A2\b/), `${tag} a cell of the moved table opens where it now is`);
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.value = t.value.replace('A2', 'A3'); t.dispatchEvent(new Event('input', { bubbles: true })); }); await p.keyboard.press('Escape'); await settle();
  const cell = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => /^A3/.test(o.text || '')); return o && { dy: o.flowDy, c0: !!o.cover0, para: !!o.para }; });
  ok(cell && cell.dy === -14 && cell.c0 && !cell.para, `${tag} …it goes with the table (${JSON.stringify(cell)})`);
  // saved
  const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status.ok', { timeout: 30000 }); await p.click('#sheet [data-act="save-download"]');
  const f = `${OUT}/saved-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f); await p.click('#sheetClose');
  const B = read(f), dW = (w) => +(B.words[w] - A.words[w]).toFixed(2);
  if (process.env.DBG) console.log(JSON.stringify(A.words), JSON.stringify(B.words), JSON.stringify(await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.map(o => [o.text?.slice(0, 20), o.moved, o.flowDy, !!o.cover0]))));
  ok(dW('Lot') === -14 && dW('Result') === -14 && dW('Figure') === -14 && dW('OK') === -14, `${tag} saved: the table's text and the caption exactly 14 pt lower (Lot ${dW('Lot')}, Figure ${dW('Figure')})`);
  ok(B.img.length === 1 && +(B.img[0] - A.img[0]).toFixed(2) === -14, `${tag} saved: the picture 14 pt lower (${A.img[0]} → ${B.img[0]})`);
  const ruleA = A.lines.find(y => Math.abs(y - 540) < 1), ruleB = B.lines.find(y => Math.abs(y - 526) < 1);
  ok(ruleA != null && ruleB != null && !B.lines.some(y => Math.abs(y - 540) < 0.5), `${tag} saved: the rule 14 pt lower (${ruleA} → ${ruleB})`);
  const frameA = A.rects.find(r => r[1] > 700), frameB = B.rects.find(r => r[1] > 700);
  ok(frameA && frameB && frameA[0] === frameB[0] && dW('QP-7.1') === 0, `${tag} saved: the page frame and the footer where they were`);
  ok(B.words['A3'] != null && B.words['A2'] == null && +(B.words['A3'] - A.words['A2']).toFixed(1) === -14, `${tag} saved: the cell's new text once, in the moved table (${B.words['A3']})`);
  ok(/No syntax or stream encoding errors/.test(sh('qpdf', ['--check', f]).stdout), `${tag} qpdf --check passes`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nflowblocks: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
