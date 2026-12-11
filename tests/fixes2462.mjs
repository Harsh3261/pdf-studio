// 2.46.0: entering Edit reads picture pages by themselves – but not a blank page (nothing on it as shown, printer's
// marks outside its crop box at most): no reading of it and no "No text was found on the picture pages" for it. A real
// picture page is still read. node tests/fixes2462.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2462'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const mk = spawnSync('python3', [new URL('./fixes2462-fixture.py', import.meta.url).pathname, `${OUT}/b.pdf`], { encoding: 'utf8' }); if (mk.status) { console.log(mk.stderr); process.exit(1); }
spawnSync('python3', ['-c', `import pikepdf\np = pikepdf.open('${OUT}/b.pdf'); q = pikepdf.new(); q.pages.extend(p.pages[0:2]); q.save('${OUT}/blank-only.pdf')`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const run = async (file, fn) => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { window.__toasts = []; document.addEventListener('DOMContentLoaded', () => new MutationObserver(() => { const t = document.querySelector('#toast')?.textContent; if (t && window.__toasts.at(-1) !== t) window.__toasts.push(t); }).observe(document.body, { subtree: true, childList: true, characterData: true })); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', file); await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0); await p.waitForTimeout(800);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext'));
  await fn(p); ok(!errs.length, `no page errors ${errs.join('; ')}`); await ctx.close();
};
await run(`${OUT}/blank-only.pdf`, async (p) => {
  await p.waitForTimeout(4000);
  const t = await p.evaluate(() => window.__toasts);
  ok(!t.some(x => /picture page|Reading the text on/.test(x)), `text page + blank page: nothing read, no message about picture pages (${JSON.stringify(t)})`);
});
await run(`${OUT}/b.pdf`, async (p) => {
  await p.waitForFunction(() => window.__pdfstudio.S.pages[2].ocr, null, { timeout: 120000 }).catch(() => { });
  await p.waitForTimeout(1500);
  const st = await p.evaluate(() => ({ t: window.__toasts, ocr: window.__pdfstudio.S.pages.map(e => e.ocr ? e.ocr.words.map(w => w.t || w.text).join(' ') : null) }));
  ok(st.t.some(x => /Reading the text on this page/.test(x)), `with a picture page too: one page read ("${st.t.find(x => /Reading/.test(x))}")`);
  ok(/gauge/i.test(st.ocr[2] || '') && !st.ocr[1], `the picture page's words read (${(st.ocr[2] || '').slice(0, 50)}), the blank page left alone`);
  ok(!st.t.some(x => /No text was found/.test(x)), 'no "No text was found"');
});
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2462: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
