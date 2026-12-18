// Closing a file (or opening another) while its pages are still being drawn must not leave errors behind.
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/';
const PL = createRequire(import.meta.url)(path.join(import.meta.dirname, '../vendor/pdf-lib.esm.min.js')); const OUT = fs.mkdtempSync('/tmp/closing-');
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
for (const n of [1, 2]) { const d = await PL.PDFDocument.create(), f = await d.embedFont('Helvetica'); for (let i = 0; i < 40; i++) { const g = d.addPage([612, 792]); for (let y = 40; y < 760; y += 12) g.drawText(`File ${n} page ${i + 1} line ${y} some text to draw`, { x: 50, y, size: 10, font: f }); } fs.writeFileSync(`${OUT}/${n}.pdf`, await d.save()); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone]' : '[desktop]', c = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  const p = await c.newPage(), errs = new Map(); p.on('pageerror', e => { const k = e.message + '\n' + (e.stack || '').split('\n').slice(1, 6).join('\n'); errs.set(k, (errs.get(k) || 0) + 1); });
  await p.goto(BASE); await p.waitForSelector('.tile');
  for (let i = 0; i < 14; i++) {
    await p.setInputFiles('#fileOpen', `${OUT}/${1 + i % 2}.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 40 && document.querySelector('#busy').hidden, null, { timeout: 30000 });
    if (!mobile && i === 1) await p.click('#btnSidebar').catch(() => { });
    await p.evaluate((i) => { const s = window.__pdfstudio.V.scroller; s.scrollTop = s.scrollHeight * (i % 5) / 5; }, i); await p.waitForTimeout([0, 5, 15, 30, 60, 120, 250][i % 7]);
    await p.evaluate(() => window.__pdfstudio.Panels.action('close')); await p.waitForFunction(() => !window.__pdfstudio.S.pages.length, null, { timeout: 8000 });
  }
  // the exact moments: every step that looks a page up, with the file closed in the same instant
  for (let i = 0; i < 8; i++) {
    await p.setInputFiles('#fileOpen', `${OUT}/${1 + i % 2}.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 40 && document.querySelector('#busy').hidden, null, { timeout: 30000 }); await p.waitForTimeout(150);
    await p.evaluate(async (i) => {
      const m = window.__pdfstudio, v = '?v=' + m.version, W = await import('./js/viewer.js' + v), P = await import('./js/panels.js' + v);
      const views = [...m.V.views.values()].slice(20, 26), pages = m.S.pages.slice(30, 34);
      const go = () => { if (i % 4 === 0) W.setZoom?.(0.7 + i / 10); if (i % 4 === 1) { m.V.fit = 'width'; W.layoutAll(); } if (i % 4 === 2) views.forEach(x => { x.layout(); x.buildTextBoxes(); x.buildSelText(); }); if (i % 4 === 3) pages.forEach(e => P.thumb?.(e, 100).catch(() => { })); };
      go(); m.Panels.action('close'); await 0; go();
    }, i);
    await p.waitForFunction(() => !window.__pdfstudio.S.pages.length, null, { timeout: 8000 });
  }
  await p.waitForTimeout(800);
  ok(!errs.size, `${tag} 14 files closed while their pages were being drawn: no errors behind the scenes${[...errs].map(([k, n]) => `\n   ${n}× ${k}`).join('')}`);
  await p.setInputFiles('#fileOpen', `${OUT}/1.pdf`); const drawn = await p.waitForSelector('.page canvas', { timeout: 15000 }).then(() => true, () => false); ok(drawn, `${tag} the next file opens and draws as usual`);
  await c.close();
}
await b.close(); console.log(`\nclosing: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
