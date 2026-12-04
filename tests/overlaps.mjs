// 2.42.1: text running over something is marked with words saying what: an edit grown into a drawn line ("a drawing"),
// into sideways text ("other text"), into a balloon added on the page ("a balloon"); a text box added over the page's
// text. Its own cell's box is no overlap. A picture in a table row below a growing cell moves with its row when saved.
// node tests/overlaps.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/overlaps'; fs.mkdirSync(OUT, { recursive: true });
spawnSync('python3', [new URL('./overlaps-fixture.py', import.meta.url).pathname, `${OUT}/o.pdf`]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.addInitScript(() => { try { localStorage.setItem('pdfstudio.editBy', 'line'); } catch { } });
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/o.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(1200);
const pt = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 90 || r0.top + vy > sr.bottom - 160) { V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); } const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [x, y]);
const grow = async (y, add) => {
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(400);
  await pt(70, y + 3); const q = await pt(70, y + 3); await p.mouse.click(...q); if (!(await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null))) { await p.mouse.click(...q); await p.waitForSelector('textarea', { timeout: 3000 }); }
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.type(add);
  await p.keyboard.press('Escape'); await p.waitForTimeout(600); await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(400);
};
const clashOf = (re) => p.evaluate((re) => { const o = window.__pdfstudio.S.pages[0].objs.find(x => new RegExp(re).test(x.text || '')); return o?.clash || null; }, re);
const labels = () => p.evaluate(() => [...document.querySelectorAll('.flow-over-label')].map(t => t.textContent));
await grow(720, ' grown long enough to cross the line');
ok(await clashOf('^Drawing note') === 'drawing' && (await labels()).includes('⚠ runs over a drawing'), `an edit grown into a drawn line: “runs over a drawing” (${await clashOf('^Drawing note')})`);
await grow(680, ' grown into the sideways word');
ok(await clashOf('^Sideways note') === 'text', `an edit grown into sideways text: “runs over other text” (${await clashOf('^Sideways note')})`);
// a balloon added on the page, then the line grown into it
await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].objs.push({ id: 'bq1', type: 'marker', balloon: true, n: 1, rect: [190, 612, 210, 632], rot: 0, color: '#d32f2f', spec: {} }); state.emit('objs', S.pages[0].key); }); await p.waitForTimeout(400);
await grow(620, ' grown into the balloon here');
ok(await clashOf('^Balloon note') === 'a balloon', `an edit grown into a balloon: “runs over a balloon” (${await clashOf('^Balloon note')})`);
// a text box added over the page's text
await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].objs.push({ id: 'tb1', type: 'text', text: 'Added box', rect: [62, 576, 150, 590], rot: 0, family: 'sans', size: 10, color: '#1a1a1a' }); state.emit('objs', S.pages[0].key); }); await p.waitForTimeout(400); await p.evaluate(() => window.__pdfstudio.Flow.settled()); await p.waitForTimeout(300);
ok(await clashOf('^Added box') === 'text', `a text box added over the page's text: marked (${await clashOf('^Added box')})`);
// the table: a cell grows – its own box is no overlap; the picture in the row below moves with it
await grow(508, ' needs a second line here');
ok(!(await clashOf('^Seal')), `a cell grown in its own box: not marked (${await clashOf('^Seal')})`);
const bar = await p.evaluate(() => [...document.querySelectorAll('#propbar .info')].map(x => x.textContent).join(' | '));
const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600);
const note = await p.evaluate(() => document.querySelector('#sheet [data-flow="clash"]')?.textContent || '');
ok(/4 texts run over other text, a drawing, an item or off the side of the page/.test(note), `Save notes the four (“${note.slice(0, 70)}”)`);
await p.click('#sheet [data-act="save-download"]'); const f = `${OUT}/out.pdf`; await (await dl).saveAs(f);
const im = spawnSync('python3', ['-c', `import pdfplumber
a=pdfplumber.open('${OUT}/o.pdf').pages[0]; b=pdfplumber.open('${f}').pages[0]
print(round(a.height-a.images[0]['bottom'],1), round(b.height-b.images[0]['bottom'],1))`], { encoding: 'utf8' }).stdout.trim().split(' ').map(Number);
const dy = await p.evaluate(async () => { const { S, Flow } = window.__pdfstudio; const e = S.pages[0]; const ctx = await Flow.pageCtx(e); const P = Flow.layout(ctx, e.objs); return (P.stretch || []).find(w => w.by != null)?.dy || 0; });
ok(dy < -8 && Math.abs((im[1] - im[0]) - dy) < 1, `saved: the picture in the row below moved down with its row (${(im[1] - im[0]).toFixed(1)} vs ${dy.toFixed(1)})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const fl = results.filter(r => !r).length; console.log(`overlaps: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
