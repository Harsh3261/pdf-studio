// 2.41.3 (from the 2.41.2 phone tests): B with nothing chosen bolds the whole text even in a PDF's own font (no
// bold face: its look-alike's bold, said in the bar); undo / redo restore per-word styles exactly; typing at the start of
// a bold word is plain, deleting across a bold/plain boundary keeps the rest's style; an edit that runs over other
// text (a cell grown into the next) is marked red with a label and noted on Save; on a phone, closing the big
// typing box brings the edited text back into view.
// node tests/fixes2413.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2413'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./tables-fixture.py', import.meta.url).pathname, `${OUT}/t.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const words = (f) => JSON.parse(spawnSync('python3', ['-c', `import pdfplumber,json
print(json.dumps([[w['text'],w['fontname'],w['top']] for w in pdfplumber.open('${f}').pages[0].extract_words(extra_attrs=['fontname'])]))`], { encoding: 'utf8' }).stdout || '[]');
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(900);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(800);
  const tap = async (y, x) => { const pt = await p.evaluate(([y, x]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y + 3); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [y, x]); const go = () => mobile ? p.touchscreen.tap(...pt) : p.mouse.click(...pt); await go(); if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true; await p.waitForTimeout(300); await go(); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); };
  const press = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible' }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(300); };
  const caret = (a, z = a) => p.evaluate(([a, z]) => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(a, z); t.dispatchEvent(new Event('select')); }, [a, z]).then(() => p.waitForTimeout(250));
  const esc = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(300); };
  const last = () => p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').at(-1); return { t: o.text, bold: !!o.bold, spans: o.spans ? JSON.parse(JSON.stringify(o.spans)) : null, fam: o.family, clash: !!o.clash }; });
  // 1) the PDF's own font, nothing chosen: B
  ok(await tap(400, 100), `${tag} a paragraph in the PDF's own font opens`);
  await caret(3); await press('#propbar [aria-label="Bold"]');
  let o = await last();
  const note0 = await p.evaluate(() => [...document.querySelectorAll('#propbar .info')].map(x => x.textContent).find(t => /has no bold/.test(t)) || ''); // (read while the text is chosen: one Escape lets it go, 2.43.10)
  if (!mobile) await esc(); // (typing on a computer shows the text in the typing box; the page's own drawing after)
  if (process.env.DBG) console.log(await p.evaluate(() => [document.querySelector('textarea') ? 'ta' : 'no-ta', window.__pdfstudio.S.editingId, document.querySelectorAll('.obj-textedit').length, document.querySelector('.obj-textedit')?.innerHTML.slice(0, 300)]));
  const look = await p.evaluate(() => { const t = document.querySelector('.obj-textedit text'); const ts = t?.querySelector('tspan') || t; return [ts?.getAttribute('font-weight'), ts?.getAttribute('font-family')]; });
  const note = note0 || await p.evaluate(() => [...document.querySelectorAll('#propbar .info')].map(x => x.textContent).find(t => /has no bold/.test(t)) || '');
  ok(o.bold && /^doc-/.test(o.fam) && look[0] === '700', `${tag} nothing chosen, B: the whole text bold on the page (${JSON.stringify(look)})`);
  if (mobile) await esc();
  ok(/matching one instead: Arimo on screen, Helvetica Bold in the saved file/.test(note), `${tag} …the bar says the PDF's font has no bold, and names the font on screen and the one in the saved file (“${note}”)`);
  const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
  const f1 = `${OUT}/b-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f1); await p.click('#sheetClose').catch(() => { });
  const W1 = words(f1).filter(w => w[2] > 380 && w[2] < 420);
  ok(W1.length > 10 && W1.every(w => /Bold/.test(w[1])), `${tag} saved: the whole paragraph in a bold face (${[...new Set(W1.map(w => w[1]))].join(', ')})`);
  // 2) undo / redo restore per-word styles exactly; 3) boundaries
  ok(await tap(472, 100), `${tag} the first paragraph opens`);
  const idx = await p.evaluate(() => document.querySelector('textarea').value.indexOf('ordinary'));
  await caret(idx, idx + 8); await press('#propbar [aria-label="Bold"]');
  const styled = await last();
  await caret(idx); await p.keyboard.type('Q'); o = await last();
  const before = o.spans?.find(z => z.t.endsWith('an Q')), still = o.spans?.find(z => z.t === 'ordinary');
  ok(before && !before.b && still?.b, `${tag} typing at the start of the bold word: plain (as in a word processor), the word stays bold (${JSON.stringify(o.spans?.slice(0, 3))})`);
  await caret(idx - 3, idx + 5); await p.keyboard.press('Backspace'); o = await last();
  ok(o.spans?.some(z => z.t === 'nary' && z.b) && /^This is nary paragraph/.test(o.t) && !o.spans[0].b, `${tag} deleting across the plain/bold boundary (“an Qordi”): the bold rest stays bold (${JSON.stringify(o.spans?.slice(0, 3))})`);
  await esc();
  for (let k = 0; k < 6; k++) { await p.evaluate(() => document.querySelector('#btnUndo').click()); await p.waitForTimeout(150); const u = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').at(-1)?.spans); if (u && JSON.stringify(u) === JSON.stringify(styled.spans)) break; }
  const un = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').map(o => o.spans ? JSON.stringify(o.spans) : null));
  ok(un.includes(JSON.stringify(styled.spans)), `${tag} undo: back to the styled words exactly`);
  await p.evaluate(() => document.querySelector('#btnUndo').click()); await p.waitForTimeout(300);
  const un2 = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit' && /ordinary/.test(o.text)).map(o => o.spans || null));
  await p.evaluate(() => document.querySelector('#btnRedo').click()); await p.waitForTimeout(300);
  const re = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').map(o => o.spans ? JSON.stringify(o.spans) : null));
  ok(!un2.some(Boolean) && re.includes(JSON.stringify(styled.spans)), `${tag} undo once more: no bold word; redo: the bold word back exactly`);
  // 4) a cell grown over the next one: marked, labelled, noted on Save
  // (a table's cell wraps in its column since 2.42.0 and never runs over: a line beside a second column does)
  const yL = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.moved && o.text === 'Left note'); return 200 + (o?.flowDy || 0); }); // (pushed down by the paragraph edited above)
  ok(await tap(yL, 70), `${tag} a line with a second column beside it opens`);
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(' was retested after the gauge was recalibrated at the start of the shift'); await esc();
  o = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(x => x.type === 'textedit' && /^Left note/.test(x.text)); const A = window.__pdfstudio, L = A.state.layoutLines(o); return { clash: !!o?.clash, lines: L.length, r: o.rect[0] + Math.max(...L.map(t => A.state.measure(t, o))), col: A.V.views.get(A.S.pages[0].key).lines.filter(l => l.x > 200 && Math.abs(l.y - 200) < 12).map(l => l.x)[0] ?? 612 }; });
  const lab = await p.evaluate(() => [...document.querySelectorAll('.flow-over-label')].map(t => t.textContent));
  ok(!o.clash && !lab.length && o.lines > 1 && o.r < o.col, `${tag} the line grown towards the second column wraps in its own column (${o.lines} lines, to ${Math.round(o.r)} of ${Math.round(o.col)})`);
  await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 });
  const sn = await p.evaluate(() => document.querySelector('#sheet [data-flow="clash"]')?.textContent || '');
  const dlT = await p.evaluate(() => document.querySelector('#sheet [data-act="save-download"]')?.textContent.trim());
  ok(!sn && dlT === 'Download', `${tag} …so Save has nothing to warn of (${dlT}${sn})`);
  await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('#btnUndo').click()); await p.waitForTimeout(500); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(300);
  const lab2 = await p.evaluate(() => document.querySelectorAll('.flow-over-label').length);
  ok(lab2 === 0, `${tag} undone: the mark goes`);
  // 5) phone: the big box closed → the edited text in view
  if (mobile) {
    ok(await tap(472, 100), `${tag} the paragraph opens in the big box`);
    await p.evaluate(() => { const { V } = window.__pdfstudio; V.scroller.scrollTop += 600; }); await p.waitForTimeout(200);
    await esc(); await p.waitForTimeout(300);
    const vis = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const o = S.pages[0].objs.filter(o => o.type === 'textedit' && /ordinary/.test(o.text)).at(-1); const pv = V.views.get(S.pages[0].key); const r = pv.vpRect(o.rect), pr = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); return pr.top + r[1] >= sr.top - 1 && pr.top + r[3] <= sr.bottom + 1; });
    ok(vis, `${tag} closing the big box brings the edited paragraph back into view`);
  }
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await b.close();
}
const f = results.filter(r => !r).length; console.log(`fixes2413: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
