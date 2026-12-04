// 2.43.6. node tests/fixes2436.mjs [base]
// 1) a paragraph grown on page 1 pushes a picture, then a ruled table too, past the footer zone: they go on to page 2
//    under its header (on screen, and in the saved file as the page's own drawing – page 1 no longer has them, page 2
//    has them once, and only their words); Undo brings them back;
// 2) the paragraph's tail carried on keeps its bold word;
// 3) a table's header written as one line over its columns moves with them when a column is widened (screen and file);
// 4) a balloon shows where its text was read (outlined while chosen);
// 5) OCR: a number read with a look-alike letter is put right, words are not touched.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2436'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
let r = sh('python3', [new URL('./fixes2436-fixture.py', import.meta.url).pathname, `${OUT}/g.pdf`]); if (r.status) { console.log(r.stderr); process.exit(1); }
const pageText = (f, n) => sh('pdftotext', ['-f', String(n), '-l', String(n), '-layout', f, '-']).stdout;
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await ctx.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/g.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 3); await p.waitForTimeout(1000);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(700);
const settle = async () => { for (let k = 0; k < 3; k++) { await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(300); } };
const at = (pg, x, y) => p.evaluate(([pg, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pg].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [pg, x, y]);
const show = async (pg, y) => { await p.evaluate(([pg, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pg].key); const [, vy] = pv.vp.convertToViewportPoint(0, y); V.scroller.scrollTop = pv.el.offsetTop + vy - 300; }, [pg, y]); await p.waitForFunction((pg) => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[pg].key).lines?.length; }, pg); await p.waitForTimeout(400); };
const open = async (pg, x, y) => { await show(pg, y); const pt = await at(pg, x, y); await p.mouse.click(...pt); if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true; await p.waitForTimeout(400); await p.mouse.click(...pt); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); };
const add = async (t) => { await p.evaluate(() => { const a = document.querySelector('textarea'); a.focus(); a.setSelectionRange(a.value.length, a.value.length); }); await p.keyboard.insertText(t); await p.keyboard.press('Escape'); await p.waitForTimeout(600); await settle(); };
const S1 = ' The gauge must be in calibration and its number is written down with the reading for the record of the test.';
const st = () => p.evaluate(() => { const { S } = window.__pdfstudio; const [a, b2] = S.pages; return { over: a.flowOver, off: (a.flowBlocks || []).filter(x => x.off).length, carried: b2.objs.filter(o => o.carried).map(o => ({ type: o.type, text: (o.text || '').slice(0, 30), block: !!o.block, snap: !!o.block?.snap, top: +o.rect[3].toFixed(1), spans: o.spans || null })), toast: document.querySelector('#toast')?.textContent || '' }; });
const save = async (name) => { const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]'); const f = `${OUT}/${name}`; await (await dl).saveAs(f); await p.click('#sheetClose').catch(() => { }); return f; };

// 1) a picture, then the table, pushed on to page 2
ok(await open(0, 100, 303), 'the paragraph opens');
await add(S1.repeat(6));
let s = await st();
ok(s.off === 1 && s.carried.some(c => c.block && c.snap) && s.carried.some(c => /^Closing line/.test(c.text)) && !s.over, `pushed past the footer zone: the picture and the line under it go on to page 2, nothing red (${JSON.stringify(s.carried.map(c => [c.type, c.text, c.top]))})`);
ok(/table or picture/.test(s.toast), `…said ("${s.toast}")`);
ok(await open(0, 100, 303), 'the paragraph opens again');
await add(S1.repeat(7));
s = await st();
const blocks = s.carried.filter(c => c.block);
ok(s.off === 2 && blocks.length === 2 && blocks[0].top > blocks[1].top && blocks[0].top < 740, `more: the table goes too, above the picture, under page 2's header (${JSON.stringify(blocks.map(c => c.top))})`);
const f1 = await save('pushed.pdf');
const t1 = pageText(f1, 1), t2 = pageText(f1, 2);
ok(!/Rod seal|Closing line/.test(t1) && /Page 1 of 3/.test(t1), 'saved: page 1 no longer has the table or the line under the picture');
const cnt = (t, w) => t.split(w).length - 1;
ok(cnt(t2, 'Rod seal') === 1 && cnt(t2, 'Closing line') === 1 && !/Page 1 of 3|The cylinder/.test(t2), `saved: page 2 has the table's words once, and none of page 1's other words (${JSON.stringify(t2.replace(/\s+/g, ' ').slice(0, 160))})`);
const i2 = t2.indexOf('QP-9.2'), iT = t2.indexOf('Item'), iC = t2.indexOf('Closing line'), iA = t2.indexOf('Second page body line A');
ok(i2 >= 0 && i2 < iT && iT < iC && iC < iA, 'saved: page 2 – header, the table, the line under the picture, then its own body');
// the picture (a grey box) is drawn on page 2 in the saved file, and gone from page 1
sh('pdftoppm', ['-r', '40', '-gray', '-png', f1, `${OUT}/pp`]);
const grey = (n) => +sh('python3', ['-c', `from PIL import Image\nim = Image.open('${OUT}/pp-${n}.png').convert('L'); import collections\nW, H = im.size; px = im.load()\n# the grey box: rows with a long run of the same mid grey\nprint(sum(1 for y in range(H) if max((len(list(g)) for k, g in __import__('itertools').groupby(px[x, y] for x in range(W)) if 140 < k < 170), default=0) > 30))`]).stdout.trim();
ok(grey(1) === 0 && grey(2) > 10, `saved: the grey picture is on page 2, not page 1 (rows of it: ${grey(1)} / ${grey(2)})`);
// undo both: back where they were
await p.click('#btnUndo'); await p.waitForTimeout(500); await p.click('#btnUndo'); await p.waitForTimeout(500); await settle();
s = await st();
ok(s.off === 0 && !s.carried.length, `Undo twice: the table and the picture are back on page 1 (${JSON.stringify(s)})`);

