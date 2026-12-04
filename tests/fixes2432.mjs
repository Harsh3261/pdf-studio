// 2.43.2 fixes. node tests/fixes2432.mjs [base]
// 1) two columns whose lines sit a fraction of a point apart: a sentence added to a paragraph – the page stays alive
//    (2.43.0/1 froze: the free-table finder stepped back onto the same row for ever); every line's table check is quick;
// 2) a right-aligned number column: a cell may take the column's room, not just its own number's width;
// 3) Wider on its own (the cell's text unchanged) moves the cells right of it; a run of taps is one Undo step;
//    widened past the page's edge: said in words;
// 4) Ctrl+Z in the typing box takes back a word, not a letter;
// 5) a line edited line by line, grown off the side of the page: marked and named;
// 6) Recent turned off: said that the list is deleted;
// 7) a scanned page: inch kept as the unit, a part number taken as a marking, Ra read as a roughness, a note with no
//    number taken as a check (not the line above), a balloon at the start of a long line reads the line's value;
//    "Pick the text" reads a line with words before its value.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2432'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
for (const [f, out] of [['fixes2432-fixture.py', 'f.pdf'], ['fixes2432-scan-fixture.py', 'scan.pdf']]) {
  const r = spawnSync('python3', [new URL('./' + f, import.meta.url).pathname, `${OUT}/${out}`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
}
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const alive = () => Promise.race([p.evaluate(() => new Promise(r => setTimeout(() => r(true), 300))), new Promise(r => setTimeout(() => r(false), 6000))]);
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/f.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(800);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(600);
const at = (pg, re, dx = 3) => p.evaluate(([pg, re, dx]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pg].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); if (!L) return null;
  const o = S.pages[pg].objs.find(o => o.type === 'textedit' && (o.lineIds || [o.lineId]).includes(L.id));
  const [vx, vy] = pv.vp.convertToViewportPoint(L.x + dx + (o?.flowDx || 0), L.y + 3 + (o?.flowDy || 0)); V.scroller.scrollTop = pv.el.offsetTop + vy - 350; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [pg, re, dx]);
const show = (pg) => p.evaluate(async (pg) => { const { S, V } = window.__pdfstudio; V.scroller.scrollTop = V.views.get(S.pages[pg].key).el.offsetTop; }, pg).then(() => p.waitForFunction((pg) => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[pg].key).lines?.length; }, pg)).then(() => p.waitForTimeout(500));
const open = async (pg, re, dx) => { const pt = await at(pg, re, dx); if (!pt) return false; await p.waitForTimeout(250); const pt2 = await at(pg, re, dx); await p.mouse.click(...pt2); if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true; await p.waitForTimeout(400); await p.mouse.click(...pt2); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); }; // (an edit already there: the first tap selects it)
const end = () => p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
const esc = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(500); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(300); };

// 1) two columns 0.6 pt apart
await show(0);
const tt = await p.evaluate(() => { const { S, V, Flow } = window.__pdfstudio; const e = S.pages[0], pv = V.views.get(e.key); const t0 = performance.now(); let n = 0; for (const L of pv.lines) { Flow.cellOf(e, L); n++; } return { n, ms: performance.now() - t0 }; });
ok(tt.ms < 3000, `every line's table check on two columns 0.6 pt apart is quick (${tt.n} lines, ${tt.ms.toFixed(0)} ms)`);
ok(await open(0, '^three heights|^honed to size|^the bore', 20), 'a paragraph line in the left column opens for editing');
await end(); await p.keyboard.insertText(' One more sentence is added here so that the paragraph grows by a line or two in its column.');
ok(await alive(), 'a sentence added: the page is still alive (2.43.1 froze here)');
await esc(); ok(await alive(), '…and after the edit is done');
const grown = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.some(o => o.type === 'textedit' && /One more sentence/.test(o.text)));
ok(grown, 'the sentence is in the edit');

