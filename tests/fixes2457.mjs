// 2.45.7: spaces of other kinds typed or pasted into edited text (a no-break space from an iPhone keyboard, a paste or
// a typing tool) become ordinary spaces – kept, an added sentence could not wrap, ran past the margin and came back as a
// paragraph of its own, its first space lost ('Inc.TESTROUND'). node tests/fixes2457.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2457'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', [new URL('./flow-fixture.py', import.meta.url).pathname, `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const open = async (f) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(600); };
const tapLine = async (re) => { const pt = await p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); if (!L) return null; const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re); if (!pt) return null; await p.mouse.click(...pt); await p.waitForSelector('textarea', { timeout: 5000 }); return p.evaluate(() => document.querySelector('textarea').value); };
await open(`${OUT}/wi.pdf`);
const before = await tapLine('^Clean the gauge');
const add = ' Then record the result in the log book before the end of the shift and sign it.';
await p.evaluate((add) => { const ta = document.querySelector('textarea'); ta.focus(); ta.value += add; ta.setSelectionRange(ta.value.length, ta.value.length); ta.dispatchEvent(new Event('input', { bubbles: true })); }, add);
const typed = await p.evaluate(() => document.querySelector('textarea').value);
ok(!/ /.test(typed) && typed.endsWith(' Then record the result in the log book before the end of the shift and sign it.'), 'no-break spaces typed into the text become ordinary spaces');
await p.keyboard.press('Escape'); await p.waitForTimeout(600);
const o = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; const o = e.objs.find(o => o.type === 'textedit' && /sign it\./.test(o.text)); return o && { text: o.text, rect: o.rect, pageW: e.w || 612 }; });
ok(o && !/ /.test(o.text), 'the edited text holds ordinary spaces');
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await dl.saveAs(`${OUT}/out.pdf`);
const txt = spawnSync('pdftotext', ['-layout', `${OUT}/out.pdf`, '-'], { encoding: 'utf8' }).stdout;
ok(/Then record the result/.test(txt) && !/\S(Then|record)\S/.test(txt.replace(/-\n/g, '')), 'saved: the added words have their spaces');
await open(`${OUT}/out.pdf`);
const again = await tapLine('^Clean the gauge');
ok(again && again.startsWith(before) && /sign it\.$/.test(again), `opened again: tapping the paragraph opens it whole, the added sentence at its end (${JSON.stringify(again?.slice(-40))})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2457: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
