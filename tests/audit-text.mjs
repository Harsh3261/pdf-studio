// Editing the words of a PDF (3.14.0): one check or more for every fault of the text audit (B1 … B11 and the small notes).
// node tests/audit-text.mjs [base]     needs pdftotext, pdftoppm and mutool
// The real path: tap the line, type, Escape, Save panel, Download, and the saved file read back. Every input is made here, with invented words. Against 3.12.0 / Vista 1.18.0 most lines fail.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', ONLY = process.argv[3]?.split(','), OUT = `/tmp/audit-text-${process.pid}`; fs.mkdirSync(OUT, { recursive: true });
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const F = (f) => `${OUT}/${f}`, sh = (c, ...a) => spawnSync(c, a, { encoding: 'utf8', maxBuffer: 1e8 });
// the words of a file as two programs read them; the places of its words; how much ink stands in a box of page 1 (points from the bottom left)
const text = (f, pg = 1) => sh('pdftotext', '-layout', '-f', pg, '-l', pg, F(f), '-').stdout, text2 = (f, pg = 1) => sh('mutool', 'draw', '-q', '-F', 'text', F(f), String(pg)).stdout, count = (t, w) => t.split(w).length - 1;
const words = (f) => [...sh('pdftotext', '-bbox', '-l', '1', F(f), '-').stdout.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)<\/word>/g)].map(m => ({ x: +m[1], y: 792 - +m[4], x1: +m[3], s: m[5] })), where = (f, w) => words(f).find(q => q.s === w) || { x: NaN, y: NaN };
const ink = (f, [x0, y0, x1, y1]) => { const b = spawnSync('pdftoppm', ['-r', '72', '-gray', '-l', '1', F(f)], { maxBuffer: 1e8 }).stdout, h = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(b.subarray(0, 40).toString('latin1')), W = +h[1], H = +h[2], d = b.subarray(h[0].length); let k = 0; for (let y = Math.max(0, Math.round(H - y1)); y < H - y0; y++) for (let x = Math.round(x0); x < x1; x++) if (d[y * W + x] < 160) k++; return k; };

// ---------- the inputs ----------
const stream = (d, s) => `<<${d}/Length ${s.length}>>\nstream\n${s}\nendstream`;
const raw = (name, o) => { let s = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'; const at = {}, top = Math.max(...Object.keys(o)) + 1; for (const [k, v] of Object.entries(o)) { at[k] = s.length; s += `${k} 0 obj\n${v}\nendobj\n`; }
  const x = s.length; s += `xref\n0 ${top}\n`; for (let i = 0; i < top; i++) s += at[i] ? `${String(at[i]).padStart(10, '0')} 00000 n \n` : `0000000000 ${i ? '00000' : '65535'} f \n`; fs.writeFileSync(F(name), Buffer.from(`${s}trailer\n<</Size ${top}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`, 'latin1')); };
