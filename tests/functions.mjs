// Function-by-function sweep: every tool, each result checked IN THE SAVED FILE (pdftotext / pdfinfo / pypdf / qpdf /
// pdfimages), not just on screen. Desktop unless noted; crop and the iPhone save path also on phone touch.
// node tests/functions.mjs [base]
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fn'; fs.mkdirSync(OUT, { recursive: true });
const rows = []; const ok = (fn, c, ev) => { rows.push([fn, !!c, ev]); console.log((c ? 'PASS ' : 'FAIL ') + fn + ' — ' + ev); };
const sh = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return (r.stdout || '') + (r.stderr || ''); };
const py = (code, ...args) => JSON.parse(execFileSync('python3', ['-c', code, ...args]).toString());
const ANN = `
import json, sys
from pypdf import PdfReader
r = PdfReader(sys.argv[1]); out = []
for i, pg in enumerate(r.pages):
    for a in pg.get('/Annots', []) or []:
        a = a.get_object(); out.append({'page': i + 1, 'sub': str(a.get('/Subtype')), 'contents': str(a.get('/Contents', '')), 'ic': '/IC' in a, 'le': str(a.get('/LE', '')), 'quad': '/QuadPoints' in a, 'ap': '/AP' in a})
print(json.dumps(out))`;
const ROT = `
import json, sys
from pypdf import PdfReader
print(json.dumps([int(p.get('/Rotate', 0)) for p in PdfReader(sys.argv[1]).pages]))`;
const FIELDS = `
import json, sys
from pypdf import PdfReader
f = PdfReader(sys.argv[1]).get_fields() or {}
print(json.dumps({k: str(v.get('/V', '')) for k, v in f.items()}))`;
const text = (f, a = []) => sh('pdftotext', [...a, f, '-']);

// ---------- fixtures ----------
async function fixtures() {
  const d = await PL.PDFDocument.create(), f = await d.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) { const pg = d.addPage([612, 792]); pg.drawText(`Page ${i} line A alpha`, { x: 72, y: 700, size: 14, font: f }); pg.drawText(`Page ${i} line B bravo`, { x: 72, y: 650, size: 14, font: f }); if (i === 1) pg.drawText('Account SECRET-4471 here', { x: 72, y: 600, size: 14, font: f }); }
  fs.writeFileSync(`${OUT}/doc.pdf`, await d.save());
  execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw
import random
random.seed(1)
for n, c in (('a', (200, 60, 60)), ('b', (60, 60, 200))):
    im = Image.new('RGB', (1200, 900), c); d = ImageDraw.Draw(im)
    for i in range(300): x, y = random.randint(0, 1200), random.randint(0, 900); d.ellipse([x, y, x + 30, y + 30], fill=(random.randint(0, 255),) * 3)
    im.save('${OUT}/photo-' + n + '.jpg', quality=95)
big = Image.new('RGB', (3000, 2200)); px = big.load()
for y in range(0, 2200, 2):
    for x in range(0, 3000, 2): v = (x * 7 + y * 13 + random.randint(0, 60)) % 256; px[x, y] = (v, (v * 3) % 256, 255 - v)
