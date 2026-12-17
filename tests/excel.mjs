// PDF → Excel (2.31). node tests/excel.mjs [base]
// A report PDF (title, label … value lines, a table with right-aligned numbers in several formats over two pages),
// LibreOffice's ruled-table PDF and a picture-only page → .xlsx: one sheet per page, table cells in their own
// columns row for row, numbers as numbers keeping their decimals (1.250 shown 1.250), negatives in brackets,
// thousands separators, part numbers like 007 kept as text, bold kept; openpyxl and LibreOffice read it.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/exceltest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from PIL import Image
c = canvas.Canvas('${OUT}/report.pdf', pagesize=letter)
c.setFont('Helvetica-Bold', 16); c.drawString(72, 740, 'Receiving inspection – lot 2611')
c.setFont('Helvetica', 11); c.drawString(72, 712, 'Part no.:'); c.drawString(160, 712, 'AT401736'); c.drawString(72, 696, 'Supplier:'); c.drawString(160, 696, 'Acme Machining')
heads = ['Item', 'Characteristic', 'Nominal', 'Measured', 'Deviation', 'Cost']
xs = [72, 120, 300, 370, 440, 510]
c.setFont('Helvetica-Bold', 10)
for x, h in zip(xs, heads): c.drawString(x, 660, h)
rows = [['001', 'Bore depth', '1.250', '1.160', '(0.090)', '1,250.50'], ['002', 'Diameter', '0.500', '0.501', '0.001', '12.5%'], ['003', 'Length', '40.0', '40.05', '0.05', '$1,200']]
c.setFont('Helvetica', 10)
for i, r in enumerate(rows):
    y = 644 - i * 16
    for k, (x, v) in enumerate(zip(xs, r)):
        if k >= 2: c.drawRightString(x + 50, y, v)
        else: c.drawString(x, y, v)
c.drawString(72, 560, 'Disposition: use as is, pending engineering review of the bore depth deviation.')
c.showPage()
c.setFont('Helvetica-Bold', 10)
for x, h in zip(xs, heads): c.drawString(x, 740, h)
c.setFont('Helvetica', 10)
for i in range(30):
    y = 724 - i * 16
    for k, (x, v) in enumerate(zip(xs, [f'{i+4:03d}', f'Feature {i+4}', '10.000', f'{10 + i/1000:.3f}', f'{i/1000:.3f}', f'{(i+1)*10}'])):
        if k >= 2: c.drawRightString(x + 50, y, v)
        else: c.drawString(x, y, v)
c.showPage()
Image.new('RGB', (300, 400), (90, 90, 90)).save('${OUT}/scan.png'); c.drawImage('${OUT}/scan.png', 0, 0, 612, 792); c.showPage()
c.save()`]);

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { window.showOpenFilePicker = undefined; });
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="excel"]');
  ok(/Excel ↔ PDF/.test(await p.textContent('.tile[data-tile="excel"]')), `${tag} home has an Excel ↔ PDF tile`);
  const dlP = p.waitForEvent('download', { timeout: 60000 });
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), (async () => { const t = await p.$('.tile[data-tile="excel"]'); if (mobile) await t.tap(); else await t.click(); const b = await p.waitForSelector('#modalActions button:has-text("PDF → Excel")'); if (mobile) await b.tap(); else await b.click(); })()]);
  await fc.setFiles(`${OUT}/report.pdf`);
  await p.click("#sheet [data-act=\"export-go\"]");
  const mb = await p.waitForSelector('#sheet[data-kind="file-save"] [data-act="save-download"]', { timeout: 30000 }).catch(() => null); if (mb) await mb.click();
  const dl = await dlP; const f = `${OUT}/report-${mobile ? 't' : 'd'}.xlsx`; await dl.saveAs(f);
  ok(dl.suggestedFilename() === 'report.xlsx', `${tag} the tile opens the PDF and gives ${dl.suggestedFilename()}`);
  const info = JSON.parse(sh('python3', ['-c', `
