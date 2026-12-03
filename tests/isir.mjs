// Balloon / ISIR (2.23). node tests/isir.mjs [base]   Desktop + phone touch.
// From the home tile: balloons tapped on a 2-page drawing are numbered 1, 2, 3 across pages; each opens its spec sheet;
// nominal ± tolerance, min / max and pass / fail kinds judge typed values live (PASS / FAIL per sample and overall);
// the ISIR table lists every balloon with its result and summary; deleting balloon 2 renumbers 3 → 2, Undo brings it
// back as 2 and the old 2 → 3; the export is one PDF: the drawing pages with balloons + a landscape table page
// whose text carries the header, rows, limits and results.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/isir'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
{
  const doc = await PL.PDFDocument.create(), F = await doc.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 0; i < 2; i++) {
    const p = doc.addPage([792, 612]);
    p.drawRectangle({ x: 150, y: 200, width: 400, height: 200, borderColor: PL.rgb(0, 0, 0), borderWidth: 1.5 });
    p.drawText(i ? 'SECTION A-A' : '25.00 +/-0.05', { x: 300, y: 420, size: 12, font: F });
  }
  fs.writeFileSync(`${OUT}/drawing.pdf`, await doc.save());
}
const text = (f, pg) => spawnSync('pdftotext', ['-layout', '-f', String(pg), '-l', String(pg), f, '-'], { encoding: 'utf8' }).stdout;

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const fill = async (sel, v) => { await p.fill(sel, String(v)); await p.dispatchEvent(sel, 'input'); };
  const at = (pi, x, y) => p.evaluate(([pi, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 90 || r0.top + vy > sr.bottom - 120) V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [pi, x, y]);
  const tapAt = async (pi, x, y) => { const [cx, cy] = await at(pi, x, y); await p.waitForTimeout(150); const [qx, qy] = await at(pi, x, y); if (mobile) await p.touchscreen.tap(qx, qy); else await p.mouse.click(qx, qy); await p.waitForTimeout(350); };
  const balloons = () => p.evaluate(() => window.__pdfstudio.S.pages.map((e, i) => e.objs.filter(o => o.balloon).map(o => ({ pi: i, n: o.n, desc: o.spec.desc }))).flat().sort((a, b) => a.n - b.n));
  const done = async () => { await tap('#sheet [data-act="balloon-done"]'); await p.waitForSelector('#sheet', { state: 'hidden' }); };

  await p.addInitScript(() => { delete window.showOpenFilePicker; window.showOpenFilePicker = undefined; });
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="isir"]');
  ok(await p.isVisible('.tile[data-tile="isir"]'), `${tag} home has a Balloon / ISIR tile`);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), tap('.tile[data-tile="isir"]')]);
  await fc.setFiles(`${OUT}/drawing.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(700);
  ok(await p.evaluate(() => window.__pdfstudio.V.tool) === 'balloon', `${tag} the tile opens the drawing with the Balloon tool on`);
  ok(/balloon it/i.test(await p.textContent('#banner')), `${tag} banner says what to do`);

  // balloon 1: nominal ± tol
  await tapAt(0, 340, 440);
  await p.waitForSelector('#sheet[data-kind="balloon"]'); ok((await p.textContent('#sheetTitle')).trim() === 'Balloon 1', `${tag} first tap → Balloon 1 sheet`);
  await fill('#sheet [data-spec="desc"]', 'Bore diameter'); await fill('#sheet [data-spec="nom"]:visible', '25.00'); await fill('#sheet [data-spec="plus"]:visible', '0.05');
  ok(/24\.95 to 25\.05/.test(await p.textContent('[data-isir="limits"]')), `${tag} limits shown 24.95 to 25.05 (− same as +)`);
  await fill('#sheet [data-sample="0"]', '25.01'); await fill('#sheet [data-sample="1"]', '24.97');
  ok(await p.textContent('[data-j="0"]') === 'PASS' && await p.textContent('[data-j="1"]') === 'PASS' && /PASS/.test(await p.textContent('[data-isir="verdict"]')), `${tag} in-tolerance values pass`);
  await fill('#sheet [data-sample="2"]', '25.06');
  ok(await p.textContent('[data-j="2"]') === 'FAIL' && /FAIL/.test(await p.textContent('[data-isir="verdict"]')), `${tag} 25.06 fails and the balloon fails`);
  await fill('#sheet [data-sample="2"]', '25.05');
  ok(await p.textContent('[data-j="2"]') === 'PASS', `${tag} the limit itself passes`);
  await done();

  // balloon 2: min / max, same page
  await tapAt(0, 500, 300); await p.waitForSelector('#sheet[data-kind="balloon"]');
  ok((await p.textContent('#sheetTitle')).trim() === 'Balloon 2', `${tag} second tap → Balloon 2`);
  await fill('#sheet [data-spec="desc"]', 'Overall length'); await tap('#sheet [data-kind="minmax"]');
  await fill('#sheet [data-spec="min"]:visible', '99.5'); await fill('#sheet [data-spec="max"]:visible', '100.5');
  await fill('#sheet [data-sample="0"]', '101');
  ok(/FAIL/.test(await p.textContent('[data-isir="verdict"]')), `${tag} min / max: 101 fails`);
  await done();

  // balloon 3: pass / fail check, page 2
  await tapAt(1, 340, 440); await p.waitForSelector('#sheet[data-kind="balloon"]');
  ok((await p.textContent('#sheetTitle')).trim() === 'Balloon 3', `${tag} a tap on page 2 continues the numbering → 3`);
  await fill('#sheet [data-spec="desc"]', 'Thread M12x1.5 go/no-go'); await tap('#sheet [data-kind="attr"]');
  await p.selectOption('#sheet [data-sample="0"]', 'OK');
  ok(/PASS/.test(await p.textContent('[data-isir="verdict"]')), `${tag} pass / fail check: OK passes`);
  // 2.25: the balloon's look – a see-through ring, colours; "Use for all"; the next balloon starts with it
  await p.evaluate(() => { document.querySelector('#sheet .isir-look').open = true; });
  await tap('#sheet [data-preset="Blue ring"]');
  const lk = await p.evaluate(() => window.__pdfstudio.S.pages.flatMap(e => e.objs).filter(o => o.balloon).map(o => [o.n, o.color, o.edge, o.ink]));
  ok(JSON.stringify(lk[2]) === JSON.stringify([3, null, '#1d4ed8', '#1d4ed8']) && lk[0][1] === '#d62828', `${tag} Blue ring: balloon 3 is a see-through blue ring; the others unchanged (${JSON.stringify(lk)})`);
  const ring = await p.evaluate(() => { const c = [...document.querySelectorAll('.page svg circle')].find(c => c.getAttribute('stroke') === '#1d4ed8'); return c && c.getAttribute('fill'); });
  ok(ring === 'none', `${tag} on the page it is drawn as a ring (fill ${ring})`);
  await tap('#sheet [data-look="all"]'); await p.waitForTimeout(150);
  const lk2 = await p.evaluate(() => window.__pdfstudio.S.pages.flatMap(e => e.objs).filter(o => o.balloon).map(o => o.edge));
  ok(lk2.every(c => c === '#1d4ed8'), `${tag} Use for all balloons → every balloon blue ring`);
  await tap('#sheet .isir-lrow:has-text("Fill") .sw[data-c="#f59e0b"]');
  const lk3 = await p.evaluate(() => window.__pdfstudio.S.pages.flatMap(e => e.objs).filter(o => o.balloon).map(o => o.color));
  ok(lk3.every(c => c === '#f59e0b'), `${tag} a fill colour picked with "all" on goes to every balloon`);
  await tap('#sheet .isir-lrow:has-text("Fill") .sw.none'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => localStorage.getItem('pdfstudio.balloonLook')) === JSON.stringify({ color: null, edge: '#1d4ed8', ink: '#1d4ed8' }), `${tag} the look is remembered for the next balloons`);
  await done();
  let bl = await balloons();
  ok(JSON.stringify(bl.map(x => [x.pi, x.n])) === '[[0,1],[0,2],[1,3]]', `${tag} balloons numbered 1, 2 on page 1 and 3 on page 2`);

  // the table
  const openTable = async () => { await p.evaluate(() => window.__pdfstudio.Panels?.action ? window.__pdfstudio.Panels.action('isir') : null); if (!(await p.isVisible('#sheet[data-kind="isir"]'))) { await p.click('.tab[data-tab="comment"]'); if (mobile) { if (await p.isHidden('#tray')) await p.click('.tab[data-tab="comment"]'); await p.click('#tray .tool[data-t="@isir"]'); } else await p.click('#toolstrip .tool[data-t="@isir"]'); } await p.waitForSelector('#sheet[data-kind="isir"]'); };
  await openTable();
  ok(/3 balloons · 2 pass · 1 fail · 0 not measured/.test(await p.textContent('[data-isir="summary"]')), `${tag} table summary: 3 balloons, 2 pass, 1 fail`);
  ok(await p.$$eval('.isir-row', r => r.map(x => x.className.split(' ')[1]).join()) === 'pass,fail,pass', `${tag} rows in order with their results`);
  await fill('#sheet [data-isir-h="part"]', 'AB-1234'); await fill('#sheet [data-isir-h="rev"]', 'C'); await fill('#sheet [data-isir-h="inspector"]', 'QA Tech');
  await tap('.isir-row[data-balloon="2"]'); await p.waitForSelector('#sheet[data-kind="balloon"]');
  ok((await p.textContent('#sheetTitle')).trim() === 'Balloon 2' && await p.inputValue('#sheet [data-sample="0"]') === '101', `${tag} a row opens that balloon with its values`);
  await done();

  // delete balloon 2 → renumber; undo → back
  await p.evaluate(() => { const { S } = window.__pdfstudio; window.__b2 = S.pages[0].objs.find(o => o.balloon && o.n === 2).id; });
  const sel = false;
  if (!sel) { // select it by tapping with the Select tool
    await p.click('.tab[data-tab="comment"]'); if (mobile) { if (await p.isHidden('#tray')) await p.click('.tab[data-tab="comment"]'); await p.click('#tray .tool[data-t="select"]'); } else await p.click('#toolstrip .tool[data-t="select"]');
    await tapAt(0, 500, 300);
  }
  ok(await p.evaluate(() => window.__pdfstudio.V.selected === window.__b2), `${tag} balloon 2 selected`);
  ok(await p.isVisible('#propbar button:has-text("Spec & results")'), `${tag} options bar offers Spec & results`);
  await p.keyboard.press('Delete'); await p.waitForTimeout(300);
  bl = await balloons();
  ok(JSON.stringify(bl.map(x => [x.n, x.desc])) === '[[1,"Bore diameter"],[2,"Thread M12x1.5 go/no-go"]]', `${tag} deleting 2 renumbers the thread check to 2`);
  await p.click('#btnUndo'); await p.waitForTimeout(300);
  bl = await balloons();
  ok(JSON.stringify(bl.map(x => [x.n, x.desc])) === '[[1,"Bore diameter"],[2,"Overall length"],[3,"Thread M12x1.5 go/no-go"]]', `${tag} Undo restores 1, 2, 3`);

  // 2.24: the open table follows Undo / Redo at once; a duplicated page's balloons are numbered after the originals
  await openTable();
  await p.evaluate(() => window.__pdfstudio.state.redo()); await p.waitForTimeout(250); // the delete again
  const afterRedo = await p.textContent('[data-isir="summary"]');
  await p.evaluate(() => window.__pdfstudio.state.undo()); await p.waitForTimeout(250);
  const afterUndo = await p.textContent('[data-isir="summary"]');
  ok(/^2 balloons/.test(afterRedo) && /^3 balloons/.test(afterUndo), `${tag} the open table follows Redo (“${afterRedo.split(' ·')[0]}”) and Undo (“${afterUndo.split(' ·')[0]}”)`);
  await p.click('#sheetClose');
  await p.evaluate(() => { const m = window.__pdfstudio; m.Panels.duplicatePages ? m.Panels.duplicatePages([m.S.pages[1].key]) : null; });
  const dupe = await p.evaluate(() => typeof window.__pdfstudio.Panels.duplicatePages === 'function');
  if (dupe) {
    await p.waitForTimeout(400);
    const nb = await balloons();
    const shown = await p.evaluate(() => [...document.querySelectorAll('.page')].length);
    ok(JSON.stringify(nb.map(x => [x.pi, x.n])) === '[[0,1],[0,2],[1,3],[2,4]]', `${tag} duplicating page 2: its copy's balloon becomes 4 (${JSON.stringify(nb.map(x => [x.pi, x.n]))})`);
    await p.evaluate(() => window.__pdfstudio.state.undo()); await p.waitForTimeout(300);
  }
  ok(dupe, `${tag} page duplicate reachable for the test`);

  // export
  await openTable();
  ok(await p.inputValue('#sheet [data-isir-h="part"]') === 'AB-1234', `${tag} header kept`);
  let file = `${OUT}/isir-${mobile ? 't' : 'd'}.pdf`;
  const dl = p.waitForEvent('download', { timeout: 40000 });
  await tap('#sheet [data-act="isir-export"]');
  const modalBtn = await p.waitForSelector('#sheet[data-kind="file-save"] [data-act="save-download"]', { timeout: 30000 }).catch(() => null);
  ok(!!modalBtn && /ISIR report/.test(await p.textContent('#sheetTitle')), `${tag} 2.39.8: the ISIR PDF is offered in the Save sheet (“${await p.textContent('#sheetTitle')}”)`);
  if (modalBtn) await modalBtn.click();
  const d = await dl; await d.saveAs(file);
  ok(/ISIR\.pdf$/.test(d.suggestedFilename()), `${tag} file named … - ISIR.pdf (${d.suggestedFilename()})`);
  const doc = await PL.PDFDocument.load(fs.readFileSync(file));
  ok(doc.getPageCount() === 3, `${tag} export = 2 drawing pages + 1 table page (${doc.getPageCount()})`);
  const t = text(file, 3);
  ok(/Dimensional results \(ISIR\)/.test(t) && /AB-1234/.test(t) && /QA Tech/.test(t), `${tag} table page has title and header`);
  ok(/3 characteristics · 2 pass · 1 fail/.test(t), `${tag} table summary`);
  ok(/Bore diameter.*25\.00 ± 0\.05 mm.*24\.95.*25\.05.*25\.01.*24\.97.*25\.05.*PASS/.test(t), `${tag} row 1 with spec, limits, values, PASS`);
  ok(/Overall length.*99\.5.*100\.5.*101.*FAIL/.test(t), `${tag} row 2 FAIL`);
  ok(/Thread M12x1\.5.*Pass \/ fail check.*OK.*PASS/.test(t), `${tag} row 3 attribute PASS`);
  {
    const png = `${OUT}/p1-${mobile ? 't' : 'd'}`; spawnSync('pdftoppm', ['-r', '100', '-f', '1', '-l', '1', '-png', '-singlefile', file, png]);
    const blue = +spawnSync('python3', ['-c', `from PIL import Image\nim=Image.open('${png}.png').convert('RGB')\nprint(sum(1 for p in im.getdata() if p[2]>150 and p[0]<90 and p[1]<120))`], { encoding: 'utf8' }).stdout.trim();
    ok(blue > 20, `${tag} saved drawing page shows the blue rings (${blue} blue pixels)`); }
  ok(/\b1\b/.test(text(file, 1)) && /\b3\b/.test(text(file, 2)), `${tag} balloon numbers are on the drawing pages`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const f = results.filter(x => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
