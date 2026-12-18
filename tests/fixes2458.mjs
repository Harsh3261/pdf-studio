// 2.45.8: a paragraph opened from its last line is the whole paragraph (the wider gap to the next paragraph was taken
// for the line spacing: the lines above were left out and the next paragraph's first line came in – saved and opened
// again, a line came back twice and the added sentence stood apart, over the text below); rows with a label of their
// own ("Alpha® is a registered mark of …") are not one paragraph. node tests/fixes2458.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2458'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', [new URL('./fixes2458-fixture.py', import.meta.url).pathname, `${OUT}/h.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => { try { sessionStorage.clear(); } catch { } }); // (each visit as a new tab: unsaved work is not brought back by itself)
await ctx.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const open = async (f) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key)?.lines?.length; }); await p.waitForTimeout(300); };
const tap = async (re) => { const pt = await p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); if (!L) return null; const [x, y] = pv.vp.convertToViewportPoint(L.rect[0] + 15, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + x, r0.top + y]; }, re); if (!pt) return null; await p.mouse.click(...pt); if (!await p.waitForSelector('textarea', { timeout: 3000 }).catch(() => null)) return null; await p.waitForTimeout(300); return p.$eval('textarea', t => t.value); };
const esc = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(800); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(400); };
const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); return f; };
const WHOLE = 'Copies of this handbook may be made for use inside the plant, in print or on screen, by any team member with the approval of the quality office.';
await open(`${OUT}/h.pdf`);
let t = await tap('^any team member');
ok(t === WHOLE, `tapped on the last line: the whole paragraph opens, not the next one's first line (${JSON.stringify(t)})`);
await esc();
await open(`${OUT}/h.pdf`);
t = await tap('^Copies of this');
ok(t === WHOLE, 'tapped on the first line: the same paragraph');
await p.evaluate(() => { const a = document.querySelector('textarea'); a.focus(); a.setSelectionRange(a.value.length, a.value.length); });
await p.keyboard.type(' A second sentence is added here for the check of the round trip.', { delay: 5 }); await esc();
const f1 = await save('one.pdf');
const txt = spawnSync('pdftotext', ['-layout', f1, '-'], { encoding: 'utf8' }).stdout;
ok((txt.match(/any team member/g) || []).length === 1 && /round trip\./.test(txt), 'saved: each line once, the added sentence there');
const L = (f) => spawnSync('pdftotext', ['-bbox', f, '-'], { encoding: 'utf8' }).stdout;
const yOf = (bb, w) => { const m = new RegExp(`yMin="([\\d.]+)"[^>]*>${w}<`).exec(bb); return m ? +m[1] : null; };
const bb = L(f1), yTrip = yOf(bb, 'trip.'), yCaps = yOf(bb, 'THE');
ok(yTrip != null && yCaps != null && yCaps > yTrip + 8, `…and the capitals paragraph moved down below it (added line ${yTrip}, next paragraph ${yCaps})`);
await open(f1);
t = await tap('^any team member');
ok(t && t.startsWith('Copies of this handbook') && t.endsWith('round trip.') && (t.match(/any team member/g) || []).length === 1, `opened again from its last line: whole, each line once, ends with the added sentence (${JSON.stringify(t?.slice(-50))})`);
await esc();
t = await tap('^is a registered mark of Beta');
ok(t === 'is a registered mark of Beta Works.', `a row with its own label opens alone, not with the rows above and below (${JSON.stringify(t)})`);
await esc();
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2458: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