import openpyxl, json
wb = openpyxl.load_workbook('${f}')
out = {'sheets': wb.sheetnames}
ws = wb['Page 1']
rows = [[c.value for c in r] for r in ws.iter_rows()]
out['p1'] = rows
hi = next(i for i, r in enumerate(rows) if 'Characteristic' in r)
out['head'] = rows[hi]; out['r1'] = rows[hi + 1]; out['r3'] = rows[hi + 3]
out['fmt'] = ws.cell(row=hi + 2, column=rows[hi].index('Nominal') + 1).number_format
out['bold'] = ws.cell(row=hi + 1, column=1).font.b
out['titleBold'] = ws.cell(row=1, column=1).font.b
p2 = [[c.value for c in r] for r in wb['Page 2'].iter_rows()]
out['p2n'] = len([r for r in p2 if r and r[0] and str(r[0]).isdigit()]); out['p2last'] = p2[-1]
out['p3'] = [[c.value for c in r] for r in wb['Page 3'].iter_rows()]
print(json.dumps(out, default=str))`]).stdout || '{}');
  ok(JSON.stringify(info.sheets) === '["Page 1","Page 2","Page 3"]', `${tag} one sheet per page: ${info.sheets}`);
  const H = info.head || [];
  ok(H.filter(Boolean).join('|') === 'Item|Characteristic|Nominal|Measured|Deviation|Cost' && info.bold === true && info.titleBold === true, `${tag} table heading in its own columns, bold: ${H.filter(Boolean).join(' | ')}`);
  const r1 = info.r1 || [], r3 = info.r3 || [], ci = (h) => H.indexOf(h);
  ok(r1[ci('Item')] === '001' && r1[ci('Nominal')] === 1.25 && r1[ci('Measured')] === 1.16 && r1[ci('Deviation')] === -0.09 && r1[ci('Cost')] === 1250.5, `${tag} row 1: ${JSON.stringify(r1)} (“001” text, 1.250, (0.090) → −0.09, 1,250.50 → 1250.5)`);
  ok(r3[ci('Cost')] === 1200 && info.fmt === '0.000', `${tag} $1,200 → 1200; 1.250 shown with 3 decimals (format ${info.fmt})`);
  ok((info.p1 || []).some(r => r.includes('Part no.:') && r.includes('AT401736')) && (info.p1 || []).some(r => r.some(v => /^Disposition: use as is/.test(String(v)))), `${tag} label … value and the sentence come over`);
  ok(info.p2n === 30 && (info.p2last || []).includes(10.029), `${tag} page 2: 30 table rows, numbers (${JSON.stringify(info.p2last)})`);
  ok(/no text on this page/.test(JSON.stringify(info.p3)), `${tag} the picture-only page says so`);
  sh('soffice', ['--headless', '--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,true', '--outdir', `${OUT}/lo-${mobile ? 't' : 'd'}`, f], { timeout: 120000 }); // values as shown
  const csv = fs.readFileSync(`${OUT}/lo-${mobile ? 't' : 'd'}/report-${mobile ? 't' : 'd'}.csv`, 'utf8');
  ok(/Bore depth/.test(csv) && /1\.250,1\.160,-0\.090,1250\.50/.test(csv) && /12\.50%/.test(csv), `${tag} LibreOffice shows it as written: ${csv.split('\n').find(l => /^001/.test(l))} / ${csv.split('\n').find(l => /^002/.test(l))}`);
  // Export → Save as Excel on LibreOffice's ruled table (from the Word test, if present)
  if (fs.existsSync('/tmp/wordtest/lo/ncr.pdf')) {
    await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
    await p.setInputFiles('#fileOpen', '/tmp/wordtest/lo/ncr.pdf');
    for (const bt of await p.$$('#modalActions button')) if (/Open as new/.test(await bt.textContent())) { await bt.click(); break; }
    await p.waitForFunction(() => window.__pdfstudio.S.fileName === 'ncr.pdf'); await p.waitForTimeout(600);
    const [d2] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), (async () => { await p.evaluate(() => { window.__pdfstudio.Panels.action('excel'); }); await p.click('#sheet [data-act=\"export-go\"]'); const bt = await p.waitForSelector('#sheet[data-kind="file-save"] [data-act="save-download"]', { timeout: 30000 }).catch(() => null); if (bt) await bt.click(); })()]);
    const f2 = `${OUT}/ncr-${mobile ? 't' : 'd'}.xlsx`; await d2.saveAs(f2);
    const t = JSON.parse(sh('python3', ['-c', `import openpyxl,json;ws=openpyxl.load_workbook('${f2}')['Page 1'];rows=[[c.value for c in r if c.value is not None] for r in ws.iter_rows()];print(json.dumps([r for r in rows if r and r[0] in ('Characteristic','Bore depth','Diameter')], default=str))`]).stdout || '[]');
    ok(JSON.stringify(t) === JSON.stringify([['Characteristic', 'Nominal', 'Actual'], ['Bore depth', 1.25, 1.16], ['Diameter', 0.5, 0.501]]), `${tag} Export → Save as Excel, LibreOffice table: ${JSON.stringify(t)}`);
  }
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nexcel: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
