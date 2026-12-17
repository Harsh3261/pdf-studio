// 2.46.9: a long job can be stopped – Save as Word / Excel, pictures of the pages: Stop on the busy card ends it at its
// next page, with a word and no half-made file. node tests/fixes2469d.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2469d'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/long.pdf', pagesize=(612, 792))
for i in range(120):
    c.setFont('Helvetica', 11)
    for k in range(45): c.drawString(72, 740 - k * 15, f'Page {i+1} line {k+1}: the quick brown fox jumps over the lazy dog, {k*i}.')
    c.showPage()
c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ serviceWorkers: 'block', acceptDownloads: true }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
let dl = 0; p.on('download', () => dl++);
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/long.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 120); await p.waitForTimeout(800);
for (const [job, word] of [['exportWord', 'Word'], ['exportExcel', 'Excel']]) {
  await p.evaluate((j) => { window.__pdfstudio.Panels[j](); }, job);
  await p.click('#sheet [data-act="export-go"]');
  await p.waitForFunction(() => /Making/.test(document.querySelector('#busyMsg').textContent), null, { timeout: 60000 });
  const shown = await p.isVisible('#busyStop'); const t0 = Date.now(); await p.click('#busyStop');
  await p.waitForFunction(() => document.querySelector('#busy').hidden, null, { timeout: 30000 });
  const toast = await p.evaluate(() => document.querySelector('#toast')?.textContent || '');
  ok(shown && Date.now() - t0 < 5000 && new RegExp(`Stopped – no ${word} file`).test(toast) && !(await p.evaluate(() => !!document.querySelector('#sheet:not([hidden])'))), `${word}: Stop shown, ends the job (${Date.now() - t0} ms), says so (“${toast}”), offers no file`);
  await p.waitForTimeout(300);
}
// after a stop the next job runs normally, and Stop is gone when nothing is running
await p.evaluate(() => window.__pdfstudio.ui.toast(''));
const busyHidden = await p.evaluate(() => document.querySelector('#busy').hidden && document.querySelector('#busyStop').hidden);
ok(busyHidden && dl === 0, 'nothing left running, no file downloaded');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2469d: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
