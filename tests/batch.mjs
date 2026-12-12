// Batch (2.32). node tests/batch.mjs [base]
// Several files at once, one at a time on the device: compress (a photo-heavy PDF gets smaller), watermark (every
// page of every file), page numbers (“Page 2 of 6”), password (qpdf needs it to open each), PDF → Word, PDF → Excel,
// Word → PDF. A damaged PDF is repaired on the way; a password-protected one and a non-PDF are listed with the reason
// while the rest are done; several results come back as one ZIP, a single one as the file itself.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/batchtest'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from PIL import Image
import random
random.seed(3)
im = Image.new('RGB', (2400, 1800)); px = im.load()
for y in range(0, 1800, 3):
    for x in range(0, 2400, 3): px[x, y] = (random.randint(0, 255), (x * 7) % 256, (y * 5) % 256)
im.save('${OUT}/photo.jpg', quality=96)
def doc(name, pages, photo=False):
    c = canvas.Canvas('${OUT}/' + name, pagesize=letter)
    for i in range(pages):
        c.setFont('Helvetica', 14); c.drawString(72, 720, f'{name} page {i+1}')
        if photo: c.drawImage('${OUT}/photo.jpg', 72, 200, 468, 351)
        c.showPage()
    c.save()
doc('photos.pdf', 2, True); doc('report.pdf', 6); doc('memo.pdf', 1)
b = open('${OUT}/report.pdf','rb').read(); open('${OUT}/broken.pdf','wb').write(b[:int(len(b)*0.8)])
open('${OUT}/notes.pdf','wb').write(b'just some text, not a PDF')
from docx import Document
for n in ('a', 'b'):
    d = Document(); d.add_heading(f'Word file {n}', 1); d.add_paragraph('Body text for the batch test.'); d.save(f'${OUT}/{n}.docx')
