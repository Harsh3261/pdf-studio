// 2.45.9: on a printer's page (a crop box, crop and registration marks outside it) text pushed on to the next page goes
// under that page's header, not to its bottom over what is there (marks outside the page were taken for its header and
// its first content); the message counts the lines that continue, a paragraph's tail by its lines.
// node tests/fixes2459.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2459'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', [new URL('./fixes2459-fixture.py', import.meta.url).pathname, `${OUT}/m.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } window.__toasts = []; document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => { const t = document.querySelector('#toast')?.textContent; if (t && window.__toasts.at(-1) !== t) window.__toasts.push(t); }).observe(document.body, { subtree: true, childList: true, characterData: true })); });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/m.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(700);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key)?.lines?.length; }); await p.waitForTimeout(300);
const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /^calibration\. A gauge/.test(l.str)); const sc = V.scroller; let r0 = pv.el.getBoundingClientRect(); const [x, y] = pv.vp.convertToViewportPoint(L.rect[0] + 15, (L.rect[1] + L.rect[3]) / 2); sc.scrollTop += r0.top + y - 400; r0 = pv.el.getBoundingClientRect(); return [r0.left + x, r0.top + y]; });
await p.waitForTimeout(400); await p.mouse.click(...pt); await p.waitForSelector('textarea'); await p.waitForTimeout(300);
await p.evaluate(() => { const a = document.querySelector('textarea'); a.focus(); a.setSelectionRange(a.value.length, a.value.length); });
await p.keyboard.insertText(' ' + 'A gauge that is dropped, bent or found out of its case is also sent back at once, whatever its date, and the lead hand writes down what happened. '.repeat(8).trim());
await p.keyboard.press('Escape'); await p.waitForTimeout(1200); for (let k = 0; k < 3; k++) { await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(400); }
const st = await p.evaluate(() => { const { S } = window.__pdfstudio; const cs = S.pages[1].objs.filter(o => o.carried); return { cs: cs.map(o => ({ top: o.rect[3], n: o.carried.lines || 1, t: o.text.slice(0, 30) })), toasts: window.__toasts }; });
const tops = st.cs.map(c => c.top), nLines = st.cs.reduce((t, c) => t + c.n, 0);
ok(st.cs.length >= 2 && Math.max(...tops) > 600, `carried on to page 2, at its top, not its bottom (tops ${tops.map(v => v.toFixed(0)).join(', ')})`);
ok(st.cs.some(c => /^Crib keeper/.test(c.t)) && st.cs.some(c => c.n > 1), `the paragraph's tail (${st.cs.map(c => c.n).join(' + ')} lines) and the line below it go`);
const last = st.toasts.filter(t => /continues? on page 2/.test(t)).at(-1) || '';
ok(new RegExp(`^${nLines} lines continue on page 2`).test(last), `the message counts the lines: "${last}" (${nLines} lines)`);
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await dl.saveAs(`${OUT}/out.pdf`);
const bb = spawnSync('pdftotext', ['-f', '2', '-l', '2', '-bbox', `${OUT}/out.pdf`, '-'], { encoding: 'utf8' }).stdout;
const ys = [...bb.matchAll(/yMin="([\d.]+)"[^>]*>([^<]+)</g)].filter(m => !/slug|handbook|Page|print|1$/.test(m[2]) || /Crib/.test(m[2])).map(m => +m[1]);
const crib = /yMin="([\d.]+)"[^>]*>Crib</.exec(bb);
ok(ys.length > 5 && crib && Math.min(...ys) < 160 && +crib[1] < 396, `saved: page 2's continued words are in its upper part (first at ${Math.min(...ys).toFixed(0)}, "Crib keeper" at ${crib?.[1]} from the top of the sheet; its visible part starts at 90)`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2459: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
