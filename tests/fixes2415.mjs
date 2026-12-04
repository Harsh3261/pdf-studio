// 2.41.5 (Satureday's 2.41.4 round): balloon readings — “4.500 inch” keeps its unit (not mm); a part number (HC-2041)
// is not a dimension; a balloon on a line with no number takes that line (pass / fail), not the next line's dimension.
// Recent's storage reopens when its connection was closed under it. Escape and a click away close a text being typed
// even when a bar button has the focus.  node tests/fixes2415.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2415'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./fixes2415-fixture.py', import.meta.url).pathname, `${OUT}/n.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/n.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(900);
const read = (x, y) => p.evaluate(async ([x, y]) => { const I = await import('./js/isir.js?v=' + window.__pdfstudio.version); const d = await I.readDimension(window.__pdfstudio.S.pages[0], x, y); return d && { text: d.text, ...d.spec }; }, [x, y]);
let d = await read(190, 703);
ok(d?.nom === '4.500' && d.unit === 'in', `“Bore diameter 4.500 inch”: 4.500 in, not mm (${JSON.stringify(d)})`);
d = await read(170, 683);
ok(!d || d.kind === 'attr', `“Part number HC-2041”: not a dimension (${JSON.stringify(d)})`);
d = await read(150, 663);
ok(d?.kind === 'attr' && /Visual check/.test(d.desc), `a balloon on the note line with no number: that line, pass / fail – not the next line's dimension (${JSON.stringify(d)})`);
d = await read(175, 643);
ok(d?.nom === '12.00' && +d.plus === 0.03, `the dimension line below still reads 12.00 ±0.03 (${JSON.stringify(d)})`);
// Recent: a storage connection closed under it is opened again
const rec = await p.evaluate(async () => { const L = await import('./js/lib.js?v=' + window.__pdfstudio.version); const d0 = await L.idb(); d0.close(); try { const n = await L.idbTx('recent', 'readonly', st => L.idbReq(st.count())); return { ok: true, n }; } catch (e) { return { ok: false, e: String(e) }; } });
ok(rec.ok, `Recent's storage closed under it: opened again, no “connection is closing” (${JSON.stringify(rec)})`);
// Escape / a click away while a bar button has the focus
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(700);
const tap = async (y, x) => { const pt = await p.evaluate(([y, x]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y + 3); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [y, x]); await p.mouse.click(...pt); if (await p.waitForSelector('textarea', { timeout: 2000 }).catch(() => null)) return true; await p.mouse.click(...pt); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); }; // (a text edited before: a first tap selects it)
ok(await tap(640, 100), 'a line opens');
await p.focus('#propbar [aria-label="Italic"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
ok(!(await p.$('textarea')), 'a bar button has the focus, Escape: the text closes');
ok(await tap(640, 100), 'opens again');
await p.focus('#propbar [aria-label="Italic"]'); await p.mouse.click(1200, 450); await p.waitForTimeout(400);
ok(!(await p.$('textarea')), 'a click on the grey area beside the page: the text closes');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2415: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
