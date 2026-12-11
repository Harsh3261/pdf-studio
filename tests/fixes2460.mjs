// 2.46.0: Open never fails without a word. The browser's file window is stubbed: when it fails, the plain chooser is
// offered on a button and used from then on; when it does not show, the same offer comes after a moment; a cancel is
// quiet; a working window opens the file with no offer; Word, Excel and CSV files can be chosen there too.
// node tests/fixes2460.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2460'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `from reportlab.pdfgen import canvas\nc = canvas.Canvas('${OUT}/a.pdf'); c.drawString(72, 720, 'Open check page'); c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const run = async (mode, fn) => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await ctx.addInitScript((mode) => {
    window.__calls = 0;
    window.showOpenFilePicker = (opts) => { window.__calls++; window.__opts = opts;
      if (mode === 'fail') return Promise.reject(Object.assign(new Error('not allowed here'), { name: 'SecurityError' }));
      if (mode === 'hang') return new Promise(() => { });
      if (mode === 'abort') return Promise.reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
      return new Promise(r => setTimeout(() => r([{ kind: 'file', name: 'a.pdf', getFile: async () => new File([window.__bytes], 'a.pdf', { type: 'application/pdf' }) }]), 300)); };
  }, mode);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await fn(p); ok(!errs.length, `${mode}: no page errors ${errs.join('; ')}`); await ctx.close();
};
const opened = (p) => p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 15000 }).then(() => true, () => false);
const modalUp = (p) => p.evaluate(() => !document.querySelector('#modal').hidden && document.querySelector('#modalTitle').textContent);
await run('fail', async (p) => {
  await p.click('#btnOpen'); await p.waitForTimeout(500);
  ok(await modalUp(p) === 'Choose a file' && /could not open here/.test(await p.textContent('#modalBody')), 'window fails: an offer of the plain chooser, with the reason');
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.click('#modalActions [data-act="open-plain"]')]);
  await fc.setFiles(`${OUT}/a.pdf`); ok(await opened(p), '…its button opens the plain chooser, and the file opens');
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  const [fc2] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), p.click('#btnOpen')]);
  ok(fc2 && await p.evaluate(() => window.__calls) === 1, 'next time the plain chooser comes straight away (the failing window not tried again)');
});
await run('hang', async (p) => {
  await p.click('#btnOpen'); await p.waitForTimeout(800);
  ok(!await modalUp(p), 'window slow: nothing in the way at first');
  await p.waitForTimeout(2400);
  ok(await modalUp(p) === 'Choose a file' && /did not open/.test(await p.textContent('#modalBody')), 'window never shows: the offer comes after a moment');
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.click('#modalActions [data-act="open-plain"]')]);
  await fc.setFiles(`${OUT}/a.pdf`); ok(await opened(p), '…and the file opens through it');
});
await run('abort', async (p) => {
  await p.click('#btnOpen'); await p.waitForTimeout(3200);
  ok(!await modalUp(p) && await p.evaluate(() => window.__pdfstudio.S.pages.length) === 0, 'cancelled: quiet, nothing opened');
});
await run('works', async (p) => {
  await p.evaluate(async (b64) => { window.__bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); }, fs.readFileSync(`${OUT}/a.pdf`).toString('base64'));
  await p.click('#btnOpen'); ok(await opened(p), 'window works: the file opens');
  await p.waitForTimeout(2800); ok(!await modalUp(p), '…with no offer over it');
  const acc = await p.evaluate(() => Object.values(window.__opts.types[0].accept).flat().join(' '));
  ok(/\.pdf/.test(acc) && /\.docx/.test(acc) && /\.xlsx/.test(acc) && /\.csv/.test(acc), `Word, Excel and CSV can be chosen in it too (${acc})`);
});
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2460: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
