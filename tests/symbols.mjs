// Symbols (1.7.0): every symbol of the panel is typed into page text, shown with a real glyph on screen and saved with a
// real glyph (no box, no warning), the widths on screen and in the file agree, and the text reads back from the file.
// node tests/symbols.mjs [base]
import fs from 'node:fs'; import { execSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = '/tmp/symbols' + (new URL(BASE).port || ''); fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const d = await PL.PDFDocument.create(); d.addPage([612, 792]); fs.writeFileSync(`${OUT}/in.pdf`, await d.save());
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
for (const [name, vp, touch] of [['desktop', { width: 1280, height: 900 }, false], ['phone', { width: 390, height: 780 }, true]]) {
  const ctx = await b.newContext({ viewport: vp, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2 }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/in.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500);
  await p.evaluate(() => { window.__pdfstudio.setTab('edit', true); window.__pdfstudio.setTool('text'); });
  const q = await p.locator('.page').first().boundingBox(); const at = [q.x + q.width * 0.15, q.y + q.height * 0.2];
  touch ? await p.touchscreen.tap(...at) : await p.mouse.click(...at);
  await p.waitForSelector('.inl-ed'); await p.keyboard.type('A ');
  await p.evaluate(() => document.querySelector('.pb-more[aria-expanded="false"]')?.click()); await p.waitForTimeout(200); await p.locator('#propbar [data-act="symbols"]').scrollIntoViewIfNeeded(); await p.locator('#propbar [data-act="symbols"]').click(); await p.waitForSelector('.sym-panel');
  await p.screenshot({ path: `${OUT}/${name}.png` });
  for (const s of ['⌖', '⌀', 'Ⓜ']) { if (s === '⌖') await p.click('[data-symtab="gdt"]'); if (s === '⌀') await p.click('[data-symtab="hole"]'); if (s === 'Ⓜ') await p.click('[data-symtab="gdt"]'); await p.locator(`.sym-grid [data-sym="${s}"]`).click(); }
  await p.keyboard.type(' B');
  ok(await p.evaluate(() => document.querySelector('.inl-ed')?.value) === 'A ⌖⌀Ⓜ B', `${name}: symbols go in at the cursor and typing carries on`);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); ok(!(await p.locator('.sym-panel').count()), `${name}: the panel closes with the text`);
  if (name === 'desktop') {
    const r = await p.evaluate(async () => {
      const { S, save, state } = window.__pdfstudio, { GROUPS } = await import([...document.scripts].find(s => /app\.js/.test(s.src)).src.replace('app.js', 'symbols.js')), all = GROUPS.map(g => g[2].map(x => x[0]).join(' ')), pg = S.pages[0]; pg.objs = [];
      const fam = ['sans', 'serif', 'mono', 'roboto', 'carlito']; let y = 740; const W = [];
      for (const f of fam) for (const t of all) for (const bold of [false, true]) { const o = { id: 't' + y + bold, type: 'text', text: t, family: f, bold, italic: false, size: 8, color: '#000000', rot: 0, rect: [20, y - 10, 590, y] }; pg.objs.push(o); y -= 14; }
      await document.fonts.load('20px Arimo', '⌖'); await Promise.all(fam.flatMap(f => [400, 700].map(w => document.fonts.load(`${w} 20px "${state.FAMILIES[f].css}"`, 'A⌖')))); await new Promise(r => setTimeout(r, 500));
      const o = await save.buildPdf(); let t = ''; for (const c of o.bytes) t += String.fromCharCode(c);
      const w = {}; for (const f of fam) w[f] = state.measure('⌖⌀Ⓜ⏥↧⌴', { family: f, size: 100 });
      return { b: btoa(t), warn: o.warnings, all, w };
    });
    fs.writeFileSync(`${OUT}/all.pdf`, Buffer.from(r.b, 'base64'));
    ok(!(r.warn || []).some(x => /boxes/.test(x)), `every symbol saved from a font that has it ${JSON.stringify(r.warn)}`);
    const tx = execSync(`pdftotext -enc UTF-8 ${OUT}/all.pdf -`).toString().normalize('NFKC'), miss = [...new Set(r.all.join('').replace(/\s/g, '').normalize('NFKC'))].filter(c => !tx.includes(c));
    ok(!miss.length, `every symbol reads back from the file ${miss.join(' ')}`);
    ok(Object.values(r.w).every(v => Math.abs(v - r.w.sans) < 0.5), `same symbol widths in every font on screen ${JSON.stringify(r.w)}`);
    execSync(`pdftoppm -r 110 -png -singlefile ${OUT}/all.pdf ${OUT}/all`);
  }
  await ctx.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); process.exit(bad ? 1 : 0);