// 2) right-aligned numbers: the cell takes the column's room
await show(1);
const cw = await p.evaluate(() => { const { S, V, Flow } = window.__pdfstudio; const e = S.pages[1], pv = V.views.get(e.key); const L = pv.lines.find(l => l.str === '25'); return L && { w: Flow.cellOf(e, L), own: L.w }; });
ok(cw && cw.w > cw.own + 10, `a right-aligned number's cell is wider than the number itself (${cw && cw.w.toFixed(1)} vs ${cw && cw.own.toFixed(1)} pt)`);

// 3) Wider alone moves the cells right of it; a run of taps is one Undo step; past the edge said
ok(await open(1, '^alpha-one'), 'the first cell opens');
await p.click('[data-act="col-wider"]'); await p.waitForTimeout(150); await p.click('[data-act="col-wider"]'); await p.waitForTimeout(150);
await esc();
const mv = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages[1]; return { widen: e.widen?.[0]?.dx, moved: e.objs.filter(o => o.moved && o.flowDx).map(o => [o.text, o.flowDx]) }; });
ok(mv.widen === 12 && mv.moved.some(([t, d]) => t === '25' && d === 12), `two taps of Wider, the text unchanged: the cells right of the column move 12 pt (${JSON.stringify(mv.moved.slice(0, 3))})`);
await p.click('#btnUndo'); await p.waitForTimeout(500); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(400);
const un = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[1]; return { widen: (e.widen || []).reduce((d, w) => d + w.dx, 0), moved: e.objs.filter(o => o.moved && o.flowDx).length }; });
ok(un.widen === 0 && un.moved === 0, `one Undo takes back both taps (${JSON.stringify(un)})`);
ok(await open(1, '^alpha-one'), 'the cell opens again');
for (let i = 0; i < 60; i++) { await p.click('[data-act="col-wider"]'); await p.waitForTimeout(40); }
await p.waitForTimeout(300);
const tw = await p.evaluate(() => document.querySelector('#toast')?.textContent || '');
ok(/no longer fits the page/.test(tw) && /past the edge/.test(tw), `widened past the page's edge: said in words ("${tw}")`);
await esc();
const ov = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[1]; return { over: e.flowOver, past: e.widenPast }; });
ok(ov.over > 0 && ov.past > 0, `…and the cells past it marked (${JSON.stringify(ov)})`);
await p.click('#btnUndo'); await p.waitForTimeout(500); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(300);

// 4) Ctrl+Z in the box: a word at a time
ok(await open(1, '^A short note line'), 'the note line opens');
await end(); const v0 = await p.$eval('textarea', t => t.value);
await p.keyboard.type(' alpha beta', { delay: 40 }); await p.keyboard.press('Control+z'); await p.waitForTimeout(200);
const v1 = await p.$eval('textarea', t => t.value);
ok(v1 === v0 + ' alpha', `typed " alpha beta", one Ctrl+Z takes back " beta" (left: "${v1.slice(v0.length)}")`);
await p.keyboard.press('Control+z'); await p.waitForTimeout(200);
ok(await p.$eval('textarea', t => t.value) === v0, '…a second takes back " alpha"');
await p.keyboard.press('Control+Shift+z'); await p.waitForTimeout(200);
ok(await p.$eval('textarea', t => t.value) === v0 + ' alpha', 'Ctrl+Shift+Z brings " alpha" back');
await esc();

// 5) line by line, off the side of the page
await p.evaluate(() => { document.querySelector('[data-editby="line"]')?.click(); });
await p.waitForTimeout(300);
ok(await open(1, '^A short note line'), 'line by line: the note line opens');
await end(); await p.keyboard.insertText(' and a great many more words typed on to the end of it so that it runs right off the side of the page here');
await p.waitForTimeout(600); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(400);
const cl = await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.find(o => o.type === 'textedit' && /side of the page/.test(o.text))?.clash);
ok(cl === 'the page edge', `a line grown off the side of the page is marked (${cl})`);
await esc();
const lab = await p.evaluate(() => [...document.querySelectorAll('svg text')].map(t => t.textContent).find(t => /runs off the page/.test(t)) || '');
ok(/runs off the page/.test(lab), `…and named on the page ("${lab}")`);
await p.evaluate(() => document.querySelector('[data-editby="para"]')?.click());

