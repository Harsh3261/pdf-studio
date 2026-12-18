// Saving on a phone: the share sheet gets the file alone (a title became an extra text file in iPhone's Files), a split
// goes over as separate PDFs or as one ZIP, and the Merge list is a tidy list with normal-size buttons.
import fs from 'fs'; import path from 'path';
const { chromium, webkit } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/', SHOT = process.env.SHOT;
const OUT = fs.mkdtempSync('/tmp/sharing-'); let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const make = async (name, n) => { const d = await PL.PDFDocument.create(), f = await d.embedFont('Helvetica'); for (let i = 1; i <= n; i++) d.addPage([612, 792]).drawText(`${name} page ${i}`, { x: 60, y: 700, size: 20, font: f }); fs.writeFileSync(`${OUT}/${name}.pdf`, await d.save()); return `${OUT}/${name}.pdf`; };
const nine = await make('Notice of assessment', 9), many = [nine]; for (const n of ['T4 slip 2021', 'A very long file name that goes on and on for the 2026 insurance documents final version signed', 'c', 'd', 'e', 'f']) many.push(await make(n, 1));
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1', AND = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36';
for (const [tag, ua, w] of [['iPhone', IOS, 390], ['Android', AND, 360], ['desktop', null, 1280]]) {
  const phone = !!ua, c = await b.newContext({ viewport: { width: w, height: phone ? 844 : 800 }, ...(phone ? { userAgent: ua, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}), acceptDownloads: true, serviceWorkers: 'block' });
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  if (phone) await p.addInitScript((zipOk) => { window.__shared = []; navigator.canShare = (d) => !!d.files?.length && (zipOk || d.files.every(f => !/zip/.test(f.type))); navigator.share = async (d) => { window.__shared.push({ keys: Object.keys(d), names: d.files.map(f => f.name), types: d.files.map(f => f.type), sizes: d.files.map(f => f.size) }); }; }, tag === 'iPhone');
  await p.goto(BASE); await p.waitForSelector('.tile'); const hit = (s) => phone ? p.tap(s) : p.click(s), last = () => p.evaluate(() => window.__shared.at(-1)), count = () => p.evaluate(() => window.__shared.length);
  // ---- merge list
  await hit('.tile[data-tile="merge"]'); await p.setInputFiles('[data-merge="input"]', many); await p.waitForFunction(() => document.querySelectorAll('[data-merge="files"] li').length === 7); await p.waitForTimeout(350);
  const g = await p.evaluate(() => { const L = [...document.querySelectorAll('[data-merge="files"] li')]; return { h: L.map(l => Math.round(l.getBoundingClientRect().height)), svg: Math.max(...L.flatMap(l => [...l.querySelectorAll('svg')].map(s => Math.max(s.getBoundingClientRect().width, s.getBoundingClientRect().height)))), btn: Math.min(...L.flatMap(l => [...l.querySelectorAll('button')].map(s => s.getBoundingClientRect().width))), out: L.some(l => l.scrollWidth > l.clientWidth + 1), row: L.every(l => { const y = [...l.querySelectorAll('button')].map(s => s.getBoundingClientRect().top); return Math.max(...y) - Math.min(...y) < 2; }) }; });
  ok(Math.max(...g.h) <= 76 && g.svg <= 24 && g.btn >= 40 && !g.out && g.row, `[${tag}] Merge: each file is one tidy row (rows ${Math.min(...g.h)}–${Math.max(...g.h)} px, icons ${g.svg} px, buttons ${g.btn} px, side by side ${g.row})`);
  if (SHOT) await p.screenshot({ path: `${SHOT}-${tag}-merge.png` });
  const names = () => p.$$eval('.merge-row .mname', x => x.map(e => e.textContent)); const before = await names();
  await hit('.merge-row:nth-child(1) [data-mv="down"]'); await hit('.merge-row:nth-child(3) [data-mv="up"]'); await hit('.merge-row:nth-child(7) [data-mv="del"]'); const after = await names();
  ok(after.length === 6 && after[0] === before[1] && after[1] === before[2] && after[2] === before[0], `[${tag}] Merge: up, down and remove do what they say`);
  await p.click('#sheetClose');
  // ---- split
  await p.setInputFiles('#fileOpen', nine); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 9 && document.querySelector('#busy').hidden); await p.evaluate(() => window.__pdfstudio.Panels.openExport('split')); await p.waitForSelector('[data-split="makes"]'); await p.waitForTimeout(300);
  const t1 = await p.textContent('[data-split="makes"]'); await p.fill('[aria-label="Pages per file"]', '4'); const t2 = await p.textContent('[data-split="makes"]'); await p.fill('[aria-label="Pages per file"]', '1');
  ok(/Makes 9 PDFs: one for each of the 9 pages/.test(t1) && /Makes 3 PDFs of up to 4/.test(t2), `[${tag}] Split says how many files it will make: “${t1}” / “${t2}”`);
  if (SHOT) await p.screenshot({ path: `${SHOT}-${tag}-split.png` });
  const split = async () => { const dl = phone ? null : p.waitForEvent('download'); await p.click('#sec-split .btn.primary'); if (dl) return dl; await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 30000 }); await p.waitForTimeout(250); };
  if (!phone) { const d = await split(); ok(/split\.zip$/.test(d.suggestedFilename()), `[${tag}] Split still downloads one ZIP (${d.suggestedFilename()})`); }
  else {
    await split(); if (SHOT) await p.screenshot({ path: `${SHOT}-${tag}-ready.png` }); const n0 = await count();
    await p.tap('#modalActions button:has-text("Save 9 PDFs")'); await p.waitForTimeout(300); const s = await last();
    ok(await count() === n0 + 1 && s.names.length === 9 && s.names.every(n => /\.pdf$/.test(n)) && s.types.every(t => t === 'application/pdf') && s.sizes.every(z => z > 400), `[${tag}] “Save 9 PDFs” hands over the 9 PDFs themselves (${s.names[0]} … ${s.names[8]})`);
    ok(s.keys.join() === 'files', `[${tag}] …and nothing but the files (${s.keys.join()})`);
    await split(); const n1 = await count(), dl = tag === 'iPhone' ? null : p.waitForEvent('download', { timeout: 8000 }); await p.tap('#modalActions button:has-text("One ZIP")'); await p.waitForTimeout(300);
    if (tag === 'iPhone') { const z = await last(); ok(await count() === n1 + 1 && z.names.join() === 'Notice of assessment-split.zip' && z.keys.join() === 'files', `[${tag}] “One ZIP” hands over the ZIP alone (${z.names.join()}; ${z.keys.join()})`); }
    else { const d = await dl; ok(/split\.zip$/.test(d.suggestedFilename()) && await count() === n1, `[${tag}] “One ZIP” downloads, as Android's share sheet takes no ZIP (${d.suggestedFilename()})`); }
    // ---- an ordinary save
    await p.click('#sheetClose').catch(() => { }); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('[data-act="save-share"]:not([disabled]), .save-status.ok', { timeout: 60000 }); await p.waitForTimeout(400);
    const n2 = await count(); await p.evaluate(() => [...document.querySelectorAll('#sheet .save-actions button')].find(x => /Save|Share/.test(x.textContent) && !/Download/.test(x.textContent))?.click()); await p.waitForTimeout(900); const a = await last();
    ok(await count() === n2 + 1 && a.keys.join() === 'files' && a.names.length === 1 && /\.pdf$/.test(a.names[0]), `[${tag}] Save: only the PDF goes to the share sheet, no text with it (${a.names.join()}; ${a.keys.join()})`);
  }
  // ---- no icon without a size, anywhere
  const big = await p.evaluate(async () => { const { icon } = await import('./js/icons.js?v=' + window.__pdfstudio.version), d = document.createElement('div'); d.style.width = '300px'; d.innerHTML = icon('right'); document.body.append(d); const w = d.firstChild.getBoundingClientRect().width; d.remove(); return w; });
  ok(big === 20, `[${tag}] an icon placed anywhere keeps a normal size (${big} px)`);
  ok(!errs.length, `[${tag}] no page errors ${errs.join(' | ')}`); await c.close();
}
await b.close(); console.log(`\nsharing: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
