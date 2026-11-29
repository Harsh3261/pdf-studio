// Searchable scans (OCR). Pages with invented sentences drawn with a real font (tests/ocr-pages.py records every
// word's box). Desktop + phone touch. node tests/ocr.mjs [base]
// - an image-only PDF page is found as a picture (a page with real text is not); reading it finds ≥ 95 % of the words,
//   each where it is on the page; Search finds a word and highlights it there; Copy text includes the words;
// - saved PDF: pdftotext reads the words at their places; the page looks exactly the same (invisible text layer);
// - Undo removes the words; a phone-photo-looking page and a sideways photo turned upright in the app are read too;
// - Stop part-way; the offer after a camera scan; offline (engine and English model from the app's own cache).
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/ocr'; fs.mkdirSync(OUT, { recursive: true });
execFileSync('python3', [new URL('./ocr-pages.py', import.meta.url).pathname, OUT]);
const T = JSON.parse(fs.readFileSync(`${OUT}/truth.json`, 'utf8')), [IW, IH] = T.size;
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' }).stdout;
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
{ // image-only PDF (page 1) + a page with real text (page 2)
  const d = await PL.PDFDocument.create(), png = await d.embedPng(fs.readFileSync(`${OUT}/clean.png`)), f = await d.embedFont(PL.StandardFonts.Helvetica);
  d.addPage([612, 792]).drawImage(png, { x: 0, y: 0, width: 612, height: 792 });
  d.addPage([612, 792]).drawText('This page already has real text', { x: 72, y: 700, size: 16, font: f });
  fs.writeFileSync(`${OUT}/imgonly.pdf`, await d.save());
}
// truth word boxes in page units for a page showing the clean image over W×H (y up)
const truthPage = (W, H) => T.words.map(w => ({ t: w.t, x0: w.box[0] / IW * W, x1: w.box[2] / IW * W, y0: H - w.box[3] / IH * H, y1: H - w.box[1] / IH * H }));
// recall + position check of OCR words against the truth (both in page units)
function score(words, truth) {
  const pool = words.map(w => ({ ...w, k: norm(w.t), used: false }));
  let found = 0, posOk = 0; const offs = [];
  for (const tw of truth) {
    const m = pool.find(w => !w.used && w.k === norm(tw.t)); if (!m) continue; m.used = true; found++;
    const cx = (m.a[0] + m.b[0]) / 2, cy = (m.a[1] + m.b[1]) / 2 + m.h / 2, tx = (tw.x0 + tw.x1) / 2, ty = (tw.y0 + tw.y1) / 2, hh = tw.y1 - tw.y0;
    const off = Math.hypot(cx - tx, cy - ty) / hh; offs.push(off); if (off < 0.35) posOk++;
  }
  return { recall: found / truth.length, found, pos: found ? posOk / found : 0, maxOff: Math.max(0, ...offs) };
}

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.replace(/\/$/, '') });
  await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = undefined; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  const tap = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); };
  const modalPick = async (re, ms = 2000) => { try { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: ms }); } catch { return false; } for (const bt of await p.$$('#modalActions button')) if (re.test(await bt.textContent())) { await bt.click(); return true; } return false; };
  const home = async () => { await p.evaluate(() => { window.__pdfstudio.S.dirty = false; document.querySelector('#sheetClose')?.click(); document.querySelector('#btnHome').click(); }); await modalPick(/Close|Discard|Leave/, 800); await p.waitForSelector('.tile', { state: 'visible' }); await p.waitForTimeout(300); };
  const saveTo = async (name) => { await tap('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const out = `${OUT}/${mobile ? 'm-' : 'd-'}${name}`; await dl.saveAs(out); await p.click('#sheetClose').catch(() => { }); return out; };
  const ocrRun = async (scope) => {
    await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('#sheet [data-act="ocr-run"]', { timeout: 15000 });
    if (scope) await tap(`#sheet [data-v="${scope}"]`);
    const t0 = Date.now(); await tap('#sheet [data-act="ocr-run"]');
    await p.waitForSelector('#sheet .ocr-result', { timeout: 120000 });
    return { msg: await p.textContent('#sheet .ocr-result'), ms: Date.now() - t0 };
  };
  const ocrOf = (i) => p.evaluate((i) => window.__pdfstudio.S.pages[i].ocr || null, i);

  // ---- image-only PDF ----
  await p.setInputFiles('#fileOpen', `${OUT}/imgonly.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(500);
  const before = mobile ? null : await saveTo('before.pdf');
  await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('#sheet [data-act="ocr-run"]');
  const intro = await p.textContent('#sheet .hint');
  ok(/1 of 2 pages are pictures/.test(intro) && /page 1\b/.test(intro), `${tag} OCR finds the picture page and skips the page with real text: "${intro}"`);
  await p.click('#sheetClose');
  const r1 = await ocrRun();
  const o1 = await ocrOf(0), s1 = score(o1?.words || [], truthPage(612, 792));
  ok(/Read 1 page: \d+ words found/.test(r1.msg) && !(await ocrOf(1)), `${tag} reading it: "${r1.msg}" (${(r1.ms / 1000).toFixed(1)} s incl. starting the engine); page 2 untouched`);
  ok(s1.recall >= 0.95, `${tag} ${s1.found} of ${T.words.length} words read correctly (${(s1.recall * 100).toFixed(0)} %, confidence ${o1?.conf} %)`);
  ok(s1.pos >= 0.95, `${tag} words sit where they are on the page (${(s1.pos * 100).toFixed(0)} % within a third of a line height; worst ${s1.maxOff.toFixed(2)})`);
  // Search finds and highlights a word on the picture
  await p.evaluate(() => window.__pdfstudio.Panels.action('search')); await p.waitForSelector('#sheet input');
  await p.fill('#sheet input', 'micrometers'); await p.press('#sheet input', 'Enter'); await p.waitForTimeout(900);
  const hit = await p.evaluate(() => window.__pdfstudio.V.hits.map(h => ({ key: h.key, r: h.rects[0] })));
  const tw = truthPage(612, 792).find(w => w.t === 'micrometers'), hr = hit[0]?.r;
  const iou = hr ? (() => { const ix = Math.max(0, Math.min(hr[2], tw.x1) - Math.max(hr[0], tw.x0)), iy = Math.max(0, Math.min(hr[3], tw.y1) - Math.max(hr[1], tw.y0)), I = ix * iy, U = (hr[2] - hr[0]) * (hr[3] - hr[1]) + (tw.x1 - tw.x0) * (tw.y1 - tw.y0) - I; return I / U; })() : 0;
  ok(hit.length === 1 && iou > 0.5, `${tag} Search "micrometers": 1 match, highlighted on the word in the picture (overlap ${(iou * 100).toFixed(0)} %)`);
  await p.click('#sheetClose').catch(() => { });
  if (!mobile) {
    // Copy text
    await p.evaluate(() => window.__pdfstudio.Panels.action('copytext')); await p.waitForSelector('#sheet .txt-out', { timeout: 30000 });
    const ct = await p.inputValue('#sheet .txt-out'); await p.click('#sheetClose');
    ok(/Quarterly calibration summary/.test(ct) && /surface plate flatness/i.test(ct), `${tag} Copy text now includes the words read from the picture`);
    // saved PDF: text at its place, page unchanged to the eye
    const after = await saveTo('ocr.pdf');
    const txt = sh('pdftotext', [after, '-']), bb = sh('pdftotext', ['-bbox', '-f', '1', '-l', '1', after, '-']);
    const got = T.words.filter(w => new RegExp(`>${w.t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`).test(bb)).length;
    const m = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">micrometers<\/word>/.exec(bb);
    const tw2 = T.words.find(w => w.t === 'micrometers'), want = [tw2.box[0] / IW * 612, tw2.box[1] / IH * 792, tw2.box[2] / IW * 612, tw2.box[3] / IH * 792];
    const dpos = m ? Math.max(Math.abs(+m[1] - want[0]), Math.abs(+m[3] - want[2])) : 99;
    ok(/Quarterly calibration summary for bench gauges/.test(txt) && got / T.words.length >= 0.95, `${tag} saved PDF: any PDF reader finds the text (pdftotext: ${got} of ${T.words.length} words, lines intact)`);
    ok(dpos < 2.5, `${tag} saved PDF: "micrometers" lies over the word in the picture (x ${m?.[1]}–${m?.[3]} pt, picture ${want[0].toFixed(1)}–${want[2].toFixed(1)})`);
    execFileSync('pdftoppm', ['-r', '60', '-png', '-f', '1', '-l', '1', '-singlefile', before, `${OUT}/v0`]); execFileSync('pdftoppm', ['-r', '60', '-png', '-f', '1', '-l', '1', '-singlefile', after, `${OUT}/v1`]);
    const diff = +execFileSync('python3', ['-c', `from PIL import Image, ImageChops\nimport sys\na = Image.open('${OUT}/v0.png').convert('L'); b = Image.open('${OUT}/v1.png').convert('L'); d = ImageChops.difference(a, b); print(sum(d.getdata()) / (a.size[0] * a.size[1]))`]).toString();
    ok(diff < 0.05, `${tag} saved PDF looks exactly the same as without OCR (mean pixel difference ${diff.toFixed(3)} of 255) – the text layer is invisible`);
  }
  await (mobile ? p.evaluate(() => document.querySelector('#btnUndo').click()) : p.click('#btnUndo')); await p.waitForTimeout(400);
  ok(!(await ocrOf(0)), `${tag} Undo removes the words read`);

  // ---- photos: phone-photo look + sideways photo turned upright in the app ----
  await home();
  await p.setInputFiles('#fileImages', [`${OUT}/photo.jpg`, `${OUT}/sideways.png`]); await p.waitForSelector('#sheet .btn.primary:has-text("Create PDF")'); await tap('#sheet .btn.primary:has-text("Create PDF")');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(500);
  await p.evaluate(() => { const { S, V } = window.__pdfstudio; V.current = 1; S.pages[1].rot = 90; window.__pdfstudio.state.emit('pages'); }); await p.waitForTimeout(500);
  const r2 = await ocrRun();
  const pg = await p.evaluate(() => window.__pdfstudio.S.pages.map(e => ({ w: e.blank.w, h: e.blank.h, r: e.objs[0].rect, ocr: e.ocr })));
  const sPhoto = score(pg[0].ocr?.words || [], truthPage(pg[0].r[2] - pg[0].r[0], pg[0].r[3] - pg[0].r[1]).map(w => ({ ...w, x0: w.x0 + pg[0].r[0], x1: w.x1 + pg[0].r[0], y0: w.y0 + pg[0].r[1], y1: w.y1 + pg[0].r[1] })));
  ok(/Read 2 pages/.test(r2.msg) && sPhoto.recall >= 0.9 && sPhoto.pos >= 0.9, `${tag} phone-photo-looking page: ${(sPhoto.recall * 100).toFixed(0)} % of words, ${(sPhoto.pos * 100).toFixed(0)} % in place – "${r2.msg}"`);
  const side = pg[1].ocr?.words || [], sideRecall = T.words.filter(w => side.some(x => norm(x.t) === norm(w.t))).length / T.words.length;
  const vertical = side.length && side.filter(w => Math.abs(w.b[1] - w.a[1]) > 3 * Math.abs(w.b[0] - w.a[0])).length / side.length;
  ok(sideRecall >= 0.9 && vertical > 0.9, `${tag} sideways photo turned upright in the app: ${(sideRecall * 100).toFixed(0)} % of words read, written along the turned page (${(vertical * 100).toFixed(0)} % run up the page as they should)`);
  if (!mobile) {
    const sv = await saveTo('photos-ocr.pdf'), tx2 = sh('pdftotext', ['-f', '2', '-l', '2', sv, '-']);
    ok(/Quarterly calibration summary/.test(tx2), `${tag} saved: the turned page's text reads in order in any reader`);
  }
  // Stop part-way
  await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('#sheet [data-act="ocr-run"]');
  await tap('#sheet [data-v="all"]'); await tap('#sheet [data-act="ocr-run"]'); await p.waitForTimeout(250); await tap('#sheet [data-act="ocr-stop"]');
  await p.waitForSelector('#sheet .ocr-result', { timeout: 30000 }).catch(() => { });
  const stopMsg = await p.textContent('#sheet .ocr-result').catch(() => '');
  ok(/Stopped – \d page/.test(stopMsg), `${tag} Stop part-way: "${stopMsg}"`);
  await p.click('#sheetClose').catch(() => { });
  // the offer after a camera scan
  await p.evaluate(() => { const { S } = window.__pdfstudio; for (const e of S.pages) delete e.ocr; window.__pdfstudio.Scan.Live && import('./js/ocr.js?v=' + window.__pdfstudio.version).then(m => m.offerAfterScan([S.pages[0].key])); });
  const offer = await p.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelector('#modal').textContent, null, { timeout: 5000 }).then(h => h.jsonValue()).catch(() => '');
  await modalPick(/Make searchable/);
  await p.waitForSelector('#sheet .ocr-result', { timeout: 120000 }).catch(() => { });
  ok(/Make the scan searchable/.test(offer) && (await ocrOf(0))?.n > 30, `${tag} after a camera scan: "Make the scan searchable?" → Make searchable reads the page straight away (${(await ocrOf(0))?.n} words)`);
  await p.click('#sheetClose').catch(() => { });

  // ---- offline: engine + English model come from the app's own cache ----
  if (!mobile) {
    const ready = await p.evaluate(async () => { for (let i = 0; i < 120; i++) { const a = await caches.open('pdfstudio-assets'); const ks = (await a.keys()).map(r => r.url); if (ks.some(u => /eng\.traineddata\.gz$/.test(u)) && ks.some(u => /tesseract-core-.*lstm\.wasm\.js$/.test(u)) && ks.some(u => /worker\.min\.js$/.test(u))) return true; await new Promise(r => setTimeout(r, 500)); } return false; });
    await home(); await ctx.setOffline(true); await p.reload(); await p.waitForSelector('.tile');
    await p.setInputFiles('#fileImages', [`${OUT}/photo.jpg`]); await p.waitForSelector('#sheet .btn.primary:has-text("Create PDF")'); await tap('#sheet .btn.primary:has-text("Create PDF")');
    await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(400);
    const r3 = await ocrRun().catch(e => ({ msg: 'ERR ' + e.message }));
    await ctx.setOffline(false);
    ok(ready && /Read 1 page: \d{2,} words found/.test(r3.msg), `${tag} offline: the text reader and English model load from the app's cache and read the page – "${r3.msg}"`);
  }
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nocr: ${results.filter(Boolean).length}/${results.length} passed`);
