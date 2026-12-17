// Word ↔ PDF (2.27). node tests/word.mjs [base]
// Word → PDF: a .docx made with python-docx (Word's own default template: theme fonts, Title / Heading styles,
// bullets and numbering, bold / italic / colour runs, a Table Grid table, a picture, a page break, header and
// footer, accents and €) opened from the Word ↔ PDF tile → a real PDF with searchable text, matched fonts, the
// picture, the same page count and roughly the same places as LibreOffice's own rendering of the file.
// PDF → Word: Export → Save as Word → a .docx that python-docx and LibreOffice open, with the text, the bold run,
// the table (cells), the picture and the page break; a picture-only page comes over as its picture.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/wordtest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
const py = (code) => sh('python3', ['-c', code]).stdout.trim();
// fixtures
sh('python3', ['-c', `
from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from PIL import Image, ImageDraw
im = Image.new('RGB', (400, 200), (40, 90, 160)); d = ImageDraw.Draw(im); d.rectangle([20, 20, 380, 180], outline=(255, 255, 255), width=6); im.save('${OUT}/pic.png')
doc = Document()
doc.add_heading('Nonconformance Report SMP-0001', 0)
p = doc.add_paragraph('Part ZX100200 was received with a ')
r = p.add_run('small paint scratch'); r.bold = True
p.add_run(' on the front side. '); r2 = p.add_run('Quarantined'); r2.italic = True; r2.font.color.rgb = RGBColor(0xC0, 0x00, 0x00)
p.add_run(' pending review by quality engineering. ' * 4)
doc.add_heading('Findings', level=1)
for t in ['Scratch measured 4 mm long on the sample', 'Label is printed in the wrong size', 'Box 12 affected']: doc.add_paragraph(t, style='List Bullet')
for t in ['Contain the lot', 'Sort all stock', 'Notify the supplier']: doc.add_paragraph(t, style='List Number')
c = doc.add_paragraph('Centred disposition line'); c.alignment = WD_ALIGN_PARAGRAPH.CENTER
t = doc.add_table(rows=3, cols=3); t.style = 'Table Grid'
for i, row in enumerate([['Characteristic', 'Nominal', 'Actual'], ['Bore depth', '1.250', '1.160'], ['Diameter', '0.500', '0.501']]):
    for j, v in enumerate(row): t.cell(i, j).text = v
doc.add_picture('${OUT}/pic.png', width=Inches(2.5))
doc.add_page_break()
doc.add_heading('Page two', level=1)
doc.add_paragraph('Second page text with café, naïve and the € sign.')
sec = doc.sections[0]; sec.footer.paragraphs[0].text = 'Sample report footer'; sec.header.paragraphs[0].text = 'SMP-0001 header'
doc.save('${OUT}/ncr.docx')
`]);
fs.writeFileSync(`${OUT}/old.doc`, 'not really a doc');
if (!fs.existsSync(`${OUT}/lo/ncr.pdf`)) sh('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', `${OUT}/lo`, `${OUT}/ncr.docx`], { timeout: 120000 });
{ // a picture-only page (a scan) + a text page
  const d = await PL.PDFDocument.create(); const img = await d.embedPng(fs.readFileSync(`${OUT}/pic.png`));
  const p1 = d.addPage([612, 792]); p1.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  const p2 = d.addPage([612, 792]); p2.drawText('Inspection notes on page two', { x: 72, y: 700, size: 14, font: await d.embedFont(PL.StandardFonts.HelveticaBold) });
  fs.writeFileSync(`${OUT}/scan.pdf`, await d.save());
}
const words = (f) => [...sh('pdftotext', ['-bbox', f, '-']).stdout.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ x0: +m[1], y0: +m[2], t: m[5] }));

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); if (mobile) await e.tap(); else await e.click(); };
  const pickModal = async (re) => { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 8000 }); for (const bt of await p.$$('#modalActions button')) if (re.test(await bt.textContent())) { await bt.click(); return true; } return false; };
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="word"]');
  ok(/Word ↔ PDF/.test(await p.textContent('.tile[data-tile="word"]')), `${tag} home has a Word ↔ PDF tile`);
  // .doc is refused with a reason
  await tap('.tile[data-tile="word"]');
  let [fc] = await Promise.all([p.waitForEvent('filechooser'), pickModal(/Word → PDF/)]);
  await fc.setFiles(`${OUT}/old.doc`); await p.waitForTimeout(500);
  ok(/old Word file \(\.doc\)/.test(await p.textContent('#toast')), `${tag} an old .doc is refused with a reason: “${(await p.textContent('#toast')).trim()}”`);
  // Word → PDF
  await tap('.tile[data-tile="word"]');
  [fc] = await Promise.all([p.waitForEvent('filechooser'), pickModal(/Word → PDF/)]);
  const t0 = Date.now(); await fc.setFiles(`${OUT}/ncr.docx`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0 && window.__pdfstudio.S.fileName === 'ncr.pdf', null, { timeout: 30000 });
  const ms = Date.now() - t0; await p.waitForTimeout(900);
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 2, `${tag} ncr.docx → ncr.pdf, 2 pages like Word's (${ms} ms); toast “${(await p.textContent('#toast')).trim().slice(0, 80)}”`);
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const pdf = `${OUT}/ncr-${mobile ? 't' : 'd'}.pdf`; await dl.saveAs(pdf); await p.click('#sheetClose').catch(() => { });
  const txt = sh('pdftotext', ['-layout', pdf, '-']).stdout;
  const want = ['Nonconformance Report SMP-0001', 'small paint scratch', 'Quarantined', '• Scratch measured 4 mm long on the sample', '1. Contain the lot', '3. Notify the supplier', 'Centred disposition line', 'Characteristic', '1.250', '0.501', 'Page two', 'café, naïve and the € sign', 'SMP-0001 header', 'Sample report footer'];
  const missing = want.filter(w => !txt.replace(/\s+/g, ' ').includes(w));
  ok(!missing.length, `${tag} the PDF's text is real and complete (pdftotext): ${missing.length ? 'missing ' + missing.join(' | ') : want.length + ' checks'}`);
  ok((txt.match(/Sample report footer/g) || []).length === 2 && (txt.match(/SMP-0001 header/g) || []).length === 2, `${tag} header and footer on both pages`);
  const pp = txt.split('\f'); ok(/Page two/.test(pp[1] || '') && !/Page two/.test(pp[0]), `${tag} the page break is kept (“Page two” starts page 2)`);
  const fonts = sh('pdffonts', [pdf]).stdout;
  ok(/Carlito/i.test(fonts), `${tag} Calibri → Carlito (same widths): ${fonts.split('\n').slice(2).map(l => l.split(/\s+/)[0]).filter(Boolean).join(', ')}`);
  ok(+py(`import subprocess;print(len([l for l in subprocess.run(['pdfimages','-list','${pdf}'],capture_output=True,text=True).stdout.splitlines()[2:] if l.strip()]))`) >= 1, `${tag} the picture is in the PDF`);
  // where things land, against LibreOffice's rendering of the same .docx
  const A = words(pdf), R = words(`${OUT}/lo/ncr.pdf`);
  const near = (t) => { const a = A.find(w => w.t === t), r = R.find(w => w.t === t); return a && r ? Math.max(Math.abs(a.x0 - r.x0), Math.abs(a.y0 - r.y0)) : 999; };
  const off = ['Nonconformance', 'Findings', 'Centred', 'Characteristic', 'Diameter'].map(t => [t, near(t)]);
  ok(off.every(([, d]) => d < 24), `${tag} layout close to LibreOffice's (max offset per word: ${off.map(([t, d]) => t + ' ' + d.toFixed(0)).join(', ')} pt)`);

  // PDF → Word (the converted document, as it is now)
  const [dw] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), (async () => { await p.evaluate(() => { window.__pdfstudio.Panels.action('word'); }); await p.click('#sheet [data-act=\"export-go\"]'); const bt = await p.waitForSelector('#sheet[data-kind="file-save"] [data-act="save-download"]', { timeout: 30000 }).catch(() => null); if (bt) await bt.click(); })()]);
  const docx = `${OUT}/back-${mobile ? 't' : 'd'}.docx`; await dw.saveAs(docx);
  ok(/\.docx$/.test(dw.suggestedFilename()), `${tag} Save as Word gives ${dw.suggestedFilename()}`);
  const info = JSON.parse(py(`
import docx, json
d = docx.Document('${docx}')
ps = [p.text for p in d.paragraphs]
bold = [r.text for p in d.paragraphs for r in p.runs if r.bold]
tbl = [[c.text for c in r.cells] for t in d.tables for r in t.rows]
pics = len(d.inline_shapes) + d.element.body.xml.count('<wp:anchor')  # (2.48.0: a page laid out as it is anchors its pictures)
brk = sum(1 for p in d.paragraphs for r in p.runs if 'w:br' in r._r.xml and 'type="page"' in r._r.xml)
fonts = sorted({r.font.name for p in d.paragraphs for r in p.runs if r.font.name})
print(json.dumps({'listed': sum(1 for p in d.paragraphs if '<w:numPr' in p._p.xml or p.style.name.startswith('List')), 'ps': ps, 'bold': bold, 'tbl': tbl, 'pics': pics, 'brk': brk, 'fonts': fonts}))`) || '{}');
  const all = (info.ps || []).join('\n'), listed = info.listed;
  ok(/Nonconformance Report SMP-0001/.test(all) && /pending review by quality engineering/.test(all) && /Second page text with café, naïve and the € sign\./.test(all), `${tag} .docx opens in python-docx with the text (${(info.ps || []).length} paragraphs)`);
  ok((info.bold || []).some(t => /small paint scratch/.test(t)), `${tag} bold run kept (${(info.bold || []).slice(0, 4).join(' | ')})`);
  ok(JSON.stringify(info.tbl) === JSON.stringify([['Characteristic', 'Nominal', 'Actual'], ['Bore depth', '1.250', '1.160'], ['Diameter', '0.500', '0.501']]), `${tag} the table comes back as a Word table: ${JSON.stringify(info.tbl)}`);
  ok(info.pics >= 1 && info.brk >= 1, `${tag} picture (${info.pics}) and page break (${info.brk}) kept; fonts named ${JSON.stringify(info.fonts)}`);
  ok(/Scratch measured/.test(all) && /Contain the lot/.test(all) && (/•\s*Scratch measured/.test(all) || listed >= 2), `${tag} bullets and numbers come back as a list (${listed} list items)`);
  sh('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', `${OUT}/lo-back-${mobile ? 't' : 'd'}`, docx], { timeout: 120000 });
  const lb = sh('pdftotext', [`${OUT}/lo-back-${mobile ? 't' : 'd'}/back-${mobile ? 't' : 'd'}.pdf`, '-']).stdout;
  ok(/Nonconformance Report/.test(lb) && /Diameter/.test(lb), `${tag} LibreOffice opens the .docx too`);

  // a picture-only page comes over as its picture
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.setInputFiles('#fileOpen', `${OUT}/scan.pdf`); await pickModal(/Open as new/); await p.waitForFunction(() => window.__pdfstudio.S.fileName === 'scan.pdf'); await p.waitForTimeout(600);
  const [d2] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), (async () => { await p.evaluate(() => { window.__pdfstudio.Panels.action('word'); }); await p.click('#sheet [data-act=\"export-go\"]'); const bt = await p.waitForSelector('#sheet[data-kind="file-save"] [data-act="save-download"]', { timeout: 30000 }).catch(() => null); if (bt) await bt.click(); })()]);
  const sd = `${OUT}/scan-${mobile ? 't' : 'd'}.docx`; await d2.saveAs(sd);
  const si = JSON.parse(py(`import docx,json;d=docx.Document('${sd}');print(json.dumps({'pics':len(d.inline_shapes),'w':[round(s.width.pt) for s in d.inline_shapes],'t':'\\n'.join(p.text for p in d.paragraphs)}))`) || '{}');
  ok(si.pics === 1 && Math.abs(si.w[0] - 612) < 2 && /Inspection notes on page two/.test(si.t), `${tag} a scanned page comes over as its picture (${si.pics}, ${si.w} pt wide); the text page as text`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nword: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
