// 2.42.0: table editing as a grid. A cell wraps within its column; when it grows, its row grows: every row below moves
// down in every column, a ruled table's lines stretch (the column lines and side borders grow, the borders below move),
// and what is under the table moves too. Same on screen and in the saved file. Tab / Shift+Tab move between cells.
// node tests/tablegrid.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/tablegrid'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./tablegrid-fixture.py', import.meta.url).pathname, `${OUT}/t.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const inspect = (f) => JSON.parse(spawnSync('python3', ['-c', `import pdfplumber,json
pg=pdfplumber.open('${f}').pages[0]; H=pg.height
ws=[[w['text'],round(w['x0'],1),round(H-w['bottom'],1)] for w in pg.extract_words()]
rs=[[round(r['x0'],1),round(r['y0'],1),round(r['x1'],1),round(r['y1'],1)] for r in pg.rects]
print(json.dumps({'w':ws,'r':rs}))`], { encoding: 'utf8' }).stdout || '{}');
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(1200);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(800);
  const tap = async (y, x) => { const pt = await p.evaluate(([y, x]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y + 3); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [y, x]); const go = () => mobile ? p.touchscreen.tap(...pt) : p.mouse.click(...pt); await go(); if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true; await go(); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); };
  const typeEnd = async (t) => { await p.evaluate(() => { const a = document.querySelector('textarea'); a.focus(); a.setSelectionRange(a.value.length, a.value.length); }); await p.keyboard.type(t); };
  const done = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(400); };
  const state = () => p.evaluate(async () => { const { S, Flow } = window.__pdfstudio; const e = S.pages[0]; const ctx = await Flow.pageCtx(e); const P = Flow.layout(ctx, e.objs); const dy = (t) => { const L = ctx.lines.find(l => l.str.trim() === t); return L ? +(P.lineDy.get(L.id) || 0).toFixed(1) : null; };
    const o = e.objs.filter(x => x.type === 'textedit' && !x.moved).at(-1);
    return { cell: !!o?.cell, wrapW: o?.wrapW, dy: Object.fromEntries(['Length', '120.00', 'OK', 'Thread', 'M12x1.5', 'Text under the ruled table.', 'Nominal', 'Bore', 'Lymphocytes', '2.2', '1.0 - 3.5', 'Monocytes', 'Text under the free table.', 'Neutrophils'].map(t => [t, dy(t)])), stretch: (P.stretch || []).filter(w => w.by != null).map(w => [Math.round(w.by), +w.dy.toFixed(1)]), dx: Object.fromEntries(['Nominal', 'Result', '120.00', 'OK', 'Char.', 'Text under the ruled table.'].map(t => { const L = ctx.lines.find(l => l.str.trim() === t); return [t, L ? +(P.lineDx.get(L.id) || 0).toFixed(1) : null]; })), widen: (e.widen || []).map(w => [Math.round(w.bx), w.dx]), band: (e.flowBlocks || []).some(b => b.piece) && (e.flowBlocks || []).some(b => b.paper), over: P.overLines.size + P.overBlocks.size, clash: e.clashes || 0 }; });
  // 1) a ruled table's cell grows to two lines
  ok(await tap(626, 190), `${tag} a ruled table's cell opens`);
  await typeEnd(' mm, retested after recalibration'); await done();
  let s = await state();
  const d1 = s.dy['120.00'];
  ok(s.cell && s.wrapW > 110 && s.wrapW < 130, `${tag} …as a cell, wrapping within its column (${s.wrapW} pt)`);
  ok(d1 < -8 && ['Length', 'OK', 'Thread', 'M12x1.5'].every(t => s.dy[t] === d1 || t === 'OK') && s.dy['Text under the ruled table.'] === d1, `${tag} its row grows: the rows below move down in every column, and the text under the table (${JSON.stringify(s.dy)})`);
  ok(s.dy['Nominal'] === 0 && s.dy['Bore'] === 0, `${tag} …the header row and the cell's own row stay`);
  ok(s.stretch.length === 1 && s.stretch[0][0] === 620 && s.band, `${tag} the table's lines stretch from the row's line down (${JSON.stringify(s.stretch)}, band on screen ${s.band})`);
  ok(!s.over && !s.clash, `${tag} nothing marked red (it fits) (${s.over}, ${s.clash})`);
  // 2) Tab: the next cell; Shift+Tab: back
  ok(await tap(586 + d1, 78), `${tag} the “Thread” cell opens (where its row now is)`);
  await p.keyboard.press('Tab'); await p.waitForTimeout(700);
  let cur = await p.evaluate(() => document.querySelector('textarea')?.value);
  ok(cur === 'M12x1.5', `${tag} Tab: the next cell in the row opens (“${cur}”)`);
  await p.keyboard.press('Shift+Tab'); await p.waitForTimeout(700);
  cur = await p.evaluate(() => document.querySelector('textarea')?.value);
  ok(cur === 'Thread', `${tag} Shift+Tab: back to the cell before (“${cur}”)`);
  await done();
  // 3) a table with no lines: a cell grows
  ok(await tap(420 + d1, 254), `${tag} a cell of the table with no lines opens (moved down under the ruled table)`);
  await typeEnd(' retested after the gauge was recalibrated'); await done();
  s = await state(); const d2 = s.dy['Lymphocytes'], own = s.dy['Neutrophils']; // (the whole table already went down 12 pt under the ruled one)
  ok(d2 - own < -8 && ['2.2', '1.0 - 3.5', 'Monocytes'].every(t => s.dy[t] === d2) && s.dy['Text under the free table.'] === d2 && own === d1, `${tag} its row grows: the rows below move a further ${(d2 - own).toFixed(0)} pt in every column, the text under it too, its own row stays (${JSON.stringify(s.dy)})`);
  // 4) a column made wider: the cells right of it move right, the table's lines stretch; the cell re-fits
  ok(await tap(626 , 78), `${tag} the “Bore” cell opens`);
  const press = async (sel) => { const e2 = p.locator(sel).first(); if (mobile) await e2.tap(); else await e2.click(); await p.waitForTimeout(350); };
  await p.evaluate(() => document.querySelector('.pb-more[aria-expanded="false"]')?.click()); await press('#propbar [data-act="col-wider"]'); await press('#propbar [data-act="col-wider"]');
  await done(); s = await state();
  ok(JSON.stringify(s.widen) === '[[172,12]]', `${tag} Wider twice: the first column 12 pt wider (${JSON.stringify(s.widen)})`);
  ok(s.dx['Nominal'] === 12 && s.dx['Result'] === 12 && s.dx['120.00'] === 12 && s.dx['Char.'] === 0 && s.dx['Text under the ruled table.'] === 0, `${tag} …the cells right of it move right 12 pt, the first column's own and what is under the table stay (${JSON.stringify(s.dx)})`);
  const wrapNom = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => /^25\.004/.test(o.text || ''))?.wrapW);
  ok(Math.abs(wrapNom - 124) < 0.5, `${tag} …a cell in another column keeps its own width (${wrapNom})`);
  const moved25 = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => /^25\.004/.test(o.text || '')); return [o.rect[0], o.cover[0]]; });
  ok(moved25[0] > 186 && Math.abs(moved25[0] - moved25[1]) < 4, `${tag} …an edited cell right of it moves right with it, text and cover (${moved25.map(v => v.toFixed(0))})`);
  ok(!(await p.evaluate(() => window.__pdfstudio.S.pages[0].clashes || 0)), `${tag} …and is not taken as running over the next column (it moved too)`);
  // 5) the saved file
  const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
  const f = `${OUT}/out-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f);
  const A = inspect(`${OUT}/t.pdf`), B = inspect(f);
  const y = (X, t) => (X.w.find(w => w[0] === t) || [])[2];
  ok(Math.abs((y(B, '120.00') - y(A, '120.00')) - d1) < 1 && Math.abs((y(B, 'M12x1.5') - y(A, 'M12x1.5')) - d1) < 1 && Math.abs((y(B, 'Text') - y(A, 'Text')) - d1) < 1, `${tag} saved: the rows below and the text under the table moved by the same amount (${(y(B, '120.00') - y(A, '120.00')).toFixed(1)})`);
  const rowB = B.r.filter(r => r[3] === 640 && r[1] < 620), rowA = A.r.filter(r => r[3] === 640 && r[1] === 620);
  ok(rowA.length === 3 && rowB.length === 3 && rowB.every(r => Math.abs((620 - r[1]) + d1) < 1), `${tag} saved: the grown row's three cell boxes are taller by the same amount, their tops where they were (${JSON.stringify(rowB)})`);
  const lowB = B.r.filter(r => r[1] < 580 + d1 + 1 && r[1] > 580 + d1 - 1);
  ok(lowB.length === 3, `${tag} saved: the bottom row's boxes moved down with it (${lowB.length})`);
  const cellW = B.w.filter(w => /recalibration|retested|mm,/.test(w[0]) && w[1] > 170 && w[1] < 300);
  ok(cellW.length >= 3 && cellW.every(w => w[1] < 300), `${tag} saved: the grown cell's text stays inside its column (${JSON.stringify(cellW.map(w => w[1]))})`);
  ok(Math.abs((y(B, 'Lymphocytes') - y(A, 'Lymphocytes')) - d2) < 1 && Math.abs((y(B, '2.2') - y(A, '2.2')) - d2) < 1, `${tag} saved: the table with no lines – the rows below moved in every column`);
  const x = (X, t) => (X.w.find(w => w[0] === t) || [])[1];
  ok(Math.abs(x(B, 'Nominal') - x(A, 'Nominal') - 12) < 0.6 && Math.abs(x(B, 'Result') - x(A, 'Result') - 12) < 0.6 && Math.abs(x(B, 'Char.') - x(A, 'Char.')) < 0.6, `${tag} saved: the widened column – the cells right of it 12 pt to the right, the first column's text where it was (${(x(B, 'Nominal') - x(A, 'Nominal')).toFixed(1)})`);
  const head = B.r.filter(r => r[3] === 660).sort((a, b) => a[0] - b[0]);
  ok(head.length === 3 && Math.abs(head[0][2] - 184) < 0.6 && Math.abs(head[1][0] - 184) < 0.6 && Math.abs(head[2][2] - 434) < 0.6, `${tag} saved: the header row's boxes – the first 12 pt wider, the others moved right (${JSON.stringify(head)})`);
  // Undo takes a widened column back
  await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(300);
  for (let k = 0; k < 4; k++) { const w = await p.evaluate(() => (window.__pdfstudio.S.pages[0].widen || []).length); if (!w) break; await p.evaluate(() => document.querySelector('#btnUndo').click()); await p.waitForTimeout(500); }
  await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(300); s = await state();
  ok(!s.widen.length && s.dx['Nominal'] === 0, `${tag} Undo: the column back to its own width, the cells back in place (${JSON.stringify(s.dx)})`);
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await b.close();
}
const f = results.filter(r => !r).length; console.log(`tablegrid: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