const std = (b) => `<</Type/Font/Subtype/Type1/BaseFont/${b}/Encoding/WinAnsiEncoding>>`, FONTS = '/Font<</F1 10 0 R/F2 11 0 R/F3 12 0 R/FX 13 0 R>>';
const pdf = (name, pages, { res = '', inherit = false, more = {}, page = '' } = {}) => { const o = { 1: '<</Type/Catalog/Pages 2 0 R>>', 2: `<</Type/Pages/Kids[${pages.map((_, i) => `${100 + i * 2} 0 R`).join(' ')}]/Count ${pages.length}${inherit ? `/Resources<<${FONTS}${res}>>` : ''}>>`, 10: std('Helvetica'), 11: std('Courier'), 12: std('Helvetica-Bold'), 13: '<</Type/Font/Subtype/Type1/BaseFont/Quillmark/Encoding/WinAnsiEncoding>>', ...more };
  pages.forEach((c, i) => { o[100 + i * 2] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]${inherit ? '' : `/Resources<<${FONTS}${res}>>`}${page}/Contents ${101 + i * 2} 0 R>>`; o[101 + i * 2] = stream('', c); }); raw(name, o); };
const line = (x, y, s, z = 12, f = 'F1') => `BT /${f} ${z} Tf ${x} ${y} Td (${s}) Tj ET\n`, rows = (x, y, L, dy, z = 12, f = 'F1') => L.map((s, i) => s ? line(x, y - i * dy, s, z, f) : '').join('');
// a printed report: every row one string, its cells set apart by spaces
const REPORT = rows(50, 740, ['NORTHFIELD TEST LAB                      REPORT NO. 20418', '', 'HEAT NO.   GRADE     C      MN     SI     YIELD   TENSILE', 'A10021     1045      0.45   0.75   0.22   58.6    91.2', 'A10022     1045      0.46   0.77   0.21   59.1    92.4', 'A10023     4140      0.41   0.88   0.25   95.0    110.5', '', 'REMARKS:  ALL HEATS MEET THE ORDER. SAMPLES KEPT 30 DAYS.', 'SIGNED:   ______________________   DATE:  2026-11-02'], 14, 10, 'F2');
pdf('report.pdf', [REPORT]);
const KERNED = line(60, 720, 'Chemical results of the sample') + [['0.45', 'Carbon'], ['0.75', 'Manganese'], ['0.22', 'Silicon']].map(([a, b], i) => `BT /F1 11 Tf 60 ${690 - i * 16} Td [(${a}) -1100 (wt%) -1300 (${b})] TJ ET\n`).join('');
pdf('kerned.pdf', [KERNED]); pdf('inherit.pdf', [KERNED], { inherit: true });
pdf('runon.pdf', ['BT /F1 12 Tf 60 720 Td (Customer:            ) Tj (Sample Trading) Tj ET\nBT /F1 12 Tf 60 690 Td (Total) Tj 200 0 Td (1,286.40) Tj ET\nBT /F1 12 Tf 60 660 Td 14 TL (Left) Tj [-9000 (Right end)] TJ (Next to a mark) \' ET\n']);
pdf('nowidths.pdf', ['BT /FX 12 Tf 60 720 Td (Customer:            ) Tj (Sample Trading) Tj ET\nBT /FX 12 Tf 60 690 Td (Alone in its row) Tj ET\n']); // (a font that is neither embedded nor known, and does not say how wide its letters are)
{ const words = line(80, 700, 'First line of the drawing') + rows(80, 640, ['The words of this paragraph run across the page and are long enough', 'to fill more than one line, so they are taken as a paragraph here.'], 14) + line(80, 360, 'Under the paragraph') + '80 305 200 25 re S\n' + line(85, 313, 'Boxed words', 11);
  pdf('drawing.pdf', ['q /X0 Do Q\n' + line(80, 60, 'Words outside it'), 'q /X0 Do Q\n'], { res: '/XObject<</X0 30 0 R>>', more: { 30: stream(`/Type/XObject/Subtype/Form/BBox[0 300 612 792]/Resources<<${FONTS}>>`, words) } }); }
pdf('clips.pdf', [['Delivery note 20418', 'Goods were packed and checked on 2 November.', 'Item 1: twelve seal kits, small', 'Item 2: eight rod wipers', 'Received by:'].map((s, i) => `q 60 ${716 - i * 24} 400 15 re W n ${line(62, 720 - i * 24, s)} Q\n`).join('')]);
{ const C = [['The valve body is cleaned first and', 'then every bore is measured twice at', 'both ends with the gauge that was set', 'for it in the morning.'], ['then the seals are pressed in by hand', 'and the rod is turned a quarter while', 'it goes home, so that no lip is cut on', 'the thread of the rod.'], ['when all is closed the cylinder is run', 'ten times without load and the oil is', 'let out again, which takes the last of', 'the air with it.']]; const S = ['Second step of the same column here', 'Next to it another one is described', 'Finally the ports are closed again'];
  pdf('columns.pdf', [C.map((c, i) => rows(50 + i * 178, 720, c, 13, 9.5) + line(50 + i * 178, 640, S[i], 9.5)).join('')]); }
const BODY = ['The affidavit is a difficult paper to write for a new clerk, and it is read', 'before the difficult affidavit of the other side is opened by the court. It', 'takes a second look at every word, for the words are kept as they stand', 'and a mistake in one of them is a difficult thing to put right later.'];
pdf('letter.pdf', [line(124, 720, 'How to write it', 16, 'F3') + rows(124, 690, BODY, 14) + line(124, 610, 'A line of its own under the paragraph.') + 'q .7071 .7071 -.7071 .7071 300 300 cm BT /F1 20 Tf 0 0 Td (Leaning words) Tj ET Q\n']);
pdf('other.pdf', [line(90, 720, 'Nothing of the first file is in here')]);
pdf('beside.pdf', [line(60, 720, 'Short') + line(60, 700, 'A wide line under it that reaches a long way to the right of the page') + line(330, 684, 'Date: 2026-11-02')]);
pdf('split.pdf', [line(60, 720, 'Left note') + line(60, 700, 'Left word                                                        Right word')]);
pdf('said.pdf', ['/Span <</ActualText(Old price 45.00)>> BDC\n' + line(60, 720, 'Old price 45.00') + 'EMC\n/Span <</ActualText(Kept words)>> BDC\n' + line(60, 690, 'Kept words') + 'EMC\n']);
pdf('grid.pdf', [[0, 1, 2, 3].map(i => `60 ${640 - i * 20} 300 20 re S ${line(66, 646 - i * 20, ['Part', 'Rod', 'Bush', 'Pin'][i], 10)}${line(216, 646 - i * 20, ['Remark', 'as drawn', 'worn', 'new'][i], 10)}`).join('') + '210 580 m 210 660 l S\n']);

// ---------- the app ----------
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true, serviceWorkers: 'block' }), p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
const wait = (t) => p.waitForTimeout(t), settle = async (t = 350) => { await wait(t); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await wait(120); };
const open = async (f) => { if (p.url().startsWith('http')) await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio?.S); await p.setInputFiles('#fileOpen', F(f)); await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0 && document.querySelector('#busy')?.hidden !== false); await wait(300); };
const lines = async () => { for (let i = 0; i < 40; i++) { const r = await p.evaluate(() => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key); return pv?.lines && pv.vp && document.querySelector('.tbox') ? pv.lines.map(l => ({ s: l.str, x: l.x, y: l.y, w: l.w, size: l.size })) : null; }); if (r) return r; await wait(150); } return []; };
const at = (x, y) => p.evaluate(async ([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [a, c] = pv.vp.convertToViewportPoint(x, y); V.scroller.scrollTop = pv.el.offsetTop + c - V.scroller.clientHeight * 0.4; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const r = pv.el.getBoundingClientRect(); return [r.left + a, r.top + c]; }, [x, y]);
const tap = async (re) => { await p.evaluate(() => { if (window.__pdfstudio.V.tool !== 'edittext') window.__pdfstudio.setTool('edittext'); }); await wait(500); const l = (await lines()).find(l => re.test(l.s)); if (!l) throw new Error('no line ' + re); for (let k = 0; k < 2; k++) { await p.mouse.click(...await at(l.x + l.w / 2, l.y + l.size * 0.3)); if (await p.waitForSelector('textarea.inl-ed', { timeout: 4000 }).catch(() => null)) { await wait(300); return l; } } throw new Error('not opened ' + re); };
const edit = async (re, s, end) => { const l = await tap(re); await p.keyboard.press(end ? 'Control+End' : 'Control+A'); await p.keyboard.insertText(''); for (const [i, part] of s.split('\n').entries()) { if (i) await p.keyboard.press('Enter'); if (part) await p.keyboard.type(part); } await wait(150); await p.keyboard.press('Escape'); await settle(); return l; };
let said = ''; // (what the Save panel said)
const save = async (f) => { await p.click('#btnSave'); await p.waitForFunction(() => { const b = document.querySelector('[data-act="save-download"]'); return b && !b.disabled; }, null, { timeout: 60000 }); said = await p.evaluate(() => document.querySelector('#sheet')?.innerText || ''); const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('[data-act="save-download"]')]); await d.saveAs(F(f)); await p.evaluate(() => document.querySelector('#sheetClose')?.click()); await wait(250); return f; };
const objs = () => p.evaluate(() => JSON.parse(JSON.stringify(window.__pdfstudio.S.pages[0].objs)));
const search = async (a, w) => { await p.keyboard.press('Control+h'); await p.waitForSelector('[data-rep="find"]'); await p.fill('[data-rep="find"]', a); if (w != null) await p.fill('[data-rep="with"]', w); await p.click('[data-act="rep-find"]'); await wait(700); const s = await p.textContent('[data-rep="status"]'); if (w != null && /\d/.test(s)) { await p.click('[data-act="rep-apply"]'); await wait(700); await settle(); } else await p.click('#sheetClose'); return s; };
const group = async (name, f) => { if (ONLY && !ONLY.includes(name)) return; try { await f(); } catch (e) { ok(false, `${name}: ${e.message.split('\n')[0]}`); await p.keyboard.press('Escape').catch(() => { }); } };
const row = (f, w) => text(f).split('\n').find(l => l.includes(w)) || '';

await group('row', async () => {
  await open('report.pdf'); await edit(/^A10021$/, 'B777'); await save('o1.pdf'); const r = row('o1.pdf', 'B777'), was = where('report.pdf', '58.6');
  ok(/B777\s+1045\s+0\.45\s+0\.75\s+0\.22\s+58\.6\s+91\.2/.test(r) && !text('o1.pdf').includes('A10021') && !text2('o1.pdf').includes('A10021'), 'a report whose rows are one string: the first cell changed, the rest of its row stays in the file, the old number is gone: ' + r.trim());
  ok(Math.abs(where('o1.pdf', '58.6').x - was.x) < 0.1 && Math.abs(where('o1.pdf', '58.6').y - was.y) < 0.1, '… and stands where it stood');
  await open('report.pdf'); await edit(/^0\.45$/, '0.39'); await save('o2.pdf'); ok(count(text2('o2.pdf'), '0.45') === 0 && /A10021\s+1045\s+0\.39\s+0\.75/.test(row('o2.pdf', 'A10021')), 'a cell in the middle: the old value is not in the file any more, its row is whole');
  await open('report.pdf'); await edit(/^NORTHFIELD/, 'S AND MORE', true); const o = await objs(); ok(o.length === 1 && !o[0].wrapW && o[0].text === 'NORTHFIELD TEST LABS AND MORE', 'a title a few letters longer, with room to its right, stays one line and moves nothing');
});
await group('moves', async () => {
  await open('beside.pdf'); await edit(/^Short/, '\ntwo\nthree', true); await settle(400); const o = (await objs()).filter(o => o.moved), dy = (w) => o.find(q => q.text.startsWith(w))?.flowDy || 0; await save('o3.pdf'); const d = (w) => where('o3.pdf', w).y - where('beside.pdf', w).y;
  ok(dy('A wide') < -10 && Math.abs(dy('A wide') - dy('Date')) < 0.1, `a line pushed down does not run over what stands under its other end: ${dy('A wide').toFixed(1)}, ${dy('Date').toFixed(1)}`);
  ok(dy('Date') && Math.abs(d('wide') - dy('A wide')) < 0.2 && Math.abs(d('Date:') - dy('Date')) < 0.2, `… in the file as on the screen (${d('wide').toFixed(1)}, ${d('Date:').toFixed(1)})`);
  await open('split.pdf'); await edit(/^Left note/, '\ntwo\nthree', true); await settle(400); const m = (await objs()).filter(o => o.moved), sy = (w) => m.find(q => q.text.startsWith(w))?.flowDy || 0; await save('o4.pdf'); const wy = (s, k) => { const q = (f) => words(f).filter(w => w.s === s)[0]?.y; return q('o4.pdf') - q('split.pdf'); };
  ok(sy('Left word') < -10 && Math.abs(wy('word') - sy('Left word')) < 0.2 && Math.abs(wy('Right') - sy('Right word')) < 0.2, `two texts in one string, each where the screen shows it: left ${wy('word').toFixed(1)}, right ${wy('Right').toFixed(1)} (screen ${sy('Left word').toFixed(1)}, ${sy('Right word').toFixed(1)})`);
});
await group('kerned', async () => {
  for (const [f, what] of [['kerned.pdf', 'a row set with small gaps'], ['inherit.pdf', 'the same, its fonts named by the page tree']]) { await open(f); await edit(/^0\.45$/, '0.39'); await save('o5.pdf'); ok(/0\.39\s*wt%\s*Carbon/.test(row('o5.pdf', '0.39')) && !text2('o5.pdf').includes('0.45'), `${what}: one cell changed, the rest stays, the old value is gone: ${row('o5.pdf', '0.39').trim()}`); }
});
await group('runon', async () => {
  await open('runon.pdf'); await edit(/^Customer:/, 'Client:'); await edit(/^Total$/, 'Sum'); await save('o6.pdf'); const t = text('o6.pdf');
  ok(count(t, 'Sample Trading') === 1 && count(t, '1,286.40') === 1 && !/Customer|Total/.test(t + text2('o6.pdf')), 'words that run on from the edited ones stay: ' + t.trim().split('\n').slice(0, 1));
  await open('nowidths.pdf'); await edit(/^Customer:/, 'Client:'); await save('o7.pdf'); const u = text2('o7.pdf'); ok(/Sample Trading/.test(u), 'a font that does not say how wide its letters are: the rest of the row stays');
  ok(!/Customer/.test(u) || /could not be taken out of the file/.test(said) && /Customer/.test(said), '… and if the old words stay under the cover, the Save panel says so');
});
await group('drawing', async () => {
  await open('drawing.pdf'); await edit(/^First line/, 'Changed line'); await edit(/^The words of this/, ' One more sentence is typed on here so that the paragraph grows by a line or by two of them. And another one follows it, long enough for a line of its own.', true); await settle(500); const dy = (await objs()).find(o => o.moved && /^Boxed/.test(o.text))?.flowDy ?? (await p.evaluate(() => [...(window.__pdfstudio.S.pages[0].flowLineDy?.values?.() || [])].find(Boolean))) ?? 0; await save('o8.pdf');
  ok(!/First line of the drawing/.test(text2('o8.pdf')) && count(text('o8.pdf'), 'Changed line') === 1 && count(text('o8.pdf'), 'to fill more than one line') + count(text('o8.pdf'), 'to fill more') <= 2, 'a page that is one embedded drawing: the old words are taken out of it');
  ok(/First line of the drawing/.test(text('o8.pdf', 2)), '… and the page that shows the same drawing keeps its own'); const u = where('o8.pdf', 'Under').y - where('drawing.pdf', 'Under').y, bx = where('o8.pdf', 'Boxed').y - where('drawing.pdf', 'Boxed').y, y0 = where('o8.pdf', 'Boxed').y;
  ok(u < -10 && Math.abs(u - bx) < 0.2 && ink('o8.pdf', [84, y0 - 1, 160, y0 + 12]) > 40 && y0 < 300, `… what is under the paragraph moves down with it (${u.toFixed(1)}, ${bx.toFixed(1)}) and is seen, also past the drawing's own edge`);
  ok(!/could not be taken out/.test(said), '… no warning');
});
await group('clips', async () => {
  await open('clips.pdf'); await edit(/^Goods were/, '\nA second line typed here.', true); await save('o9.pdf'); const W = ['twelve', 'eight', 'Received'].map(w => { const q = where('o9.pdf', w); return [w, +(q.y - where('clips.pdf', w).y).toFixed(1), ink('o9.pdf', [q.x, q.y, q.x1, q.y + 11])]; });
  ok(W.every(([, d, k]) => d < -8 && k > 30), 'lines that each stand in a box of their own are pushed down and still seen: ' + JSON.stringify(W));
});
await group('columns', async () => {
  await open('columns.pdf'); await tap(/^The valve body/); await p.keyboard.press('Control+A'); await p.keyboard.type('Short.'); await p.keyboard.press('Escape'); await settle(600); const mv = (await objs()).filter(o => o.moved); await save('o10.pdf'); const d = (w) => +(where('o10.pdf', w).y - where('columns.pdf', w).y).toFixed(1);
  ok(d('Second') > 20 && !d('Next') && !d('Finally') && mv.every(o => o.rect[0] < 60), `a paragraph shortened in one column leaves the other columns alone: ${d('Second')}, ${d('Next')}, ${d('Finally')}`);
  await open('grid.pdf'); await edit(/^Rod$/, '\nlong', true); await save('o11.pdf'); const g = (w) => +(where('o11.pdf', w).y - where('grid.pdf', w).y).toFixed(1); ok(g('Bush') < -8 && g('Bush') === g('worn') && g('Pin') === g('new') && !g('Part'), `a real table still moves row by row: ${g('Bush')}, ${g('worn')}, ${g('Pin')}, ${g('new')}`);
});
await group('replace', async () => {
  await open('letter.pdf'); const L = await tap(/^before the difficult/); await p.keyboard.press('Control+End'); await p.keyboard.type(' ADDED WORDS.'); await p.keyboard.press('Escape'); await settle(); const s = await search('difficult', 'hard'); await save('o12.pdf'); const t = text('o12.pdf');
  ok(/^3 matches/.test(s) && count(t, 'hard') === 3 && !/difficult/.test(t) && count(t, 'before the') === 1 && (await objs()).filter(o => !o.moved).length === 1, `Find & replace in a paragraph just edited: each word found once, each line there once (${s})`);
  await open('letter.pdf'); await search('difficult', 'extraordinarily difficult'); await settle(500); await save('o13.pdf'); const W = words('o13.pdf').filter(w => w.y > 600), x0 = Math.min(...W.map(w => w.x)), x1 = Math.max(...W.map(w => w.x1)); ok(Math.abs(x0 - 124) < 0.7 && x1 < 520 && count(text('o13.pdf'), 'extraordinarily') === 3, `a longer word wraps inside its paragraph, from the same left edge: ${x0.toFixed(1)} to ${x1.toFixed(1)} (was 124)`);
  await open('letter.pdf'); const s2 = await search('opened by the court. It takes a', 'opened. It takes a'); await save('o14.pdf'); ok(/^1 match /.test(s2) && !/court/.test(text('o14.pdf')), `words over the end of a line are found and replaced (${s2})`);
  await open('letter.pdf'); await p.evaluate(() => window.__pdfstudio.setTool('text')); await wait(200); await p.mouse.click(...await at(120, 500)); await p.waitForSelector('textarea.inl-ed'); await p.keyboard.type('Checked by Robin'); await p.keyboard.press('Escape'); await settle(); const s3 = await search('Robin', 'Alex'); ok(/^1 match/.test(s3) && (await objs()).some(o => o.type === 'text' && o.text === 'Checked by Alex'), `text added in the app is found and replaced too (${s3})`);
  await search('Leaning'); await search('words'); await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.click('#btnClose').catch(() => 0); await wait(600); await p.setInputFiles('#fileOpen', F('other.pdf')); await wait(1200); await p.keyboard.press('Control+h'); await p.waitForSelector('[data-rep="find"]'); await wait(250); ok(!(await p.$$('.fr-item')).length && !await p.isEnabled('[data-act="rep-apply"]'), 'another file opened: the places found in the one before are not listed any more'); await p.click('#sheetClose');
});
await group('small', async () => {
  await open('letter.pdf'); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await wait(700); await lines(); await p.mouse.click(...await at(335, 345)); await wait(500); const t = await p.evaluate(() => document.querySelector('#toast')?.textContent || ''); ok(/angle/.test(t), 'text at an angle, tapped: ' + (t || 'no word'));
  await open('said.pdf'); await edit(/^Old price/, 'New price 39.00'); await save('o15.pdf'); const c = sh('mutool', 'show', '-b', F('o15.pdf'), 'pages/1/Contents').stdout || '', all = c + sh('mutool', 'draw', '-q', '-F', 'trace', F('o15.pdf'), '1').stdout; ok(!/45\.00/.test(all + text2('o15.pdf')) && /Kept words/.test(all), 'the old words are not left in the words set for copying (ActualText) either');
});
await group('letters', async () => { // nothing typed may vanish without a word
  for (const [what, s] of [['emoji', '\u{1F44D}\u{2705}'], ['Greek and Russian', 'Ωμέγα Русский'], ['Hindi and Gujarati', 'नमस्ते ગુજરાતી'], ['Arabic and Hebrew', 'مرحبا שלום'], ['Chinese and Japanese', '测试 テスト']]) {
    await open('letter.pdf'); await tap(/^A line of its own/); await p.keyboard.press('Control+A'); await p.keyboard.insertText('X1 ' + s + ' X2'); await wait(600); await p.keyboard.press('Escape'); await settle(500); await save('o16.pdf'); const t = text('o16.pdf').normalize('NFKC') + text2('o16.pdf').normalize('NFKC'), q = where('o16.pdf', 'X1'), z = where('o16.pdf', 'X2'), k = ink('o16.pdf', [q.x1 + 1, q.y - 1, z.x - 1, q.y + 13]), miss = [...s].filter(c => c.trim() && !/\p{M}/u.test(c) && !t.includes(c)), told = /can’t|cannot|not (be )?|missing|drawn/i.test(said.split('Download')[0]);
    ok(k > 20 && (what === 'emoji' || !miss.length || told), `${what} typed into a line of the PDF: seen in the file (${k} dots)${miss.length ? `, as a picture, not to be copied${told ? ' (the Save panel says so)' : ''}` : ', and can be copied'}`);
  }
});
ok(!errs.length, 'no page errors ' + errs.join(' | ').slice(0, 300));
await b.close(); if (!process.env.KEEP) fs.rmSync(OUT, { recursive: true, force: true }); else console.log(OUT);
console.log(`${n - bad}/${n} passed`); process.exit(bad ? 1 : 0);
