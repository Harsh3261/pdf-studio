// Header & footer, Bates numbers, Watermark (2.18). node tests/marks.mjs [base]   Desktop + phone touch.
// On a 4-page PDF: "Page X of Y" on every page, then pages 2–4 only, numbered from 1; header with the file name and
// date; Bates numbers with prefix, first number and digits; the numbers follow the pages when they are reordered;
// a rotated page and a cropped page get their footer at the bottom of the page as shown, upright; Watermark behind
// the page (the page's own dark box stays dark over it) and on top (it tints the box), at 45°, fitted to the page;
// everything is written into the saved PDF (text extractable, at the right place); closing without Apply restores
// the previous settings; Undo / Redo / Remove.
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/marks'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
{
  const doc = await PL.PDFDocument.create(), F = await doc.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 0; i < 4; i++) {
    const p = doc.addPage([612, 792]);
    p.drawText(`Body text of sheet ${String.fromCharCode(65 + i)}`, { x: 72, y: 700, size: 14, font: F });
    p.drawRectangle({ x: 256, y: 346, width: 100, height: 100, color: PL.rgb(0.2, 0.2, 0.2) }); // dark box in the middle
  }
  fs.writeFileSync(`${OUT}/four.pdf`, await doc.save());
}
// words of a saved page with their boxes (pdftotext -bbox, in the page as shown)
const words = (file, page) => {
  const x = sh('pdftotext', ['-f', String(page), '-l', String(page), '-bbox', file, '-']).stdout;
  const pg = /<page width="([\d.]+)" height="([\d.]+)"/.exec(x);
  return { W: +pg[1], H: +pg[2], w: [...x.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ t: m[5], x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4] })) };
};
const lineAt = (W, test) => W.w.filter(test).map(w => w.t).join(' ');

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); };
  const pick = async (tab, tool) => {
    await p.click(`.tab[data-tab="${tab}"]`);
    if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
    else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
    await p.waitForTimeout(200);
  };
  const fill = async (sel, v) => { await p.fill(sel, String(v)); await p.dispatchEvent(sel, 'input'); };
  const screenMarks = () => p.evaluate(() => window.__pdfstudio.S.pages.map(e => { const pv = window.__pdfstudio.V.views.get(e.key); return pv ? [...pv.g.querySelectorAll('.pagemarks text')].map(t => t.textContent).filter(Boolean).join(' | ') : null; }));
  const save = async (name) => {
    await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
    const f = `${OUT}/${name}-${mobile ? 't' : 'd'}.pdf`; await d.saveAs(f); await p.keyboard.press('Escape'); await p.waitForTimeout(200); return f;
  };
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/four.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 4); await p.waitForTimeout(500);
  // scroll through so every page has its overlay
  const seeAll = async () => { for (let i = 0; i < 4; i++) { await p.evaluate((i) => { const { S, V } = window.__pdfstudio; V.views.get(S.pages[i].key).el.scrollIntoView(); }, i); await p.waitForTimeout(150); } };

  // 1) Page X of Y, all pages
  await pick('pages', '@headfoot');
  await p.waitForSelector('#sheet[data-kind="marks-hf"]');
  await tap('#sheet .pm-presets button:has-text("Page X of Y")');
  await tap('#sheet [data-act="pm-apply-hf"]'); await seeAll();
  let sm = await screenMarks();
  ok(sm.join(' / ') === 'Page 1 of 4 / Page 2 of 4 / Page 3 of 4 / Page 4 of 4', `${tag} Page X of Y on screen: ${sm.join(' / ')}`);
  // 2) pages 2–4, numbered from 1; header left = file name, right = date; Bates bottom right
  await pick('pages', '@headfoot');
  await fill('#sheet input[aria-label="From page"]', 2);
  await fill('#sheet [data-slot="hl"]', 'File: {file}'); await fill('#sheet [data-slot="hr"]', '{date}');
  await fill('#sheet [data-slot="fr"]', '{bates}');
  await p.waitForSelector('#sheet .pm-bates:not([hidden])');
  await fill('#sheet .pm-bates input[aria-label="Prefix"]', 'HD-'); await fill('#sheet .pm-bates input[aria-label="First number"]', 100); await fill('#sheet .pm-bates input[aria-label="Digits"]', 5);
  await tap('#sheet [data-act="pm-apply-hf"]'); await seeAll();
  const today = await p.evaluate(() => window.__pdfstudio.S.marks.hf.date);
  sm = await screenMarks();
  ok(sm[0] === '' && sm[1] === `File: four | ${today} | Page 1 of 3 | HD-00100` && sm[3] === `File: four | ${today} | Page 3 of 3 | HD-00102`, `${tag} pages 2–4 numbered from 1, header file + date, Bates HD-00100…: ${JSON.stringify(sm)}`);
  // 3) numbers follow the pages: move the last page to the front
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages.unshift(S.pages.pop()); window.__pdfstudio.state.emit('all'); });
  await p.waitForTimeout(400); await seeAll();
  sm = await screenMarks();
  ok(sm[0] === '' && /Page 1 of 3 \| HD-00100$/.test(sm[1]) && /Page 3 of 3 \| HD-00102$/.test(sm[3]), `${tag} after moving a page the numbers follow the order: ${JSON.stringify(sm.map(s => s.split(' | ').slice(-2).join(' ')))}`);
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages.push(S.pages.shift()); window.__pdfstudio.state.emit('all'); });
  // 4) rotate page 2 (shown sideways) and crop page 3
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[1].rot = 90; S.pages[2].crop = [100, 200, 512, 700]; window.__pdfstudio.state.emit('all'); });
  await p.waitForTimeout(600);
  // 5) watermark behind
  await pick('pages', '@watermark'); await p.waitForSelector('#sheet[data-kind="marks-wm"]');
  await tap('#sheet [data-wm="DRAFT"]');
  await tap('#sheet [data-act="pm-apply-wm"]'); await seeAll();
  const wmScreen = await p.evaluate(() => [...document.querySelectorAll('.pagemarks .wm text')].map(t => t.textContent));
  ok(wmScreen.length === 4 && wmScreen.every(t => t === 'DRAFT'), `${tag} watermark on every page on screen (${wmScreen.length})`);
  const f1 = await save('behind');
  // text in the saved file, at the right places
  const w2 = words(f1, 2), w3 = words(f1, 3), w4 = words(f1, 4), w1 = words(f1, 1);
  const foot = (W) => lineAt(W, w => w.y0 > W.H * 0.9), head = (W) => lineAt(W, w => w.y1 < W.H * 0.1);
  ok(!/Page/.test(foot(w1)) && foot(w4) === 'Page 3 of 3 HD-00102' && head(w4) === `File: four ${today}`, `${tag} saved: page 1 none, page 4 header “${head(w4)}”, footer “${foot(w4)}”`);
  const pageNo = w4.w.find(w => w.t === 'Page'), bates = w4.w.find(w => w.t === 'HD-00102');
  ok(Math.abs((pageNo.x0 + w4.w.find(w => w.t === '3' && w.y0 > 700 && w.x0 > pageNo.x0 + 20).x1) / 2 - 306) < 12 && 612 - bates.x1 > 30 && 612 - bates.x1 < 42 && 792 - bates.y1 > 28 && 792 - bates.y1 < 44, `${tag} saved: “Page 3 of 3” centred, Bates at the right margin (${(612 - bates.x1).toFixed(1)} pt from the edge, ${(792 - bates.y1).toFixed(1)} pt from the bottom)`);
  // (pdftotext gives the sideways page's words as shown but its size unturned: shown it is 792 × 612)
  Object.assign(w2, { W: 792, H: 612 });
  ok(w2.w.some(w => w.x1 > 700) && foot(w2) === 'Page 1 of 3 HD-00100' && (() => { const f = w2.w.filter(w => w.y0 > w2.H * 0.9).sort((a, b) => a.x0 - b.x0); return f.every(w => Math.abs(w.y0 - f[0].y0) < 1 && Math.abs(w.y1 - f[0].y1) < 1); })(), `${tag} saved: the sideways page has its footer along the bottom of the page as shown, upright (“${foot(w2)}”)`);
  ok(w3.W === 412 && w3.H === 500 && foot(w3) === 'Page 2 of 3 HD-00101' && w3.w.some(w => w.t === 'HD-00101' && 412 - w.x1 > 30 && 412 - w.x1 < 42), `${tag} saved: the cropped page (412×500) has its footer inside the crop`);
  // (letters at 45° come out one by one from pdftotext; pypdf joins them)
  const wmTxt = JSON.parse(execFileSync('python3', ['-c', `import sys, json; from pypdf import PdfReader; print(json.dumps(['DRAFT' in p.extract_text().replace(' ', '').replace('\\n', '') for p in PdfReader(sys.argv[1]).pages]))`, f1]).toString());
  ok(wmTxt.length === 4 && wmTxt.every(Boolean), `${tag} saved: the watermark text is in all 4 pages ${JSON.stringify(wmTxt)}`);
  // behind: the dark box stays dark over the watermark; the paper around it is tinted red
  sh('pdftoppm', ['-r', '36', '-f', '1', '-l', '1', '-png', f1, `${OUT}/b-${mobile ? 't' : 'd'}`]);
  const px = (png, x, y) => JSON.parse(execFileSync('python3', ['-c', `import sys,json; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB'); print(json.dumps(im.getpixel((int(float(sys.argv[2])*im.width/612), int(float(sys.argv[3])*im.height/792)))))`, png, String(x), String(y)]).toString());
  const bpng = fs.readdirSync(OUT).find(f => f.startsWith(`b-${mobile ? 't' : 'd'}`) && f.endsWith('.png'));
  const boxB = px(`${OUT}/${bpng}`, 306, 396);
  // 6) switch to on top (Update) → the box is tinted
  await pick('pages', '@watermark');
  await tap('#sheet button:has-text("On top")'); await tap('#sheet [data-act="pm-apply-wm"]');
  const f2 = await save('ontop');
  sh('pdftoppm', ['-r', '36', '-f', '1', '-l', '1', '-png', f2, `${OUT}/t-${mobile ? 't' : 'd'}`]);
  const tpng = fs.readdirSync(OUT).find(f => f.startsWith(`t-${mobile ? 't' : 'd'}`) && f.endsWith('.png'));
  const boxT = px(`${OUT}/${tpng}`, 306, 396);
  ok(boxB.every(v => v < 70) && boxT[0] > boxT[1] + 15, `${tag} behind: the page's box stays dark ${JSON.stringify(boxB)}; on top: tinted ${JSON.stringify(boxT)}`);
  ok(/No syntax or stream encoding errors/.test(sh('qpdf', ['--check', f1]).stdout) && /No syntax or stream encoding errors/.test(sh('qpdf', ['--check', f2]).stdout) && !(sh('pdftoppm', ['-r', '20', '-png', f1, `${OUT}/z`]).stderr || '').trim(), `${tag} both files clean`);
  // Print (Export → Print): the PDF as it will be saved goes to the browser's print dialog
  // (headless Chrome cannot show a print dialog – a real print() on the PDF frame crashes it – so the frame's print is
  // counted instead; the dialog itself is checked by hand on a device)
  await p.evaluate(() => { window.__printCalls = 0; const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow'); Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { configurable: true, get() { return this.dataset.print ? { focus() { }, print() { window.__printCalls++; } } : d.get.call(this); } }); });
  await pick('export', '@print');
  const pr = await p.waitForSelector('iframe[data-print]', { state: 'attached', timeout: 30000 }).then(() => p.evaluate(async () => { const f = document.querySelector('iframe[data-print]'); const b = new Uint8Array(await (await fetch(f.src)).arrayBuffer()); return { src: f.src.slice(0, 5), head: String.fromCharCode(...b.slice(0, 5)), n: b.length }; })).catch(e => ({ err: e.message }));
  await p.waitForFunction(() => window.__printCalls > 0, null, { timeout: 15000 }).catch(() => { });
  pr.calls = await p.evaluate(() => window.__printCalls);
  ok(pr.src === 'blob:' && pr.head === '%PDF-' && pr.n > 2000 && pr.calls === 1, `${tag} Print hands the built PDF to the print dialog (${JSON.stringify(pr)})`);
  // 7) closing without Apply restores; Undo / Redo; Remove
  await pick('pages', '@watermark'); await fill('#sheet input[aria-label="Watermark text"]', 'TEMP'); await seeAll();
  const during = await p.evaluate(() => document.querySelector('.pagemarks .wm text')?.textContent);
  await p.click('#sheetClose'); await p.waitForTimeout(300);
  const after = await p.evaluate(() => [window.__pdfstudio.S.marks.wm.text, document.querySelector('.pagemarks .wm text')?.textContent]);
  ok(during === 'TEMP' && after[0] === 'DRAFT' && after[1] === 'DRAFT', `${tag} preview while typing (${during}); closing without Update puts it back (${after})`);
  await p.click('#btnUndo'); await p.waitForTimeout(300);
  const u1 = await p.evaluate(() => window.__pdfstudio.S.marks.wm?.behind);
  await p.click('#btnUndo'); await p.waitForTimeout(300);
  const u2 = await p.evaluate(() => [window.__pdfstudio.S.marks.wm, document.querySelectorAll('.pagemarks .wm').length]);
  await p.click('#btnRedo'); await p.waitForTimeout(300);
  const r1 = await p.evaluate(() => window.__pdfstudio.S.marks.wm?.text);
  ok(u1 === true && u2[0] == null && u2[1] === 0 && r1 === 'DRAFT', `${tag} Undo: on top → behind → none; Redo brings it back`);
  await pick('pages', '@headfoot'); await tap('#sheet [data-act="pm-remove-hf"]'); await p.waitForTimeout(300);
  sm = await screenMarks();
  ok(sm.every(s => !s || s === 'DRAFT') && (await p.evaluate(() => window.__pdfstudio.S.marks.hf)) === null, `${tag} Remove takes the header & footer off`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nmarks: ${results.filter(Boolean).length}/${results.length} passed`);
