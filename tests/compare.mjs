// Compare versions (2.17). node tests/compare.mjs [base]   Desktop + phone touch.
// Two revisions of an invented 3-page quality plan: the newer one changes words (Rev A→B, 12→15, tenth→fifth), adds
// words at a line end, inserts a whole page, deletes a sentence and moves a drawn box. Checks: the change list is
// exactly those six changes; pages pair correctly around the inserted page; the overlay is red where only the old box
// is, blue where only the new one is, grey where both are; changed words are boxed; navigation and the list jump to
// pages; the report PDF lists everything with an overlay per changed page; "Add as comments" puts highlights / a note
// on the right pages of this PDF, they save as real annotations and Undo takes them off; reversed roles (this PDF is
// the older one); identical files say "No differences"; a password-protected and a non-PDF file are refused.
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/compare'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });

async function makePdf(pages, file) {
  const doc = await PL.PDFDocument.create(), F = await doc.embedFont(PL.StandardFonts.Helvetica), FB = await doc.embedFont(PL.StandardFonts.HelveticaBold);
  for (const pg of pages) {
    const p = doc.addPage([612, 792]); let y = 720;
    pg.lines.forEach((t, i) => { p.drawText(t, { x: 72, y, size: i === 0 ? 18 : 12, font: i === 0 ? FB : F }); y -= i === 0 ? 34 : 22; });
    if (pg.box) p.drawRectangle({ x: pg.box[0], y: pg.box[1], width: 80, height: 50, color: PL.rgb(0.25, 0.25, 0.25) });
  }
  fs.writeFileSync(file, await doc.save());
}
const P3 = { lines: ['Section 3 Packaging', 'Wrap each part in VCI paper.'] };
await makePdf([
  { lines: ['Quality Plan Rev A', 'The bore diameter shall be 12 mm with a tolerance of 0.05 mm.', 'Inspect every tenth part using the CMM.', 'Record results in the inspection log.'], box: [400, 380] },
  { lines: ['Section 2 Materials', 'Use steel grade 4140 for all rods.', 'This sentence will be removed in the next revision.', 'Plating thickness 8 to 12 microns.'] }, P3], `${OUT}/old.pdf`);
await makePdf([
  { lines: ['Quality Plan Rev B', 'The bore diameter shall be 15 mm with a tolerance of 0.05 mm.', 'Inspect every fifth part using the CMM and a bore gauge.', 'Record results in the inspection log.'], box: [420, 400] },
  { lines: ['Section 1A Safety', 'Wear safety glasses at all times.'] },
  { lines: ['Section 2 Materials', 'Use steel grade 4140 for all rods.', 'Plating thickness 8 to 12 microns.'] }, P3], `${OUT}/new.pdf`);
