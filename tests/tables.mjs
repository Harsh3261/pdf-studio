// 2.41.1: tables with no rules between rows are not paragraphs. Rows written as one run with column-wide gaps are split
// into cells; aligned columns a little over a word space apart are recognised too; running text still is a paragraph.
// Editing a cell (cells in one TJ with large kerns) changes only that cell in the saved file; a paragraph that grows above a footer band does not flag it.
// Edit by: Line opens only the line tapped (kept on the device); Paragraph opens the paragraph whole.
// node tests/tables.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/tables'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./tables-fixture.py', import.meta.url).pathname, `${OUT}/t.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const cells = (f) => spawnSync('python3', ['-c', `import pdfplumber,json;print(json.dumps([(round(w['x0']),round(w['top']),w['text']) for w in pdfplumber.open('${f}').pages[0].extract_words()]))`], { encoding: 'utf8' }).stdout;
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(900);
  const info = await p.evaluate(async () => { const { S, state, Flow } = window.__pdfstudio; const ls = await state.textLines(S.pages[0]); const c = await Flow.pageCtx(S.pages[0]);
    const at = (y) => ls.filter(l => Math.abs(l.y - y) < 1).sort((a, b) => a.x - b.x);
    return { rowA: at(700).filter(l => l.x < 300).map(l => l.str.trim()), rowC: at(700).filter(l => l.x > 320).map(l => [l.str.trim(), l.x]), paraC: ls.filter(l => l.y > 620 && l.y < 705 && l.x > 320).some(L => Flow.paragraphOf(ls, L, c.rules)), paraA: ls.filter(l => l.y > 620 && l.y < 705).some(L => Flow.paragraphOf(ls, L, c.rules)), paraB: ls.filter(l => l.y > 520 && l.y < 600).some(L => Flow.paragraphOf(ls, L, c.rules)), para: Flow.paragraphOf(ls, at(472)[0], c.rules)?.lines.length || 0 }; });
  ok(info.rowA.length === 4 && info.rowA[1] === '5.8', `${tag} a row written as one run: four cells (${JSON.stringify(info.rowA)})`);
  ok(!info.paraA, `${tag} …its rows are not taken as a paragraph`);
  ok(info.rowC.length === 4 && info.rowC[1][0] === '5.8', `${tag} a row written as one TJ with large kerns: four cells (${JSON.stringify(info.rowC.map(r => r[0]))})`);
  ok(!info.paraC, `${tag} …not a paragraph`);
  ok(!info.paraB, `${tag} aligned columns a little over a word space apart: not a paragraph`);
  ok(info.para === 3, `${tag} running text below: still a 3-line paragraph (${info.para})`);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(800);
  const tap = async (y, x) => { const pt = await p.evaluate(([y, x]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y + 3); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [y, x]); if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); };
  const esc = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(300); };
  // Edit by: Line (the way before 2.40) opens only the line tapped; the choice is kept; Paragraph again opens it whole
  await p.click('#propbar [data-editby="line"]'); await p.waitForTimeout(200);
  ok(await tap(472, 100), `${tag} Edit by Line: a line of the paragraph opens`);
  let lo = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.at(-1); return { para: !!o.para, n: o.text.length }; });
  const kept = await p.evaluate(() => localStorage.getItem('pdfstudio.editBy'));
  ok(!lo.para && lo.n > 80 && lo.n < 110 && kept === 'line', `${tag} …just that line, not the paragraph (${JSON.stringify(lo)}), the choice kept (${kept})`);
  await esc(); await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].objs = S.pages[0].objs.filter(o => o.type !== 'textedit'); state.emit('objs', S.pages[0].key); }); await p.waitForTimeout(300);
  await p.click('#propbar [data-editby="para"]'); await p.waitForTimeout(200);
  ok(await tap(472, 100), `${tag} Edit by Paragraph again`);
  lo = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.at(-1); return { para: o.para?.n || 0 }; });
  ok(lo.para === 3, `${tag} …the whole paragraph opens (${lo.para} lines)`);
  await esc(); await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].objs = S.pages[0].objs.filter(o => o.type !== 'textedit'); state.emit('objs', S.pages[0].key); }); await p.waitForTimeout(300);
  ok(await tap(700, info.rowC[1][1] + 3), `${tag} a cell opens for editing`);
  const o = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.at(-1); return { t: o.text, para: !!o.para }; });
  ok(o.t === '5.8' && !o.para, `${tag} …just that cell (${JSON.stringify(o)})`);
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.select(); }); await p.keyboard.type('6.1'); await esc();
  ok(await tap(472, 100), `${tag} the paragraph opens`);
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(' A further sentence makes it run onto one more line here.'); await esc();
  const over = await p.evaluate(async () => { const { S, Flow } = window.__pdfstudio; const e = S.pages[0]; const P = Flow.layout(await Flow.pageCtx(e), e.objs); return P.overLines.size + P.overBlocks.size; });
  ok(over === 0, `${tag} the footer band reaching above the bottom margin stays and is not flagged (${over})`);
  const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
  const f = `${OUT}/out-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f);
  const A = JSON.parse(cells(`${OUT}/t.pdf`)), B = JSON.parse(cells(f));
  const tab = (W) => W.filter(w => w[1] > 70 && w[1] < 290 && w[0] > 320).map(w => w.join('|'));
  const gone = tab(A).filter(w => !tab(B).includes(w)), added = tab(B).filter(w => !tab(A).includes(w));
  ok(gone.length === 1 && /\|5\.8$/.test(gone[0]) && added.length === 1 && /\|6\.1$/.test(added[0]), `${tag} saved: only the edited cell changed in the table (its old letters taken out) (gone ${gone}, added ${added})`);
  ok(B.some(w => w[2] === 'Footer') && B.filter(w => /further/.test(w[2])).length === 1, `${tag} saved: the added sentence is in, the footer where it was`);
  // 2.42.0: widen a column of a table whose rows are one TJ each (cells apart by large kerns): the cells right of the
  // column move right inside the row's own TJ, the first column stays
  await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(300);
  ok(await tap(700, 333), `${tag} the first cell of a TJ row opens`);
  for (let k = 0; k < 2; k++) { await p.evaluate(() => document.querySelector('.pb-more[aria-expanded="false"]')?.click()); const e2 = p.locator('#propbar [data-act="col-wider"]'); /* (the bar is drawn anew now and then) */ if (mobile) await e2.tap(); else await e2.click(); await p.waitForTimeout(350); }
  await p.keyboard.press('Escape'); await p.waitForTimeout(700); await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(300);
  const dl3 = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
  const f3 = `${OUT}/wide-${mobile ? 't' : 'd'}.pdf`; await (await dl3).saveAs(f3); await p.click('#sheetClose').catch(() => { });
  const W3 = JSON.parse(cells(f3)), A3 = JSON.parse(cells(`${OUT}/t.pdf`));
  const at3 = (W, t, top) => W.filter(w => w[2] === t && w[0] > 320 && Math.abs(w[1] - top) < 2).map(w => w[0]);
  const tops = A3.filter(w => w[2] === 'Bravo' && w[0] > 320).map(w => w[1]);
  const shiftB = (at3(W3, '4.92', tops[0])[0] ?? 0) - (at3(A3, '4.92', tops[0])[0] ?? 0), keepB = (at3(W3, 'Bravo', tops[0])[0] ?? -99) - (at3(A3, 'Bravo', tops[0])[0] ?? 0);
  ok(Math.abs(shiftB - 12) < 1 && Math.abs(keepB) < 0.6 && at3(W3, 'x', tops[0]).length === 1, `${tag} saved: in a TJ row the cells right of the widened column moved 12 pt inside the row, its first cell stayed, nothing doubled (${shiftB.toFixed(1)}, ${keepB.toFixed(1)})`);
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await b.close();
}
const f = results.filter(r => !r).length; console.log(`tables: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