// 6) Recent turned off: said that the list goes
const p2 = await ctx.newPage(); await p2.goto(BASE); await p2.waitForSelector('.tile');
await p2.setInputFiles('#fileOpen', `${OUT}/f.pdf`); await p2.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p2.waitForTimeout(1500);
await p2.reload(); await p2.waitForSelector('.tile'); const off = await p2.waitForSelector('[data-act="recent-off"]', { timeout: 8000 }).catch(() => null);
if (off) { await off.click(); await p2.waitForTimeout(400); }
const rt = await p2.evaluate(() => document.querySelector('#toast')?.textContent || '');
ok(off && /deleted from this device/.test(rt), `Recent turned off: said ("${rt}")`);
const on = await p2.$('[data-act="recent-on"]'); if (on) { await on.click(); await p2.waitForTimeout(300); }
ok(/Recent files on/.test(await p2.evaluate(() => document.querySelector('#toast')?.textContent || '')), 'Turn on: said');
await p2.close();

// 7) a scanned page
const p3 = await ctx.newPage(); p3.on('pageerror', e => errs.push(e.message));
await p3.goto(BASE); await p3.waitForSelector('.tile');
await p3.setInputFiles('#fileOpen', `${OUT}/scan.pdf`); await p3.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p3.waitForTimeout(1000);
const read = (x, y) => p3.evaluate(async ([x, y]) => { const I = await import('./js/isir.js?v=' + window.__pdfstudio.version); const d = await I.readDimension(window.__pdfstudio.S.pages[0], x, y); return d && { text: d.text, ...d.spec }; }, [x, y]);
const pick = (x, y) => p3.evaluate(async ([x, y]) => { const I = await import('./js/isir.js?v=' + window.__pdfstudio.version); const d = await I.readBox(window.__pdfstudio.S.pages[0], [x - 6, y - 8, x + 250, y + 10]); return d && { text: d.text, ...d.spec }; }, [x, y]);
let d = await read(96, 654); ok(d?.nom === '3000' && d.unit === 'psi', `a balloon at the start of a long rating line: its value (${d?.nom} ${d?.unit})`);
d = await read(150, 654); ok(d?.nom === '3000' && d.unit === 'psi', `…on its middle: the same (${d?.nom} ${d?.unit})`);
d = await read(160, 564); ok(d?.nom === '2.250' && d.unit === 'in' && /^Rod diameter/.test(d.desc), `"… 2.250 inch": inches, named by its words (${d?.nom} ${d?.unit}, "${d?.desc}")`);
d = await read(150, 474); ok(d?.kind === 'attr' && /KB-3307/.test(d.desc), `a part number: a marking checked pass / fail, not 3307 mm (${d?.kind} "${d?.desc}")`);
d = await read(150, 384); ok(d?.kind === 'minmax' && d.max === '0.8' && d.unit === 'µm', `Ra 0.8: a roughness, at most 0.8 µm (${JSON.stringify(d && [d.kind, d.max, d.unit])})`);
d = await read(140, 294); ok(d?.kind === 'attr' && /check PASS/.test(d.desc), `a note with no number: a check, not the line above (${d?.kind} "${d?.desc}")`);
d = await pick(100, 564); ok(d?.nom === '2.250' && d.unit === 'in', `Pick the text around "Rod diameter 2.250 inch": read (${d?.nom} ${d?.unit})`);
d = await pick(100, 384); ok(d?.kind === 'minmax' && d.max === '0.8', `Pick the text around "Surface finish Ra 0.8": read (${d?.kind} ${d?.max})`);
await p3.close();
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2432: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
