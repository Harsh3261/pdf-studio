// Edit text on scanned pages (2.22). node tests/editscan.mjs [base]   Desktop + phone touch.
// A phone-photo-looking scan (invented sentences, tests/ocr-pages.py) as a photo page and as an image-only PDF file:
// Edit text offers "Read the text on this page to edit it" → the page is read (OCR) → each line becomes tappable →
// tapping a line says it is scanned text and its size, opens it with the line's own words, retyped size fitted to
// its width, colour sampled from the scan → typed change → saved PDF: the new line is real text exactly once, the
// old line's words are gone from the invisible text layer, the other lines are still searchable, the cover matches
// the paper, the file is clean. Undo removes the edit.
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/editscan'; fs.mkdirSync(OUT, { recursive: true });
execFileSync('python3', [new URL('./ocr-pages.py', import.meta.url).pathname, OUT]);
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
{ // the same scan as an image-only PDF file
  const doc = await PL.PDFDocument.create(), img = await doc.embedJpg(fs.readFileSync(`${OUT}/photo.jpg`)), p = doc.addPage([612, 792]);
  p.drawImage(img, { x: 0, y: 0, width: 612, height: 792 }); fs.writeFileSync(`${OUT}/scanned.pdf`, await doc.save());
}
const OLD = 'Thread plug gauge M12 showed slight wear on the go end.', NEW = 'Thread plug gauge M16 passed with no wear.';