`]);
sh('qpdf', ['--encrypt', 'pw1', 'pw1', '256', '--', `${OUT}/memo.pdf`, `${OUT}/locked.pdf`]);
const unzip = (z, dir) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir); sh('unzip', ['-o', '-q', z, '-d', dir]); return fs.readdirSync(dir).sort(); };
const txt = (f) => sh('pdftotext', [f, '-']).stdout;

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(100); };
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="batch"]');
  // one job over some files → the downloaded result (and the per-file lines)
  const job = async (jobId, names, setup) => {
    await tap('.tile[data-tile="batch"]'); await p.waitForSelector('#sheet[data-kind="batch"]');
    await p.setInputFiles('#sheet [data-batch="input"]', names.map(n => `${OUT}/${n}`));
    await tap(`#sheet [data-job="${jobId}"]`);
    if (setup) await setup();
    const dlP = p.waitForEvent('download', { timeout: 120000 });
    await tap('#sheet [data-act="batch-run"]');
    // straight download, or the "Your file is ready" sheet (phones that can share files)
    let got = null; dlP.then(d => { got = d; });
    const mb = await Promise.race([p.waitForSelector('#modalActions button:has-text("Download")', { timeout: 120000 }).catch(() => null), dlP.then(() => null)]);
    if (mb && !got) await mb.click();
    const d = await dlP; const f = `${OUT}/${mobile ? 't' : 'd'}-${jobId}-${d.suggestedFilename()}`; await d.saveAs(f);
    const lines = await p.$$eval('#sheet [data-batch="progress"] li', ls => ls.map(l => l.textContent));
    await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200);
    return { f, name: d.suggestedFilename(), lines };
  };
  ok(/Batch/.test(await p.textContent('.tile[data-tile="batch"]')), `${tag} home has a Batch tile`);
  // compress: 3 good + 1 damaged + 1 locked + 1 not a PDF
  let r = await job('compress', ['photos.pdf', 'report.pdf', 'memo.pdf', 'broken.pdf', 'locked.pdf', 'notes.pdf']);
  let files = unzip(r.f, `${OUT}/z1-${mobile}`);
  ok(/\.zip$/.test(r.name) && JSON.stringify(files) === JSON.stringify(['broken.pdf', 'memo.pdf', 'photos.pdf', 'report.pdf']), `${tag} compress: ZIP with 4 files (${files.join(', ')})`);
  const before = fs.statSync(`${OUT}/photos.pdf`).size, after = fs.statSync(`${OUT}/z1-${mobile}/photos.pdf`).size;
  ok(after < before * 0.7, `${tag} the photo PDF got smaller: ${(before / 1e6).toFixed(2)} → ${(after / 1e6).toFixed(2)} MB`);
  ok(r.lines.some(l => /broken\.pdf.*✓.*repaired/.test(l)) && r.lines.some(l => /locked\.pdf.*✗.*password/.test(l)) && r.lines.some(l => /notes\.pdf.*✗.*not a PDF/.test(l)), `${tag} per-file lines: ${r.lines.join(' | ')}`);
  ok(/report\.pdf page 1/.test(txt(`${OUT}/z1-${mobile}/broken.pdf`)) && files.every(n => /No syntax or stream encoding errors/.test(sh('qpdf', ['--check', `${OUT}/z1-${mobile}/${n}`]).stdout)), `${tag} every result is clean (qpdf), the damaged one repaired`);
  // watermark with custom text
  r = await job('watermark', ['report.pdf', 'memo.pdf'], async () => { await p.waitForSelector('#sheet [aria-label="Watermark text"]'); await p.fill('#sheet [aria-label="Watermark text"]', 'FOR REVIEW'); });
  files = unzip(r.f, `${OUT}/z2-${mobile}`);
  const wm = files.map(n => +sh('python3', ['-c', `import pypdf;r=pypdf.PdfReader('${OUT}/z2-${mobile}/${n}');print(sum(1 for p in r.pages if 'FOR REVIEW' in p.extract_text().replace(chr(10),' ') or 'FORREVIEW' in p.extract_text().replace(chr(10),'').replace(' ','')))`]).stdout.trim());
  ok(JSON.stringify(wm) === '[1,6]', `${tag} watermark “FOR REVIEW” on every page (memo ${wm[0]}, report ${wm[1]})`);
  // page numbers
  r = await job('pagenum', ['report.pdf', 'photos.pdf']);
  files = unzip(r.f, `${OUT}/z3-${mobile}`);
  const t3 = txt(`${OUT}/z3-${mobile}/report.pdf`);
  ok(/Page 2 of 6/.test(t3) && /Page 6 of 6/.test(t3) && /Page 2 of 2/.test(txt(`${OUT}/z3-${mobile}/photos.pdf`)), `${tag} page numbers: “Page 2 of 6” … on each file`);
  // password, one file → the file itself
  r = await job('protect', ['memo.pdf'], async () => { await p.fill('#sheet [data-batch="password"]', 'Sample-26'); await p.dispatchEvent('#sheet [data-batch="password"]', 'input'); });
  const enc = sh('qpdf', ['--show-encryption', r.f]).stdout + sh('qpdf', ['--show-encryption', r.f]).stderr, okPw = sh('qpdf', ['--password=Sample-26', '--check', r.f]).stdout;
  ok(r.name === 'memo.pdf' && /invalid password|password/i.test(enc) && /No syntax or stream encoding errors/.test(okPw), `${tag} password: a single file comes back as itself (${r.name}); it opens only with the password`);
  // PDF → Word, PDF → Excel
  r = await job('word', ['report.pdf', 'memo.pdf']);
  files = unzip(r.f, `${OUT}/z5-${mobile}`);
  const w = sh('python3', ['-c', `import docx;print(docx.Document('${OUT}/z5-${mobile}/report.docx').paragraphs[0].text)`]).stdout.trim();
  ok(JSON.stringify(files) === '["memo.docx","report.docx"]' && /report\.pdf page 1/.test(w), `${tag} PDF → Word: ${files.join(', ')} (“${w}”)`);
  r = await job('excel', ['report.pdf', 'memo.pdf']);
  files = unzip(r.f, `${OUT}/z6-${mobile}`);
  const x = sh('python3', ['-c', `import openpyxl;print(len(openpyxl.load_workbook('${OUT}/z6-${mobile}/report.xlsx').sheetnames))`]).stdout.trim();
  ok(JSON.stringify(files) === '["memo.xlsx","report.xlsx"]' && x === '6', `${tag} PDF → Excel: ${files.join(', ')} (report: ${x} sheets)`);
  // Word → PDF (a PDF in the list is refused for this job)
  r = await job('topdf', ['a.docx', 'b.docx', 'memo.pdf']);
  files = unzip(r.f, `${OUT}/z7-${mobile}`);
  ok(JSON.stringify(files) === '["a.pdf","b.pdf"]' && /Word file b/.test(txt(`${OUT}/z7-${mobile}/b.pdf`)) && r.lines.some(l => /memo\.pdf.*✗.*not a Word file/.test(l)), `${tag} Word → PDF: ${files.join(', ')}; the PDF in the list is skipped with a reason`);
  // nothing left open
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length === 0 && window.__pdfstudio.S.sources.length === 0) && await p.isVisible('.tile'), `${tag} after a batch nothing stays open (memory given back)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nbatch: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