execFileSync('qpdf', ['--encrypt', 'open-pw', 'own-pw', '256', '--', `${OUT}/old.pdf`, `${OUT}/locked.pdf`]);
fs.writeFileSync(`${OUT}/notes.txt`, 'not a pdf');
// re-flowed paragraphs: one word added and one hyphenated at a line end – only that word may be reported
async function makeFlow(words, file, width) {
  const doc = await PL.PDFDocument.create(), F = await doc.embedFont(PL.StandardFonts.TimesRoman);
  let p = doc.addPage([612, 792]), y = 740, line = '';
  const flush = () => { p.drawText(line, { x: 72, y, size: 11, font: F }); y -= 15; line = ''; if (y < 60) { p = doc.addPage([612, 792]); y = 740; } };
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (F.widthOfTextAtSize(t, 11) > width && line) {
      // hyphenate long words at the line end when they would leave a big gap
      let k = w.length - 3; while (k >= 3 && F.widthOfTextAtSize(line + ' ' + w.slice(0, k) + '-', 11) > width) k--;
      if (w.length > 9 && k >= 3) { line += ' ' + w.slice(0, k) + '-'; flush(); line = w.slice(k); continue; }
      flush(); line = w;
    } else line = t;
  }
  if (line) flush();
  fs.writeFileSync(file, await doc.save());
}
const VOCAB = 'gauge bore piston rod seal cylinder plating inspection tolerance diameter surface finish thread pitch measurement calibration supplier deviation approval drawing revision material hardness nitriding chrome nickel zinc anodizing'.split(' ');
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const base = Array.from({ length: 2600 }, (_, i) => (i % 23 === 0 ? 'measurementsystemanalysis' : VOCAB[Math.floor(rnd() * VOCAB.length)]) + (i % 13 === 12 ? '.' : ''));
const edited = [...base.slice(0, 700), 'very', ...base.slice(700)];
await makeFlow(base, `${OUT}/flow-old.pdf`, 460); await makeFlow(edited, `${OUT}/flow-new.pdf`, 455);
const WANT = ['Changed “A” to “B”', 'Changed “12” to “15”', 'Changed “tenth” to “fifth”', 'Changed “CMM.” to “CMM and a bore gauge.”', 'Added “Section 1A Safety Wear safety glasses at all times.”', 'Deleted “This sentence will be removed in the next revision.”'];

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); if (mobile) await e.tap(); else await e.click(); };
  const pick = async (tab, tool) => {
    await p.click(`.tab[data-tab="${tab}"]`);
    if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
    else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
  };
  const open = async (f) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0); await p.waitForTimeout(500); };
  // Compare → choose role → choose file (the window compares straight away)
  const compareWith = async (file, role = 'old') => {
    await pick('view', '@compare');
    await p.waitForSelector('#modal:not([hidden]) .cmp-pick');
    if (role === 'new') await tap('#modal .cmp-pick [data-v="new"]');
    await p.setInputFiles('#modal .cmp-pick input[type=file]', file);
  };
  const waitResults = () => p.waitForSelector('#cmp .cmp-body', { timeout: 60000 });
  await open(`${OUT}/new.pdf`);
  await compareWith(`${OUT}/old.pdf`); await waitResults();
  const sum = await p.textContent('#cmp [data-cmp="summary"]');
  ok(/^6 text changes \(4 changed, 1 added, 1 deleted\) · 1 page added/.test(sum), `${tag} summary: “${sum}”`);
  const items = await p.$$eval('#cmp .cmp-item', bs => bs.map(b => b.textContent));
  ok(WANT.every(w => items.includes(w)) && items.filter(t => !/^(Page added|Drawing)/.test(t)).length === 6, `${tag} the six changes are listed:\n    ${items.join('\n    ')}`);
  const R = await p.evaluate(async () => { const R = (await window.__pdfstudio.loadCompare()).current(); return { pairs: R.pairs.map(p => [p.a, p.b]), vis0: R.pairs[0].visual, names: R.names, cur: R.cur }; });
  ok(JSON.stringify(R.pairs) === '[[0,0],[null,1],[1,2],[2,3]]', `${tag} pages paired around the inserted page: ${JSON.stringify(R.pairs)}`);
  // old box x 400–480 / y 380–430 pt, new box x 420–500 / y 400–450 → a visual area round both
  const boxF = [400 / 612, (792 - 450) / 792, 500 / 612, (792 - 380) / 792];
  ok(R.vis0.some(v => v[0] <= boxF[0] + 0.02 && v[2] >= boxF[2] - 0.02 && v[1] <= boxF[1] + 0.02 && v[3] >= boxF[3] - 0.02), `${tag} the moved box is found as a changed area (${JSON.stringify(R.vis0.map(v => v.map(x => +x.toFixed(2))))})`);
  ok(/^Page 1/.test(await p.textContent('#cmp .cmp-page')), `${tag} opens on the first changed page: ${await p.textContent('#cmp .cmp-page')}`);
  await p.waitForFunction(() => document.querySelector('#cmp .cmp-canvas').width > 0 && document.querySelectorAll('#cmp .cmp-mark').length > 0);
  const px = await p.evaluate(() => {
    const c = document.querySelector('#cmp .cmp-canvas'), g = c.getContext('2d'), s = c.width / 612;
    const at = (x, y) => [...g.getImageData(Math.round(x * s), Math.round((792 - y) * s), 1, 1).data].slice(0, 3);
    return { onlyOld: at(405, 385), onlyNew: at(495, 445), both: at(450, 415), paper: at(300, 200) };
  });
  const isRed = ([r, g, b]) => r > 180 && g < 90 && b < 90, isBlue = ([r, g, b]) => b > 180 && r < 90 && g < 140, isGrey = ([r, g, b]) => Math.abs(r - g) < 8 && Math.abs(g - b) < 8 && r < 200 && r > 60;
  ok(isRed(px.onlyOld) && isBlue(px.onlyNew) && isGrey(px.both) && px.paper.every(v => v > 250), `${tag} overlay colours: only-old ${px.onlyOld} red, only-new ${px.onlyNew} blue, both ${px.both} grey, paper ${px.paper}`);
  const mk = await p.$$eval('#cmp .cmp-mark', ms => ({ old: ms.filter(m => m.classList.contains('old') && !m.classList.contains('caret')).length, nw: ms.filter(m => m.classList.contains('new') && !m.classList.contains('caret')).length, vis: ms.filter(m => m.classList.contains('vis')).length }));
  ok(mk.old >= 4 && mk.nw >= 8 && mk.vis >= 1, `${tag} changed words boxed (older ${mk.old}, newer ${mk.nw}) and the changed area marked (${mk.vis})`);
  // older / newer views
  await tap('#cmp [data-mode="old"]'); await p.waitForTimeout(500);
  const oldView = await p.evaluate(() => { const c = document.querySelector('#cmp .cmp-canvas'), g = c.getContext('2d'), s = c.width / 612; const at = (x, y) => [...g.getImageData(Math.round(x * s), Math.round((792 - y) * s), 1, 1).data].slice(0, 3); return { box: at(405, 385), newOnly: at(495, 445), marksNew: document.querySelectorAll('#cmp .cmp-mark.new:not(.caret)').length }; });
  ok(oldView.box.every(v => v < 90) && oldView.newOnly.every(v => v > 240) && oldView.marksNew === 0, `${tag} "Older" shows the old page as it was (${oldView.box} / ${oldView.newOnly})`);
  await tap('#cmp [data-mode="overlay"]');
  // navigation
  await tap('#cmp [data-act="cmp-next"]'); await p.waitForTimeout(500);
  const l2 = await p.textContent('#cmp .cmp-page');
  ok(/^Newer page 2 \(added\)/.test(l2), `${tag} › goes to the added page: ${l2}`);
  await tap('#cmp .cmp-item.deleted'); await p.waitForTimeout(700);
  const l3 = await p.textContent('#cmp .cmp-page'), caret = await p.$$eval('#cmp .cmp-mark.old', ms => ms.length);
  ok(/^Page 3 \(older page 2\)/.test(l3) && caret >= 1, `${tag} tapping “Deleted …” jumps to ${l3} and marks the removed words`);
  // report
  // (a phone with sharing shows Save to Files / Download first; otherwise it downloads straight away)
  const dlP = p.waitForEvent('download', { timeout: 60000 });
  await tap('#cmp [data-act="cmp-report"]');
  const first = await Promise.race([dlP.then(() => 'dl'), p.waitForSelector('#modal:not([hidden]) #modalActions button:has-text("Download"), #sheet[data-kind="file-save"] [data-act="save-download"]', { timeout: 60000 }).then(() => 'modal')]);
  if (first === 'modal') await p.click((await p.isVisible('#sheet[data-kind="file-save"] [data-act="save-download"]')) ? '#sheet[data-kind="file-save"] [data-act="save-download"]' : '#modalActions button:has-text("Download")');
  const dl = await dlP;
  const rep = `${OUT}/report-${mobile ? 't' : 'd'}.pdf`; await dl.saveAs(rep);
  ok(dl.suggestedFilename() === 'new - comparison.pdf', `${tag} report file name: ${dl.suggestedFilename()}`);
  const rt = sh('pdftotext', ['-layout', rep, '-']).stdout.replace(/\s+/g, ' '), rinfo = sh('pdfinfo', [rep]).stdout, rimg = sh('pdfimages', ['-list', rep]).stdout.split('\n').slice(2).filter(Boolean).length;
  ok(/Comparison report/.test(rt) && /Older version: old\.pdf \(3 pages\)/.test(rt) && /Newer version: new\.pdf \(4 pages\)/.test(rt) && WANT.every(w => rt.includes(w)) && /Newer page 2 \(added\)/.test(rt), `${tag} report text lists the files, summary and every change`);
  ok(/Pages:\s+4/.test(rinfo) && rimg === 3 && /No syntax or stream encoding errors/.test(sh('qpdf', ['--check', rep]).stdout) && !(sh('pdftoppm', ['-r', '30', '-png', rep, `${OUT}/rep`]).stderr || '').trim(), `${tag} report: 4 pages (summary + one overlay per changed page, ${rimg} pictures), clean`);
  // (2.39.8: the report is offered in the Save sheet, over the comparison; it stays open until closed)
  ok(await p.isVisible('#sheet[data-kind="file-save"]'), `${tag} the report's Save sheet shows over the comparison`);
  await p.click('#sheetClose'); await p.waitForTimeout(200);
  // add as comments to this (newer) PDF, save, undo
  await tap('#cmp [data-act="cmp-mark"]'); await p.waitForTimeout(300);
  const objs = await p.evaluate(() => window.__pdfstudio.S.pages.map(e => e.objs.filter(o => o.compare).map(o => o.type + ':' + (o.selText || o.text))));
  ok(objs[0].length === 4 && objs[0].includes('markup:Changed – was “12”') && objs[1].length === 1 && objs[2].some(t => /^note:Deleted here: “This sentence will be removed in the next revision\.”/.test(t)) && !objs[3].length, `${tag} comments added on the right pages: ${JSON.stringify(objs)}`);
  await tap('#cmp [data-act="cmp-close"]');
  ok(!(await p.$('#cmp')), `${tag} Close leaves Compare`);
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [d2] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const sv = `${OUT}/marked-${mobile ? 't' : 'd'}.pdf`; await d2.saveAs(sv);
  const ann = JSON.parse(execFileSync('python3', ['-c', `
import json, sys
from pypdf import PdfReader
r = PdfReader(sys.argv[1]); out = []
for i, pg in enumerate(r.pages):
    for a in pg.get('/Annots') or []:
        a = a.get_object(); out.append([i, str(a['/Subtype']), str(a.get('/Contents', ''))])
print(json.dumps(out))`, sv]).toString());
  ok(ann.filter(a => a[1] === '/Highlight').length === 5 && ann.some(a => a[0] === 2 && a[1] === '/Text' && /^Deleted here/.test(a[2])) && ann.some(a => a[0] === 0 && a[2] === 'Changed – was “tenth”'), `${tag} saved as real annotations (5 highlights, 1 note): ${JSON.stringify(ann.map(a => a.slice(0, 2)))}`);
  await p.keyboard.press(mobile ? 'Escape' : 'Escape');
  await p.evaluate(() => document.querySelector('#btnUndo')?.click()); await p.waitForTimeout(300);
  const left = await p.evaluate(() => window.__pdfstudio.S.pages.reduce((n, e) => n + e.objs.filter(o => o.compare).length, 0));
  ok(left === 0, `${tag} Undo takes all the comparison comments off (${left} left)`);

  // reversed: this PDF is the older one, the chosen file the newer
  await open(`${OUT}/old.pdf`);
  await compareWith(`${OUT}/new.pdf`, 'new'); await waitResults();
  const sum2 = await p.textContent('#cmp [data-cmp="summary"]'), names = await p.textContent('#cmp .cmp-files');
  ok(sum2 === sum && /^Older: old\.pdf \(3 p\) → Newer: new\.pdf \(4 p\)$/.test(names), `${tag} reversed roles give the same result (${names})`);
  await tap('#cmp [data-act="cmp-mark"]'); await p.waitForTimeout(300);
  const objs2 = await p.evaluate(() => window.__pdfstudio.S.pages.map(e => e.objs.filter(o => o.compare).map(o => o.type + ':' + (o.selText || o.text))));
  ok(objs2[0].includes('markup:Changed – now “15”') && objs2[1].includes('markup:Deleted in the newer version') && objs2[0].length === 4 && objs2.flat().some(t => /^note:Added here in the newer version: “Section 1A Safety/.test(t)), `${tag} on the older PDF the comments say what the newer one has: ${JSON.stringify(objs2)}`);
  await tap('#cmp [data-act="cmp-close"]');
  await p.evaluate(() => document.querySelector('#btnUndo')?.click()); await p.waitForTimeout(200); // (the comments would be a difference)
  // identical files
  await compareWith(`${OUT}/old.pdf`); await waitResults();
  const same = await p.textContent('#cmp [data-cmp="summary"]'), sameItems = await p.textContent('#cmp .cmp-list');
  ok(/^No differences found/.test(same) && /No differences/.test(sameItems), `${tag} identical files: “${same}”`);
  await tap('#cmp [data-act="cmp-close"]');
  // refused files say why
  await compareWith(`${OUT}/locked.pdf`);
  await p.waitForFunction(() => /password-protected/.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 30000 }).catch(() => { });
  ok(/password-protected/.test(await p.textContent('#toast')) && !(await p.$('#cmp')), `${tag} a password-protected file: “${(await p.textContent('#toast')).slice(0, 110)}…”`);
  await p.waitForTimeout(300);
  await compareWith(`${OUT}/notes.txt`);
  await p.waitForFunction(() => /isn’t a PDF/.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 10000 }).catch(() => { });
  ok(/notes\.txt isn’t a PDF/.test(await p.textContent('#toast')), `${tag} a non-PDF file: “${await p.textContent('#toast')}”`);
  // long re-flowed text: 1 word added among ~2,600; lines and hyphenation differ throughout
  await open(`${OUT}/flow-new.pdf`);
  const t0 = Date.now(); await compareWith(`${OUT}/flow-old.pdf`); await waitResults(); const secs = (Date.now() - t0) / 1000;
  const fl = await p.$$eval('#cmp .cmp-item', bs => bs.map(b => b.textContent)), fsum = await p.textContent('#cmp [data-cmp="summary"]');
  ok(fl.length === 1 && fl[0] === 'Added “very”' && /^1 text change \(1 added\)$/.test(fsum), `${tag} re-flowed ${await p.evaluate(async () => (await window.__pdfstudio.loadCompare()).current().pa.numPages)}-page text, hyphenated words: only “very” reported (${fl.join(' | ')}; ${fsum}) in ${secs.toFixed(1)} s`);
  await tap('#cmp [data-act="cmp-close"]');
  // Cancel without a file changes nothing
  await pick('view', '@compare'); await p.waitForSelector('#modal:not([hidden]) .cmp-pick'); await tap('#modalActions button:has-text("Cancel")');
  ok(await p.isHidden('#modal') && !(await p.$('#cmp')), `${tag} Cancel closes the window`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\ncompare: ${results.filter(Boolean).length}/${results.length} passed`);