big.save('${OUT}/big.jpg', quality=98)`]);
  const d2 = await PL.PDFDocument.create(); const img = await d2.embedJpg(fs.readFileSync(`${OUT}/big.jpg`));
  const pg = d2.addPage([612, 792]); pg.drawImage(img, { x: 36, y: 200, width: 540, height: 396 }); pg.drawText('Image document', { x: 72, y: 700, size: 14, font: await d2.embedFont(PL.StandardFonts.Helvetica) });
  fs.writeFileSync(`${OUT}/big.pdf`, await d2.save());
}

async function session(mobile, initScript) {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } : {}) });
  if (initScript) await ctx.addInitScript(initScript);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  await p.goto(BASE); await p.waitForSelector('.tile');
  const H = {
    p, errs, b, mobile,
    async modalPick(re) { try { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 2500 }); } catch { return false; } const btns = await p.$$('#modalActions button'); for (const bt of btns) if (re.test(await bt.textContent())) { await bt.click(); await p.waitForTimeout(250); return true; } return false; },
    async open(path) { const had = await p.evaluate(() => window.__pdfstudio.S.pages.length); await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.setInputFiles('#fileOpen', path); if (had) await H.modalPick(/Open as new/); await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0); await p.waitForTimeout(700); },
    async tool(tab, t) { if (mobile) { await p.evaluate(([tab, t]) => { window.__pdfstudio.setTab(tab, true); window.__pdfstudio.setTool(t); }, [tab, t]); } else { await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#toolstrip .tool[data-t="${t}"]`); } await p.waitForTimeout(250); },
    async at(i, x, y) { await p.evaluate(([i, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; V.scroller.scrollLeft = pv.el.offsetLeft + vx - V.scroller.clientWidth / 2; }, [i, x, y]); await p.waitForTimeout(200); return p.evaluate(([i, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); const r = pv.el.getBoundingClientRect(); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); return [r.left + vx, r.top + vy]; }, [i, x, y]); },
    async click(i, x, y) { const c = await H.at(i, x, y); if (mobile) await p.touchscreen.tap(...c); else await p.mouse.click(...c); await p.waitForTimeout(300); },
    async drag(i, a, c2) {
      await H.at(i, (a[0] + c2[0]) / 2, (a[1] + c2[1]) / 2);
      const pt = (x, y) => p.evaluate(([i, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); const r = pv.el.getBoundingClientRect(); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); return [r.left + vx, r.top + vy]; }, [i, x, y]);
      const [x1, y1] = await pt(...a), [x2, y2] = await pt(...c2);
      if (mobile) { const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [[x1, y1]]); for (let k = 1; k <= 12; k++) await t('touchMove', [[x1 + (x2 - x1) * k / 12, y1 + (y2 - y1) * k / 12]]); await t('touchEnd', []); }
      else { await p.mouse.move(x1, y1); await p.mouse.down(); await p.mouse.move(x2, y2, { steps: 12 }); await p.mouse.up(); }
      await p.waitForTimeout(350);
    },
    async type(t) { await p.waitForSelector('.inl-ed'); await p.keyboard.type(t); await p.keyboard.press('Escape'); await p.waitForTimeout(250); },
    async save(name, opts = {}) {
      await p.click('#btnSave');
      await H.modalPick(/Apply|Continue|Save/); // redaction confirmation, if any
      await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 });
      if (opts.flatten) { await p.evaluate(() => { document.querySelector('#sheet details.more').open = true; }); for (const lab of opts.flatten) { await p.click(`#sheet label.chk:has-text("${lab}")`); await p.waitForTimeout(300); } await p.waitForTimeout(400); await p.waitForSelector('.save-status.ok', { timeout: 60000 }); }
      const st = await p.textContent('.save-status'); if (!/Ready|Saved to Recents/.test(st)) return { err: st };
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
      const path = `${OUT}/${name}`; await dl.saveAs(path); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return { path, st };
    },
    objs: (i) => p.evaluate((i) => window.__pdfstudio.S.pages[i].objs.map(o => o.type + (o.sub ? ':' + o.sub : '')), i),
  };
  return H;
}

