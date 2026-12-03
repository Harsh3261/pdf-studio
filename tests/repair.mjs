// Repair damaged PDFs (2.29). node tests/repair.mjs [base]
// Damaged copies of real files (reportlab, LibreOffice, pdf-lib with object streams): junk in front, cut short
// (truncated), a wrong startxref, a zeroed cross-reference table, the trailer gone. Opening each one repairs it on
// the device, opens the pages, and says what happened; the saved file is clean (qpdf --check) and carries the
// original text (pdftotext). A file that is not a PDF at all is refused with a reason; an intact file is untouched.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/repairtest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
// fixtures
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
c = canvas.Canvas('${OUT}/good.pdf', pagesize=letter)
for i in range(1, 7):
    c.setFont('Helvetica-Bold', 20); c.drawString(72, 700, f'Inspection record page {i}')
    c.setFont('Helvetica', 12)
    for k in range(20): c.drawString(72, 660 - k * 18, f'Line {k+1} of page {i}: bore depth measured {1.2 + k/100:.3f} in')
    c.showPage()
c.save()
b = open('${OUT}/good.pdf','rb').read()
open('${OUT}/prefix.pdf','wb').write(b'From: scanner@plant\\r\\nContent-Type: application/pdf\\r\\n\\r\\n' + b)
open('${OUT}/trunc.pdf','wb').write(b[:int(len(b)*0.8)])
i = b.rfind(b'startxref'); open('${OUT}/badxref.pdf','wb').write(b[:i] + b'startxref\\n999999\\n%%EOF\\n')
x = b.find(b'\\nxref'); e = b.find(b'trailer', x); open('${OUT}/zeroxref.pdf','wb').write(b[:x] + b'\\n' + b'0'*(e-x-1) + b[e:])
j = b.rfind(b'endobj') + 6; open('${OUT}/notrailer.pdf','wb').write(b[:j] + b'\\n')
open('${OUT}/notpdf.pdf','wb').write(b'<html><body>Sorry, the file you requested was not found.</body></html>')
`]);
if (!fs.existsSync(`${OUT}/lo.pdf`)) {
  fs.writeFileSync(`${OUT}/lo.html`, '<html><body><h1>Supplier audit</h1>' + Array.from({ length: 60 }, (_, i) => `<p>Finding ${i + 1}: documented and closed</p>`).join('') + '</body></html>');
  sh('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', OUT, `${OUT}/lo.html`], { timeout: 120000 });
}
{ const b = fs.readFileSync(`${OUT}/lo.pdf`); fs.writeFileSync(`${OUT}/lo-trunc.pdf`, b.subarray(0, Math.floor(b.length * 0.85))); }
{ // pdf-lib (object streams: the catalog and pages are packed), its end cut off
  const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
  const d = await PL.PDFDocument.create(), F = await d.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) { const p = d.addPage([612, 792]); p.drawText(`Packed page ${i}`, { x: 72, y: 700, size: 18, font: F }); }
  const b = Buffer.from(await d.save({ useObjectStreams: true })); fs.writeFileSync(`${OUT}/ostm.pdf`, b); fs.writeFileSync(`${OUT}/ostm-trunc.pdf`, b.subarray(0, b.length - 150));
}
const pdfjsFails = (f) => /Error|Couldn't/i.test(sh('pdfinfo', [f]).stderr);
const CASES = [
  ['prefix.pdf', 6, 'junk in front', null, (t) => /Line 20 of page 6/.test(t)],
  ['trunc.pdf', 6, 'cut short (80 %)', /cut short/, (t) => /Line 20 of page 1/.test(t)],
  ['badxref.pdf', 6, 'wrong startxref', null, (t) => /Line 20 of page 6/.test(t)],
  ['zeroxref.pdf', 6, 'xref zeroed', /rebuilt/, (t) => /Line 20 of page 6/.test(t)],
  ['notrailer.pdf', 6, 'trailer gone', /cut short|rebuilt/, (t) => /Line 20 of page 6/.test(t)],
  ['lo-trunc.pdf', +(/Pages:\s+(\d+)/.exec(sh('pdfinfo', [`${OUT}/lo.pdf`]).stdout)?.[1] || 0), 'LibreOffice file cut short', /page list was lost/, (t) => /Supplier audit/.test(t) && /Finding 40/.test(t)],
  ['ostm-trunc.pdf', 3, 'object-stream file cut short', /cut short/, (t) => /Packed page 1/.test(t) && /Packed page 3/.test(t)],
];

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  const open = async (f) => {
    await p.evaluate(() => { const m = window.__pdfstudio; m.S.dirty = false; if (m.S.pages.length) m.Panels.action('close'); });
    await p.waitForTimeout(200); for (const bt of await p.$$('#modalActions button')) if (/Close|Discard/.test(await bt.textContent())) { await bt.click(); break; }
    await p.waitForTimeout(200);
    await p.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await p.setInputFiles('#fileOpen', `${OUT}/${f}`);
    await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0 || /could not be opened/.test(document.querySelector('#toast').textContent), null, { timeout: 30000 }).catch(() => { });
    await p.waitForFunction(() => /damaged|could not be opened/.test(document.querySelector('#toast').textContent), null, { timeout: 4000 }).catch(() => { });
    return { pages: await p.evaluate(() => window.__pdfstudio.S.pages.length), toast: (await p.textContent('#toast')).trim() };
  };
  const save = async (name) => {
    await p.click('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 });
    if (!/Ready/.test(await p.textContent('.save-status'))) return null;
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
    const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); return f;
  };
  for (const [f, n, what, sayRe, textOk] of CASES) {
    const broken = pdfjsFails(`${OUT}/${f}`);
    const r = await open(f);
    // (null: damage pdf.js reads past on its own – it opens as it is, and saving writes a clean file)
    ok(r.pages === n && (sayRe ? /was damaged and has been repaired/.test(r.toast) && sayRe.test(r.toast) : !/could not/.test(r.toast)), `${tag} ${what} (${f}${broken ? ', unreadable to poppler' : ''}): opens with ${r.pages}/${n} pages – “${r.toast.slice(0, 160)}”`);
    const s = await save(`rep-${mobile ? 't' : 'd'}-${f}`);
    const t = s ? sh('pdftotext', [s, '-']).stdout : '', q = s ? sh('qpdf', ['--check', s]).stdout : '';
    ok(s && /No syntax or stream encoding errors/.test(q) && textOk(t), `${tag} ${what}: the saved copy is clean (qpdf) and has the text back`);
  }
  // not a PDF: refused, with a reason
  const np = await open('notpdf.pdf');
  ok(np.pages === 0 && /could not be opened/.test(np.toast) && /not a PDF file/.test(np.toast), `${tag} not a PDF: refused – “${np.toast}”`);
  // an intact file is not touched
  const g = await open('good.pdf');
  ok(g.pages === 6 && !/damaged/.test(g.toast) && await p.evaluate(() => !window.__pdfstudio.S.sources.some(s => s.repaired)), `${tag} an intact file opens as it is (no repair)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nrepair: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