// 2) the tail carried on keeps its bold word
ok(await open(0, 100, 303), 'the paragraph opens for the long text');
await add(S1.repeat(20) + ' Final word.');
await p.evaluate(async () => { const { S, state } = window.__pdfstudio; const o = S.pages[0].objs.find(o => o.type === 'textedit' && o.para); const i = o.text.lastIndexOf('Final'); state.checkpoint(); state.styleRange(o, i, i + 5, 'b', true); state.emit('objs', S.pages[0].key); });
await settle();
s = await st();
const tail = s.carried.find(c => !c.block && c.spans);
ok(tail && tail.spans.some(z => z.b && /Final/.test(z.t)), `the paragraph's tail on page 2 keeps its bold word (${JSON.stringify(tail?.spans?.filter(z => z.b))})`);
const f2 = await save('bold.pdf');
const bb = sh('pdftotext', ['-f', '2', '-l', '2', '-bbox', f2, '-']).stdout;
ok(/>Final</.test(bb), 'saved: the bold word is on page 2');
await p.click('#btnUndo'); await p.waitForTimeout(400); await p.click('#btnUndo'); await p.waitForTimeout(500); await settle();

// 3) a header written as one line over its columns moves with them
await show(2, 686);
ok(await open(2, 62, 686), 'page 3: the first cell opens');
await p.click('[data-act="col-wider"]'); await p.waitForTimeout(150); await p.click('[data-act="col-wider"]'); await p.waitForTimeout(150);
await p.keyboard.press('Escape'); await p.waitForTimeout(600); await settle();
const hd = await p.evaluate(() => window.__pdfstudio.S.pages[2].objs.filter(o => o.moved && /^(Loops|Trees|Traces|Speed)$/.test(o.text)).map(o => [o.text, o.flowDx || 0]));
ok(hd.length === 4 && hd.every(([, d]) => d === 12), `the header's words move with their columns (${JSON.stringify(hd)})`);
const f3 = await save('head.pdf');
const hb = sh('pdftotext', ['-f', '3', '-l', '3', '-bbox', f3, '-']).stdout, xOf = (w) => +(new RegExp(`xMin="([\\d.]+)"[^>]*>${w}<`).exec(hb)?.[1] ?? NaN);
ok(Math.abs(xOf('Loops') - 182) < 2 && Math.abs(xOf('25') - 202) < 2 && (hb.match(/>Loops</g) || []).length === 1, `saved: the header moved with its columns, once (Loops at ${xOf('Loops')}, 25 at ${xOf('25')})`);
await p.click('#btnUndo'); await p.waitForTimeout(500); await settle();

// 4) where a balloon's text was read
await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.waitForTimeout(300);
await show(0, 240);
const bp = await at(0, 200, 240); await p.mouse.click(...bp);
await p.waitForSelector('#sheet[data-kind="balloon"]', { timeout: 6000 }).catch(() => null); await p.waitForTimeout(700);
const rd = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.balloon); return { at: o?.readAt, from: o?.fromDrawing, hint: document.querySelector('[data-isir="from-drawing"]')?.textContent || '', drawn: !!document.querySelector('[data-read-at]') }; });
ok(rd.at && rd.at[0] > 150 && rd.at[2] < 215 && rd.at[1] > 230 && rd.at[3] < 250 && rd.from === 'Reading', `a balloon on the "Reading" cell: read there, its place kept (${JSON.stringify(rd.at)})`);
ok(rd.drawn && /outlined in blue/.test(rd.hint), `…outlined on the drawing while it is chosen, and the sheet says so ("${rd.hint.slice(0, 70)}")`);

// 5) OCR: look-alike letters in numbers
const fx = await p.evaluate(async () => { const O = await import('./js/ocr.js?v=' + window.__pdfstudio.version); return ['4.5O0', 'l2.5', 'Ø25.O0', 'O.025', '2O24', 'SOLO', 'Oil', 'A36', 'S355', 'BOLT', 'Rev', '12.5'].map(t => O.fixDigits(t)); });
ok(JSON.stringify(fx) === JSON.stringify(['4.500', '12.5', 'Ø25.00', '0.025', '2024', 'SOLO', 'Oil', 'A36', 'S355', 'BOLT', 'Rev', '12.5']), `OCR: numbers with a look-alike letter put right, words left alone (${JSON.stringify(fx)})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2436: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
