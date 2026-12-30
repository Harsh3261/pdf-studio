// Excel → PDF (2.36). node tests/xlpdf.mjs [base]
// Home → Excel ↔ PDF → Excel → PDF with a QA workbook: merged + filled title, borders, wrapped text, number / date /
// percent / currency formats, a red result, a header and footer with page numbers, a picture (drawn since 3.13.0; it was only named before), a
// 180-row sheet with title rows repeated on every page, a hidden column and a hidden sheet (left out), an empty sheet
// (said), a 20-column sheet (turned to landscape and fitted). Checked in the saved PDF: page sizes, text as Excel
// shows it (no raw date serials), fonts embedded, colours. Also: a CSV (text kept as typed, gridlines), formulas
// with and without saved results, an old .xls refused with a reason.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/xlpdftest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
const py = (code) => sh('python3', ['-c', code], { cwd: OUT });
let r = py(`
import openpyxl, datetime
from openpyxl.styles import Font, PatternFill, Border, Side, Alignment
from openpyxl.drawing.image import Image as XLImage
from PIL import Image
wb=openpyxl.Workbook(); ws=wb.active; ws.title='Inspection'
thin=Side(style='thin', color='000000'); med=Side(style='medium', color='1F4E79')
ws.merge_cells('A1:F1'); ws['A1']='Receiving Inspection \\u2013 Lot 4471'; ws['A1'].font=Font(name='Calibri', size=14, bold=True, color='FFFFFF'); ws['A1'].fill=PatternFill('solid', fgColor='1F4E79'); ws['A1'].alignment=Alignment(horizontal='center', vertical='center'); ws.row_dimensions[1].height=24
ws['A2']='Inspected'; ws['B2']=datetime.date(2026,12,3); ws['B2'].number_format='yyyy-mm-dd'; ws['D2']='Yield'; ws['E2']=0.9625; ws['E2'].number_format='0.0%'
for j,h in enumerate(['#','Characteristic','Nominal','Tol \\u00b1','Measured','Result'],1):
    c=ws.cell(row=3,column=j,value=h); c.font=Font(bold=True); c.fill=PatternFill('solid', fgColor='D9E1F2'); c.border=Border(left=thin,right=thin,top=med,bottom=med); c.alignment=Alignment(horizontal='center')
data=[(1,'Bore diameter',25.0,0.013,25.0125,'OK'),(2,'Overall length',120.0,0.2,120.15,'OK'),(3,'Thread pitch diameter (6g) measured with thread wires',10.863,0.05,10.851,'OK'),(4,'Surface finish Ra',0.8,0.0,0.92,'NG')]
for i,row in enumerate(data,4):
    for j,v in enumerate(row,1):
        c=ws.cell(row=i,column=j,value=v); c.border=Border(left=thin,right=thin,top=thin,bottom=thin)
        if j in (3,4,5): c.number_format='0.000'
        if j==2: c.alignment=Alignment(wrap_text=True, vertical='top')
    if row[5]=='NG': ws.cell(row=i,column=6).font=Font(color='C00000', bold=True)
for k,w in zip('ABCDEF',[5,28,11,9,11,9]): ws.column_dimensions[k].width=w
ws.row_dimensions[6].height=30
ws['A9']='Total cost'; ws['C9']=1234.5; ws['C9'].number_format='$#,##0.00'
ws['A10']='This note is long enough to run on into the empty cells to its right without wrapping.'
ws.oddHeader.right.text='Doc DOC-012 Rev C'; ws.oddFooter.left.text='&A'; ws.oddFooter.right.text='Page &P of &N'
Image.new('RGB',(60,30),'red').save('logo.png'); ws.add_image(XLImage('logo.png'),'H2')
ws2=wb.create_sheet('Data'); ws2.append(['Serial','Date','Hidden col','Diameter','Pass'])
for i in range(1,181): ws2.append([f'SN-{i:04d}', datetime.date(2026,1,1)+datetime.timedelta(days=i), 'SECRETCOL', 25+((i%7)-3)*0.001, i%13!=0])
for row in ws2.iter_rows(min_row=2, min_col=2, max_col=2):
    for c in row: c.number_format='d-mmm-yy'
for row in ws2.iter_rows(min_row=2, min_col=4, max_col=4):
    for c in row: c.number_format='0.000'
ws2.column_dimensions['C'].hidden=True; ws2.print_title_rows='1:1'; ws2.print_options.gridLines=True
ws3=wb.create_sheet('Hidden'); ws3['A1']='HIDDENSHEETTEXT'; ws3.sheet_state='hidden'
wb.create_sheet('Blank')
wide=wb.create_sheet('Wide')
for j in range(1,21): wide.cell(row=1,column=j,value=f'Col{j}'); wide.cell(row=2,column=j,value=j*1.5)
wb.save('qa.xlsx')
wb=openpyxl.Workbook(); ws=wb.active; ws.title='Calc'
ws['A1']='Qty'; ws['B1']='Price'; ws['C1']='Total'; ws.append([3,2.5,'=A2*B2']); ws.append([4,1.25,'=A3*B3']); ws['C4']='=SUM(C2:C3)'
wb.save('calc.xlsx')
open('plain.csv','w').write('Part,Qty,Price\\nBolt M12,"1,200",0.35\\nNut M12,800,0.12\\n')
open('old.xls','wb').write(b'\\xd0\\xcf\\x11\\xe0' + b'\\0'*600)
`);
if (r.status) { console.log(r.stderr); process.exit(1); }
fs.mkdirSync(`${OUT}/lo`, { recursive: true });
sh('soffice', ['--headless', '--convert-to', 'xlsx', '--outdir', `${OUT}/lo`, `${OUT}/calc.xlsx`]); // LibreOffice saves the formulas' results
const FMT = [
 [1234.5678,'General','1234.5678'],[0.1+0.2,'General','0.3'],[123456789012,'General','1.23457E+11'],[1/3,'General','0.333333333'],
 [1234.5,'0.00','1234.50'],[1234.5,'#,##0.00','1,234.50'],[-1234.5,'#,##0.00','-1,234.50'],[1234567,'#,##0','1,234,567'],
 [0.256,'0%','26%'],[0.256,'0.0%','25.6%'],[-5,'#,##0 ;(#,##0)','(5)'],[5,'#,##0 ;(#,##0)','5 '],
 [1234.5,'$#,##0.00','$1,234.50'],[1234.5,'[$€-407] #,##0.00','€ 1,234.50'],[0,'0.00;-0.00;"zero"','zero'],
 [45000,'m/d/yyyy','3/15/2023'],[45000,'yyyy-mm-dd','2023-03-15'],[45000,'d-mmm-yy','15-Mar-23'],[45000.75,'h:mm AM/PM','6:00 PM'],
 [45000.5,'yyyy-mm-dd hh:mm:ss','2023-03-15 12:00:00'],[1.5,'[h]:mm','36:00'],[0.0006944,'mm:ss','01:00'],
 [12345.678,'0.00E+00','1.23E+04'],[0.75,'# ?/?','3/4'],[1.25,'# ??/??','1 1/4'],[25.0125,'0.000','25.013'],[25.0125,'0.0##','25.013'],[25.1,'0.0##','25.1'],
 [5,'"Qty: "0','Qty: 5'],[1234,'0000','1234'],[7,'000','007'],[5551234,'000-0000','555-1234'],[0.5,'#.00','.50'],[1500000,'#,##0,,"M"','2M'],[1500,'#,##0.0,"k"','1.5k'],
 ['abc','@','abc'],['abc','0.00;-0.00;0;"Text: "@','Text: abc'],[-3,'0;[Red]-0','-3'],[true,'General','TRUE'],[44927,'mmmm d, yyyy','January 1, 2023'],[44927,'dddd','Sunday'],[1,'d/m/yyyy','1/1/1900'],[60,'yyyy-mm-dd','1900-02-29'],[61,'yyyy-mm-dd','1900-03-01'],
 [3.14159,'0.00_);(0.00)','3.14 '],[-3.14159,'0.00_);(0.00)','(3.14)'],[0.5,'0.0 %','50.0 %'],[1e-12,'General','1E-12'],
];
const pages = (f) => sh('pdftotext', ['-layout', f, '-']).stdout.split('\f');

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); if (mobile) await e.tap(); else await e.click(); };
  const pickModal = async (re) => { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 8000 }); for (const bt of await p.$$('#modalActions button')) if (re.test(await bt.textContent())) { await bt.click(); return true; } return false; };
  const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return f; };
  const viaTile = async (file) => { await p.goto(BASE); await p.waitForSelector('.tile[data-tile="excel"]'); await tap('.tile[data-tile="excel"]'); const [fc] = await Promise.all([p.waitForEvent('filechooser'), pickModal(/Excel → PDF/)]); await fc.setFiles(file); };
  const toastText = async () => (await p.textContent('#toast')).trim();

  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="excel"]');
  // Excel's number formats (built-in and custom)
  const bad = await p.evaluate(async (cases) => { const { formatValue: F } = await import('./js/xlpdf.js?v=' + window.__pdfstudio.version); return cases.filter(([v, c, e]) => F(v, c).text !== e).map(([v, c, e]) => `${v} ${c} → ${F(v, c).text} (want ${e})`); }, FMT);
  ok(!bad.length, `${tag} ${FMT.length - bad.length}/${FMT.length} number / date / time / fraction / scientific formats as Excel shows them ${bad.join(' | ')}`);
  ok(/Excel ↔ PDF/.test(await p.textContent('.tile[data-tile="excel"]')), `${tag} home has an Excel ↔ PDF tile`);
  // .xls refused
  await viaTile(`${OUT}/old.xls`); await p.waitForTimeout(600);
  ok(/old Excel file \(\.xls\)/.test(await toastText()), `${tag} an old .xls is refused with a reason: “${await toastText()}”`);
  // the QA workbook
  const t0 = Date.now(); await viaTile(`${OUT}/qa.xlsx`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0 && window.__pdfstudio.S.fileName === 'qa.pdf', null, { timeout: 60000 });
  const ms = Date.now() - t0; await p.waitForTimeout(600);
  const tt = await toastText();
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 7, `${tag} qa.xlsx → qa.pdf, 7 pages, in ${(ms / 1000).toFixed(1)} s`);
  ok(/“Inspection” 1 page/.test(tt) && /“Data” 5 pages/.test(tt) && /“Wide” 1 page, landscape, fitted at \d+%, gridlines added/.test(tt) && /Empty, left out: “Blank”/.test(tt) && !/not drawn/.test(tt), `${tag} it says what it did and what it left out: “${tt.slice(0, 220)}…”`);
  const f = await save(`qa-${mobile ? 't' : 'd'}.pdf`);
  const P = pages(f);
  ok(sh('pdfimages', ['-list', '-f', '1', '-l', '1', f]).stdout.trim().split('\n').length > 2, `${tag} the picture on sheet 1 is drawn`);
  const sizes = sh('pdfinfo', ['-f', '1', '-l', '7', f]).stdout.match(/Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)/g).map(s => s.replace(/.*size:\s+/, ''));
  ok(sizes.slice(0, 6).every(s => s === '612 x 792') && sizes[6] === '792 x 612', `${tag} Letter portrait, the wide sheet landscape (${[...new Set(sizes)].join(', ')})`);
  const p1 = P[0].replace(/[ \t]+/g, ' ');
  const want1 = ['Receiving Inspection – Lot 4471', '2026-12-03', '96.3%', '25.013', '120.150', '$1,234.50', 'NG', 'Doc DOC-012 Rev C', 'Page 1 of 7', 'without wrapping.']; // (&N counts the pages of all sheets that are printed, as Excel does for a whole workbook)
  ok(want1.every(w => p1.includes(w)), `${tag} sheet 1 reads as Excel shows it: ${want1.filter(w => p1.includes(w)).length}/${want1.length} (${want1.filter(w => !p1.includes(w)).join(', ') || 'merged title, ISO date, %, 3 decimals rounded half up, $, header, footer, long note'})`);
  ok(/Thread pitch diameter \(6g\)\s*\n[\s3]*measured with thread wires/.test(P[0]), `${tag} wrapped text wraps inside its cell`);
  const dataP = P.slice(1, 6);
  ok(dataP.every(t => /^\s*Serial\s+Date\s+Diameter\s+Pass/m.test(t)) && /2-Jan-26/.test(dataP[0]) && /SN-0180/.test(dataP[4]) && /FALSE/.test(dataP[0]), `${tag} 180 rows over 5 pages, the title row repeated on each, dates as d-mmm-yy`);
  const all = P.join('\n');
  ok(!/SECRETCOL|HIDDENSHEETTEXT|Hidden col/.test(all) && !/\b46024\b/.test(all), `${tag} the hidden column and hidden sheet are left out; no raw date serials`);
  ok(/Col1\b[\s\S]*Col20\b/.test(P[6]) && /\b30\b/.test(P[6]), `${tag} all 20 columns of the wide sheet on one landscape page`);
  const fonts = sh('pdffonts', [f]).stdout.split('\n').slice(2).filter(Boolean);
  ok(fonts.length >= 2 && fonts.every(l => /\byes\b/.test(l.split(/\s+/).slice(-5).join(' '))), `${tag} fonts embedded (${fonts.map(l => l.split(/\s+/)[0].replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '')).join(', ')})`);
  // colours: the title band navy with white text; NG red
  sh('pdftoppm', ['-r', '72', '-f', '1', '-l', '1', '-png', '-singlefile', f, `${OUT}/p1-${mobile ? 't' : 'd'}`]);
  const bbox = sh('pdftotext', ['-bbox', '-f', '1', '-l', '1', f, '-']).stdout;
  const ng = /xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">NG</.exec(bbox), ti = /xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">Receiving</.exec(bbox);
  const col = JSON.parse(py(`
from PIL import Image
im=Image.open('p1-${mobile ? 't' : 'd'}.png').convert('RGB')
def box(x0,y0,x1,y1): return [im.getpixel((x,y)) for x in range(int(x0),int(x1)+1) for y in range(int(y0),int(y1)+1)]
ng=box(${ng?.[1]},${ng?.[2]},${ng?.[3]},${ng?.[4]}); ti=box(${ti?.[1]} - 30,${ti?.[2]},${ti?.[1]} - 5,${ti?.[4]})
import json
print(json.dumps({'red': sum(1 for p in ng if p[0]>150 and p[1]<80 and p[2]<80), 'navy': sum(1 for p in ti if abs(p[0]-0x1f)<12 and abs(p[1]-0x4e)<12 and abs(p[2]-0x79)<12), 'n': len(ti)}))`).stdout || '{}');
  ok(col.red > 10 && col.navy > col.n * 0.8, `${tag} colours kept: “NG” red (${col.red} px), title band navy (${col.navy}/${col.n} px)`);
  // a CSV, opened straight from the Open button
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/plain.csv`);
  await p.waitForFunction(() => window.__pdfstudio.S.fileName === 'plain.pdf' && window.__pdfstudio.S.pages.length === 1, null, { timeout: 30000 });
  await p.waitForTimeout(500);
  const fc = await save(`plain-${mobile ? 't' : 'd'}.pdf`);
  const pc = pages(fc)[0];
  ok(/Bolt M12\s+1,200\s+0\.35/.test(pc), `${tag} a CSV: text kept as typed (“1,200”, “0.35”)`);
  // formulas without saved results, then with
  await viaTile(`${OUT}/calc.xlsx`);
  await p.waitForFunction(() => window.__pdfstudio.S.fileName === 'calc.pdf', null, { timeout: 30000 }); await p.waitForTimeout(500);
  ok(/3 formulas on “Calc” had no saved result/.test(await toastText()), `${tag} formulas with no saved result are reported: “${(await toastText()).slice(0, 120)}…”`);
  await viaTile(`${OUT}/lo/calc.xlsx`);
  await p.waitForFunction(() => window.__pdfstudio.S.fileName === 'calc.pdf' && window.__pdfstudio.S.pages.length === 1, null, { timeout: 30000 });
  await p.waitForTimeout(500); const pick = await p.$('#modalActions button:has-text("Open as new")'); if (pick) { await pick.click(); await p.waitForTimeout(800); }
  const fl = await save(`calc-${mobile ? 't' : 'd'}.pdf`);
  ok(/7\.5/.test(pages(fl)[0]) && /12\.5/.test(pages(fl)[0]), `${tag} formulas with saved results print their values (7.5, 12.5)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fails = results.filter(x => !x).length; console.log(`\nxlpdf: ${results.length - fails}/${results.length} passed`); process.exit(fails ? 1 : 0);
