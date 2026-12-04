// 2.42.0: Ctrl/⌘+Z inside the typing box undoes styling as well as typing (as the header Undo): the typing first (the
// box's own undo), then the bold, the box staying open; Ctrl+Shift+Z brings the bold back.  node tests/ctrlz.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/ctrlz'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./tables-fixture.py', import.meta.url).pathname, `${OUT}/t.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(900);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(700);
const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(100, 475); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; });
await p.mouse.click(...pt); await p.waitForSelector('textarea');
const st = () => p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').at(-1); const t = document.querySelector('textarea'); return { open: !!t, bold: (o?.spans || []).filter(z => z.b).map(z => z.t), text: o?.text, sel: t ? [t.selectionStart, t.selectionEnd] : null }; });
const i = await p.evaluate(() => { const t = document.querySelector('textarea'); const i = t.value.indexOf('ordinary'); t.focus(); t.setSelectionRange(i, i + 8); t.dispatchEvent(new Event('select')); return i; }); await p.waitForTimeout(300);
await p.click('#propbar [aria-label="Bold"]'); await p.waitForTimeout(300);
await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(' XY'); await p.waitForTimeout(200);
let s = await st(); ok(s.bold[0] === 'ordinary' && /XY$/.test(s.text), `bold on a word, then typing (${JSON.stringify(s.bold)})`);
await p.keyboard.press('Control+z'); await p.waitForTimeout(400); s = await st();
ok(s.open && !/XY$/.test(s.text) && s.bold[0] === 'ordinary', `Ctrl+Z: the typing undone, the word still bold, the box open (${JSON.stringify(s)})`);
let n = 1; for (; n <= 3; n++) { await p.keyboard.press('Control+z'); await p.waitForTimeout(600); s = await st(); if (!s.bold.length) break; } // (the box may undo the typing a word and a space at a time)
ok(s.open && !s.bold.length, `Ctrl+Z on: the bold undone (press ${n + 1}), the box open again (${JSON.stringify(s.bold)})`);
ok(s.sel && s.sel[0] === i && s.sel[1] === i + 8, `…the word still chosen (${JSON.stringify(s.sel)})`);
await p.keyboard.press('Control+Shift+z'); await p.waitForTimeout(600); s = await st();
ok(s.open && s.bold[0] === 'ordinary', `Ctrl+Shift+Z: the bold back (${JSON.stringify(s.bold)})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`ctrlz: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