async function run(mobile, how) {
  const tag = `${mobile ? '[phone touch]' : '[desktop]'} ${how}:`;
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 15000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); };
  const pick = async (tab, tool) => {
    await p.click(`.tab[data-tab="${tab}"]`);
    if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
    else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
    await p.waitForTimeout(300);
  };
  await p.goto(BASE); await p.waitForSelector('.tile');
  if (how === 'photo page') { await p.setInputFiles('#fileImages', [`${OUT}/photo.jpg`]); await tap('#sheet .btn.primary:has-text("Create PDF")'); }
  else await p.setInputFiles('#fileOpen', `${OUT}/scanned.pdf`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
  await pick('edit', 'edittext');
  await p.waitForSelector('[data-act="edit-scan-ocr"]', { timeout: 10000 });
  ok(/Read the text on this page/.test(await p.textContent('[data-act="edit-scan-ocr"]')), `${tag} Edit text on a picture page offers to read it first`);
  await tap('[data-act="edit-scan-ocr"]');
  await p.waitForSelector('#sheet [data-act="ocr-run"], #sheet .ocr-result', { timeout: 15000 });
  if (!(await p.$('#sheet .ocr-result')) && await p.isVisible('#sheet [data-act="ocr-run"]')) await tap('#sheet [data-act="ocr-run"]');
  await p.waitForSelector('#sheet .ocr-result', { timeout: 120000 });
  await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(600);
  if (!(await p.evaluate(() => window.__pdfstudio.V.textEditMode))) await pick('edit', 'edittext');
  await p.waitForSelector('.tbox', { timeout: 10000 });
  const nBoxes = await p.$$eval('.tbox', bs => bs.length);
  ok(nBoxes >= 6, `${tag} after reading, the page's lines can be tapped (${nBoxes} lines)`);
  // tap the "Thread plug gauge" line
  const at = await p.evaluate(() => { const { S, V, state } = window.__pdfstudio; const e = S.pages[0], L = state.ocrLines(e).find(l => /plug gauge/.test(l.str)); const pv = V.views.get(e.key); const [x0, y0, x1, y1] = pv.vpRect(L.rect); const r = pv.el.getBoundingClientRect(); pv.el.scrollIntoView(); return { L: { str: L.str, size: L.size }, x: (x0 + x1) / 2, y: (y0 + y1) / 2 }; });
  const pt = await p.evaluate(({ x, y }) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const r = pv.el.getBoundingClientRect(); return [r.left + x, r.top + y]; }, at);
  if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
  await p.waitForFunction(() => /Scanned text, about/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 }).catch(() => { }); // (the line's look is measured first)
  await p.waitForTimeout(500);
  const o = await p.evaluate(() => { const x = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit'); return x && { orig: x.orig, kind: x.srcFont.kind, note: x.srcFont.note, size: x.size, color: x.color, cover: x.coverColor, family: x.family }; });
  const toast = await p.textContent('#toast');
  ok(o && o.kind === 'scan' && /plug gauge/.test(o.orig) && /Scanned text, about \d+ pt/.test(toast), `${tag} tapping a scanned line opens it: “${o?.orig}” – “${toast.slice(0, 80)}…”`);
  // retyped size fitted to the original width (DejaVu Sans 46 px at 200 dpi ≈ 16.6 pt drawn)
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
  ok(o.size > 15 && o.size < 20 && lum(o.cover) > 180 && lum(o.color) < 110, `${tag} size ${o.size} pt from the letters' height and width (drawn at 16.6 pt in a wider font); cover ${o.cover} (paper), ink ${o.color}`);
  // type the change
  await p.waitForSelector('.inl-ed'); await p.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A'); await p.keyboard.type(NEW);
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  const t = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit')?.text);
  ok(t === NEW, `${tag} the line now reads “${t}”`);
  // save
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const f = `${OUT}/edited-${mobile ? 't' : 'd'}-${how.replace(/\W+/g, '')}.pdf`; await d.saveAs(f); await p.keyboard.press('Escape');
  const txt = sh('pdftotext', [f, '-']).stdout.replace(/\s+/g, ' ');
  const count = (s) => txt.split(s).length - 1;
  ok(count('M16 passed with no wear.') === 1 && count('slight wear') === 0 && count('M12') === 0, `${tag} saved: the new line is real text once; the old line's words are gone from the text layer`);
  ok(/All seven micrometers passed the morning check\./.test(txt) && /Surface plate flatness/.test(txt), `${tag} saved: the other lines stay searchable`);
  // the app's own search reads the page as it is now (2.23): new words found, the old line's words not
  const find = async (q) => { await p.evaluate(() => window.__pdfstudio.Panels.action('search')); await p.waitForSelector('#srchStatus', { state: 'attached' }); await p.fill('#sheet input[type=search]', q); await p.press('#sheet input[type=search]', 'Enter'); await p.waitForFunction(() => !/Searching/.test(document.querySelector('#srchStatus').textContent) && document.querySelector('#srchStatus').textContent, null, { timeout: 15000 }); const r = await p.textContent('#srchStatus'); await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('#sheetClose')?.click()); await p.waitForTimeout(150); return r; };
  const sNew = await find('M16 passed'), sOld = await find('slight wear'), sOther = await find('micrometers');
  ok(/^1 (of 1 )?match/.test(sNew) && /^No matches$/.test(sOld) && /^1 (of 1 )?match/.test(sOther), `${tag} in-app search after the edit: new text “${sNew}”, old text “${sOld}”, untouched line “${sOther}”`);
  const chk = sh('qpdf', ['--check', f]).stdout, rend = sh('pdftoppm', ['-r', '30', '-png', f, `${OUT}/r`]);
  ok(/No syntax or stream encoding errors/.test(chk) && !(rend.stderr || '').trim(), `${tag} saved file is clean${/No syntax/.test(chk) ? '' : ' – qpdf: ' + String(chk).slice(0, 200)}${(rend.stderr || '').trim() ? ' – ' + rend.stderr.slice(0, 200) : ''}`);
  await p.click('#btnUndo'); await p.waitForTimeout(300); await p.click('#btnUndo'); await p.waitForTimeout(300);
  const left = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').length);
  ok(left === 0, `${tag} Undo takes the edit off`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false, 'photo page'); await run(false, 'scanned PDF'); await run(true, 'photo page');
console.log(`\neditscan: ${results.filter(Boolean).length}/${results.length} passed`);