await fixtures();
// ================= desktop =================
{
  const H = await session(false), p = H.p;
  // creation
  await H.open(`${OUT}/doc.pdf`);
  ok('Open PDF', await p.evaluate(() => window.__pdfstudio.S.pages.length) === 3, `3 pages opened, title "${(await p.textContent('#docTitle')).trim()}"`);
  // add text
  await H.tool('edit', 'text'); await H.click(0, 300, 520); await H.type('Added text 123');
  // font identification on tap
  await H.tool('edit', 'edittext'); await p.waitForTimeout(500); await H.click(0, 90, 705); await p.waitForTimeout(400);
  const fid = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit')?.srcFont?.note || '');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok('Font identification on tap', /Helvetica/.test(fid) && /Arimo/.test(fid), `"${fid}"`);
  // shapes, arrow, marker, stamp, freehand, highlight, comment
  await H.tool('comment', 'ellipse'); await H.drag(1, [100, 300], [250, 400]);
  await H.tool('comment', 'rect'); await H.drag(1, [300, 300], [450, 400]);
  await H.tool('comment', 'arrow'); await H.drag(1, [100, 250], [300, 200]);
  await H.tool('comment', 'ink'); await H.drag(1, [320, 250], [480, 180]);
  await H.tool('comment', 'stamp'); await H.click(1, 400, 120);
  await H.tool('comment', 'highlight'); await H.drag(1, [72, 655], [250, 655]);
  await H.tool('comment', 'note'); await H.click(1, 520, 700); await p.waitForSelector('#sheet textarea'); await p.fill('#sheet textarea', 'Check this'); await p.click('#sheetClose'); await p.waitForTimeout(250);
  const markerTool = await p.evaluate(() => [...document.querySelectorAll('#toolstrip .tool')].some(t => t.dataset.t === 'marker'));
  if (markerTool) { await H.tool('comment', 'marker'); await H.click(1, 150, 120); }
  else await p.evaluate(() => window.__pdfstudio.setTool('marker')).then(() => H.click(1, 150, 120));
  // undo / redo
  const n0 = (await H.objs(1)).length; await p.click('#btnUndo'); await p.waitForTimeout(200); const n1 = (await H.objs(1)).length; await p.click('#btnRedo'); await p.waitForTimeout(200); const n2 = (await H.objs(1)).length;
  ok('Undo / redo', n1 === n0 - 1 && n2 === n0, `objects on page 2: ${n0} → undo ${n1} → redo ${n2}`);
  // Fill & Sign: text, date, check, signature
  await H.tool('sign', 'date'); await H.click(2, 100, 520);
  await H.tool('sign', 'check'); await H.click(2, 100, 480);
  await H.tool('sign', 'sign'); await p.waitForSelector('.sigpad'); const pad = await (await p.$('.sigpad')).boundingBox();
  await p.mouse.move(pad.x + 30, pad.y + 80); await p.mouse.down(); for (let i = 0; i <= 20; i++) await p.mouse.move(pad.x + 30 + i * 10, pad.y + 70 + Math.sin(i / 3) * 25); await p.mouse.up();
  await p.click('#sheet .btn.primary:has-text("Use signature")'); await p.waitForTimeout(300); await H.click(2, 300, 420);
  // forms: create a text field and a checkbox field
  await H.tool('sign', 'ftext'); await H.drag(2, [100, 300], [300, 322]);
  await H.tool('sign', 'fcheck'); await H.click(2, 100, 260);
  await p.evaluate(() => window.__pdfstudio.setTool('select'));
  const s1 = await H.save('marked.pdf');
  const ann = py(ANN, s1.path), t1 = text(s1.path);
  const today = await p.evaluate(() => { const d = new Date(); return [d.getFullYear(), d.getDate()]; });
  ok('Add text', /Added text 123/.test(t1), 'pdftotext page 1 has "Added text 123"');
  ok('Circle (no fill)', ann.some(a => a.page === 2 && a.sub === '/Circle' && !a.ic && a.ap), 'page 2: /Circle annotation with appearance, no /IC');
  ok('Rectangle (no fill)', ann.some(a => a.page === 2 && a.sub === '/Square' && !a.ic && a.ap), 'page 2: /Square annotation with appearance, no /IC');
  ok('Arrow', ann.some(a => a.page === 2 && a.sub === '/Line' && /Arrow/.test(a.le)), `page 2: /Line annotation, line ending ${ann.find(a => a.sub === '/Line')?.le}`);
  ok('Freehand draw', ann.some(a => a.page === 2 && a.sub === '/Ink'), 'page 2: /Ink annotation');
  ok('Stamp', ann.some(a => a.page === 2 && a.sub === '/Stamp'), 'page 2: /Stamp annotation');
  ok('Highlight', ann.some(a => a.page === 2 && a.sub === '/Highlight' && a.quad), 'page 2: /Highlight with QuadPoints over the text');
  ok('Comment (sticky note)', ann.some(a => a.page === 2 && a.sub === '/Text' && a.contents === 'Check this'), 'page 2: /Text note, contents "Check this"');
  ok('Number marker', /\b1\b/.test(text(s1.path, ['-f', '2', '-l', '2'])) && (await H.objs(1)).includes('marker'), 'page 2 content has the marker number "1"');
  ok('Fill & Sign: date + tick', new RegExp(String(today[0])).test(text(s1.path, ['-f', '3', '-l', '3'])) && (await H.objs(2)).includes('mark:check'), `page 3 text has today's date (${today[0]}); tick placed`);
  const imgs = sh('pdfimages', ['-list', '-f', '3', '-l', '3', s1.path]).split('\n').filter(l => /^\s+3\s/.test(l)).length;
  ok('Signature', imgs >= 1, `page 3 has ${imgs} image (the drawn signature)`);
  const f1 = py(FIELDS, s1.path);
  ok('Create form fields', Object.keys(f1).length >= 2, `AcroForm fields: ${Object.keys(f1).join(', ')}`);
  ok('Saved file is valid', /No syntax or stream encoding errors/.test(sh('qpdf', ['--check', s1.path])), 'qpdf --check clean');
  // fill the created fields in the saved file
  await H.open(s1.path); await H.tool('sign', 'fill'); await p.waitForTimeout(600);
  await p.evaluate(() => { const { S, V } = window.__pdfstudio; V.scroller.scrollTop = V.views.get(S.pages[2].key).el.offsetTop; }); await p.waitForTimeout(600);
  const tf = await p.$('.fw input[type="text"], .fw-in'); if (tf) { await tf.click(); await tf.fill('Filled 77'); await p.keyboard.press('Tab'); }
  const cb = await p.$('.fw .fw-btn'); if (cb) await cb.click();
  await p.waitForTimeout(300);
  const s2 = await H.save('filled.pdf'); const f2 = py(FIELDS, s2.path);
  ok('Fill form fields', Object.values(f2).includes('Filled 77') && Object.values(f2).some(v => /\/(Yes|On)/.test(v)), `field values: ${JSON.stringify(f2)}`);
  // flatten forms + comments
  const s3 = await H.save('flat.pdf', { flatten: ['Flatten comments', 'Flatten form fields'] });
  const ann3 = s3.path ? py(ANN, s3.path) : [], f3 = s3.path ? py(FIELDS, s3.path) : {};
  ok('Flatten (comments + forms)', s3.path && ann3.filter(a => a.sub !== '/Widget').length === 0 && Object.keys(f3).length === 0 && /Filled 77/.test(text(s3.path)), `annotations left: ${ann3.length}, fields left: ${Object.keys(f3).length}, filled value now page text: ${/Filled 77/.test(text(s3.path || '/dev/null'))}`);

  // pages: insert blank, rotate, delete, reorder
  await H.open(`${OUT}/doc.pdf`);
  await p.evaluate(() => { window.__pdfstudio.V.current = 2; window.__pdfstudio.Panels.action('blank'); }); await p.waitForTimeout(500);
  const afterBlank = await p.evaluate(() => window.__pdfstudio.S.pages.length);
  await p.evaluate(() => { window.__pdfstudio.V.current = 1; window.__pdfstudio.Panels.action('rotr'); }); await p.waitForTimeout(400);
  await p.evaluate(() => { window.__pdfstudio.V.current = 0; window.__pdfstudio.Panels.action('delpage'); }); await p.waitForTimeout(400);
  await H.modalPick(/Delete/);
  await p.evaluate(() => window.__pdfstudio.Panels.action('organize')); await p.waitForSelector('#orgGrid .drag');
  const handles = await p.$$('#orgGrid .drag'); await handles[handles.length - 1].focus(); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(200); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(300); await p.click('#sheetClose');
  const s4 = await H.save('pages.pdf'); const rot = py(ROT, s4.path);
  const order = [1, 2, 3].map(i => (text(s4.path, ['-f', String(i), '-l', String(i)]).match(/Page (\d)/) || ['', 'blank'])[1]);
  ok('Insert blank page', afterBlank === 4, `3 → ${afterBlank} pages`);
  ok('Rotate / delete / reorder pages', rot.length === 3 && rot.filter(r => r === 90).length === 1 && order.join(',') === 'blank,2,3', `saved: ${rot.length} pages, rotations ${rot.join('/')}, page order by text: ${order.join(',')}`);

  // redaction: the text must be GONE from the file
  await H.open(`${OUT}/doc.pdf`);
  await H.tool('edit', 'redact'); await H.drag(0, [60, 596], [330, 620]);
  const s5 = await H.save('redacted.pdf');
  const raw = s5.path ? sh('qpdf', ['--qdf', '--object-streams=disable', s5.path, '-']) : '';
  ok('Redaction (true removal)', s5.path && !/SECRET-4471/.test(text(s5.path)) && !/SECRET/.test(raw) && /Page 2 line A/.test(text(s5.path)), `"SECRET-4471" absent from pdftotext and from the decompressed file bytes; other pages keep their text`);

  // search, extract, split, images, compress, merge
  await p.evaluate(() => window.__pdfstudio.Panels.action('search')); await p.fill('#sheet input[type="search"]', 'line B'); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
  const hits = await p.evaluate(() => window.__pdfstudio.V.hits.length);
  ok('Search', hits === 3, `"line B": ${hits} matches`); await p.click('#sheetClose');
  const dlFrom = async (act, btnText, fill) => { await p.evaluate((a) => window.__pdfstudio.Panels.action(a), act); await p.waitForTimeout(300); if (fill) await fill(); const dlP = p.waitForEvent('download', { timeout: 60000 }); await p.click(`#sheet .btn.primary:has-text("${btnText}")`); await H.modalPick(/Apply|Continue|Extract|Split|Export/); const dl = await dlP; const path = `${OUT}/${dl.suggestedFilename()}`; await dl.saveAs(path); await p.click('#sheetClose').catch(() => { }); return path; };
  const ex = await dlFrom('extract', 'Extract', () => p.fill('#sheet input[aria-label="Pages to extract"]', '2-3'));
  ok('Extract pages', /Pages:\s+2/.test(sh('pdfinfo', [ex])) && /Page 2 line A/.test(text(ex)), `${ex.split('/').pop()}: 2 pages, starts with page 2`);
  const sp = await dlFrom('split', 'Split');
  const zl = sh('unzip', ['-l', sp]); ok('Split', (zl.match(/\.pdf/g) || []).length === 3, `${sp.split('/').pop()}: ${(zl.match(/\.pdf/g) || []).length} PDFs in the ZIP`);
  const im = await dlFrom('images', 'Export images', () => p.fill('#sheet input[aria-label="Pages to export"]', '1'));
  ok('Pages to images', /PNG image data/.test(sh('file', [im])), `${im.split('/').pop()}: ${sh('file', ['-b', im]).trim()}`);
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.setInputFiles('#fileOpen', `${OUT}/big.pdf`); await H.modalPick(/Add to this one/); await p.waitForTimeout(1200);
  ok('Merge (add a PDF)', await p.evaluate(() => window.__pdfstudio.S.pages.length) === 4, '3 + 1 pages after "Add to this one"');
  await H.open(`${OUT}/big.pdf`);
  const plain = await H.save('big-plain.pdf');
  const cz = await dlFrom('compress', 'Compress');
  const a = fs.statSync(plain.path).size, z = fs.statSync(cz).size;
  ok('Compression', z < a * 0.7 && /No syntax or stream encoding errors/.test(sh('qpdf', ['--check', cz])) && /Image document/.test(text(cz)), `${(a / 1e6).toFixed(2)} MB → ${(z / 1e6).toFixed(2)} MB (−${Math.round((1 - z / a) * 100)}%), text kept, qpdf clean`);

  // creation: blank + photos
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; window.__pdfstudio.Panels.action('close'); }); await p.waitForTimeout(300); await H.modalPick(/Close/);
  await p.click('.tile[data-tile="blank"]'); await p.waitForTimeout(400);
  await H.tool('edit', 'text'); await H.click(0, 200, 600); await H.type('Blank doc text');
  const s6 = await H.save('blank.pdf');
  ok('Blank PDF', /612 x 792/.test(sh('pdfinfo', [s6.path])) && /Blank doc text/.test(text(s6.path)), 'Letter page with the typed text');
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; window.__pdfstudio.Panels.action('close'); }); await p.waitForTimeout(300); await H.modalPick(/Close/);
  await p.setInputFiles('#fileImages', [`${OUT}/photo-a.jpg`, `${OUT}/photo-b.jpg`]); await p.waitForSelector('#sheet .btn.primary:has-text("Create PDF")'); await p.click('#sheet .btn.primary:has-text("Create PDF")');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(500);
  const s7 = await H.save('photos.pdf'); const pi = sh('pdfimages', ['-list', s7.path]).split('\n').filter(l => /^\s+\d+\s+\d+\s+image/.test(l)).length;
  ok('Photos to PDF', /Pages:\s+2/.test(sh('pdfinfo', [s7.path])) && pi === 2, `2 pages, ${pi} embedded photos`);
  // 2.24: a document made in this session compresses without closing and reopening it first (its pictures were not seen before)
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; window.__pdfstudio.Panels.action('close'); }); await p.waitForTimeout(300); await H.modalPick(/Close/);
  await p.setInputFiles('#fileImages', [`${OUT}/big.jpg`]); await p.waitForSelector('#sheet .btn.primary:has-text("Create PDF")'); await p.click('#sheet .btn.primary:has-text("Create PDF")');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500);
  const czNew = await dlFrom('compress', 'Compress'); const s8 = await H.save('big-new-plain.pdf');
  { const a = fs.statSync(s8.path).size, z = fs.statSync(czNew).size; ok('Compression of a new document', z < a * 0.7 && /No syntax or stream encoding errors/.test(sh('qpdf', ['--check', czNew])), `made in this session: ${(a / 1e6).toFixed(2)} MB → ${(z / 1e6).toFixed(2)} MB (−${Math.round((1 - z / a) * 100)}%) without reopening`); }
  // built in 2.13.0 (details: tests/basics.mjs)
  const sheetOf = async (a, sel) => { await p.evaluate((a) => window.__pdfstudio.Panels.action(a), a); const h = await p.waitForSelector(sel, { timeout: 15000 }).catch(() => null); await p.click('#sheetClose').catch(() => { }); return !!h; };
  const txtOk = await sheetOf('copytext', '#sheet .txt-out'), sizeOk = await sheetOf('pagesize', '#sheet [data-act="pagesize-apply"]');
  const recentOk = await p.evaluate(async () => !!document.querySelector('#recent') && (await window.__pdfstudio.Recent.list()).length > 0);
  ok('Copy text / save as .txt', txtOk, txtOk ? 'Export → Copy text opens the text with Copy and Save as .txt' : 'Copy text sheet did not open');
  ok('Recent files', recentOk, recentOk ? 'files opened in this run are listed for the start screen' : 'no recent files remembered');
  ok('Page resize A4 ↔ Letter', sizeOk, sizeOk ? 'Pages → Page size opens (Letter, A4, Legal, A3, A5, Tabloid)' : 'Page size sheet did not open');
  ok('No page errors (desktop)', !H.errs.length, H.errs.join(' | ') || 'none');
  await H.b.close();
}
// ================= phone (iPhone-sized, touch) =================
{
  const share = `window.__shared = []; Object.defineProperty(navigator, 'canShare', { value: (d) => !!(d && d.files) }); Object.defineProperty(navigator, 'share', { value: async (d) => { const f = d.files[0]; window.__shared.push({ name: f.name, type: f.type, size: f.size, head: new TextDecoder().decode(new Uint8Array(await f.slice(0, 5).arrayBuffer())) }); } });`;
  const H = await session(true, share), p = H.p;
  await H.open(`${OUT}/doc.pdf`);
  // crop (item zero): set it, Done, save; check the file and the screen
  await p.click('.tab[data-tab="edit"]'); await p.waitForTimeout(200); if (await p.isHidden('#tray')) await p.click('.tab[data-tab="edit"]'); await p.tap('#tray .tool[data-t="crop"]'); await p.waitForTimeout(500);
  await H.drag(0, [153, 554], [459, 277]);
  await p.tap('#bannerDone'); await p.waitForTimeout(800);
  const scr = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key), r = pv.el.getBoundingClientRect(), sc = V.scroller.getBoundingClientRect(); return { inView: r.left >= sc.left - 1 && r.right <= sc.right + 1, wider: S.pages.some(e => V.views.get(e.key).el.getBoundingClientRect().width > sc.width), pill: document.querySelector('#zVal').textContent, zoom: Math.round(V.zoom * 100) + '%' }; });
  ok('Crop: screen after Done', scr.inView && !scr.wider && scr.pill === scr.zoom, `cropped page fully in view: ${scr.inView}; no page wider than the screen: ${!scr.wider}; zoom pill ${scr.pill} = actual ${scr.zoom}`);
  // iPhone save path: "Save to Files…" hands the PDF to the share sheet
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
  const lab = await p.textContent('.save-actions .btn.primary'); await p.tap('.save-actions .btn.primary'); await p.waitForTimeout(800);
  const shared = await p.evaluate(() => window.__shared);
  ok('Save / share (iPhone path)', /Save to Files/.test(lab) && shared.length === 1 && shared[0].type === 'application/pdf' && shared[0].head === '%PDF-' && /\.pdf$/.test(shared[0].name), `"${lab.trim()}" → share sheet got ${shared[0]?.name} (${shared[0]?.type}, ${shared[0]?.size} bytes, starts %PDF-). The real iOS share sheet itself can't run here.`);
  if (await p.isVisible('#sheetClose')) await p.click('#sheetClose'); // sharing closes the sheet itself
  await p.waitForTimeout(300);
  const s8 = await H.save('cropped.pdf');
  const box = sh('pdfinfo', ['-box', '-f', '1', '-l', '2', s8.path]);
  const cb = (box.match(/Page\s+1 CropBox:\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/) || []).slice(1).map(Number), mb = (box.match(/Page\s+1 MediaBox:\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/) || []).slice(1).map(Number), p2 = (box.match(/Page\s+2 CropBox:\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/) || []).slice(1).map(Number);
  execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '72', '-png', s8.path, `${OUT}/crop-render`]);
  const dims = sh('file', ['-b', fs.readdirSync(OUT).filter(f => f.startsWith('crop-render')).map(f => `${OUT}/${f}`)[0]]).match(/(\d+) x (\d+)/).slice(1).map(Number);
  const near = (a, b) => Math.abs(a - b) < 2;
  ok('Crop: saved in the file', near(cb[0], 153) && near(cb[1], 277) && near(cb[2], 459) && near(cb[3], 554) && near(mb[2] - mb[0], 306) && near(p2[2], 612) && near(dims[0], 306) && near(dims[1], 277),
    `page 1 CropBox ${cb.join(' ')}, MediaBox ${mb.join(' ')} (every viewer shows the crop); renders ${dims.join('×')} pt; page 2 untouched`);
  ok('No page errors (phone)', !H.errs.length, H.errs.join(' | ') || 'none');
  await H.b.close();
}
console.log('\n| Function | Result | Evidence |\n|---|---|---|');
for (const [fn, c, ev] of rows) console.log(`| ${fn} | ${c ? 'PASS' : 'FAIL'} | ${ev.replace(/\|/g, '/')} |`);
console.log(`\nfunctions: ${rows.filter(r => r[1]).length}/${rows.length} passed`);
