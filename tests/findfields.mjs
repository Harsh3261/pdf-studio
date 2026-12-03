// Find form fields (2.35). node tests/findfields.mjs [base]
// Fill & Sign → Find form fields on a flat digital form: underscores, drawn answer lines (one, or a stack for
// comments), a caption under a signature line, drawn squares and ☐ characters, empty table cells (named by their
// column heading + row), a box with its label at the top. Proposals are outlined and listed, nothing is added until
// "Add"; untick / rename / retype work; Undo takes them all off; saved, they are real AcroForm fields (pypdf), with
// the right types and names; an existing field is not proposed again; a scanned page is skipped and said so; a
// form made in Word (LibreOffice export, table borders as cells) works too; ordinary documents get no proposals.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/findfieldstest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
const py = (code) => sh('python3', ['-c', code], { cwd: OUT });
let r = py(`
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase import pdfmetrics
pdfmetrics.registerFont(TTFont('DV','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
c = canvas.Canvas('form.pdf', pagesize=letter)
c.setFont('Helvetica-Bold', 16); c.drawString(72, 740, 'Receiving Inspection Record')
c.line(72, 736, 300, 736)
c.setLineWidth(0.5); c.line(40, 726, 572, 726)
c.setFont('Helvetica', 11)
c.drawString(72, 700, 'Supplier: ______________________   Date: ______________')
c.drawString(72, 672, 'Part number'); c.line(150, 670, 330, 670)
c.drawString(350, 672, 'Heat lot'); c.line(400, 670, 540, 670)
c.rect(72, 640, 10, 10); c.drawString(88, 641, 'Accepted')
c.rect(172, 640, 10, 10); c.drawString(188, 641, 'Rejected')
c.setFont('DV', 11); c.drawString(300, 641, '\\u2610 Hold for MRB'); c.setFont('Helvetica', 11)
xs=[72,220,320,440,540]; top=610; rh=20
heads=['Characteristic','Nominal','Measured','Result']
rows=[('Bore diameter','25.00'),('Overall length','120.0'),('Thread','M12x1.5')]
for i in range(len(rows)+2): c.line(xs[0], top-i*rh, xs[-1], top-i*rh)
for x in xs: c.line(x, top, x, top-(len(rows)+1)*rh)
for j,h in enumerate(heads): c.drawString(xs[j]+4, top-14, h)
for i,(a,b) in enumerate(rows): c.drawString(xs[0]+4, top-(i+1)*rh-14, a); c.drawString(xs[1]+4, top-(i+1)*rh-14, b)
c.rect(72, 440, 300, 50); c.setFont('Helvetica', 9); c.drawString(76, 480, 'Customer address'); c.setFont('Helvetica', 11)
c.drawString(72, 410, 'Comments:')
for k in range(3): c.line(72, 392-k*20, 540, 392-k*20)
c.line(72, 300, 260, 300); c.setFont('Helvetica', 9); c.drawString(72, 290, 'Inspector signature')
c.line(320, 300, 460, 300); c.drawString(320, 290, 'Date')
c.showPage()
c.setFont('Helvetica', 11); c.drawString(72, 700, 'Approved by: ____________________'); c.drawString(72, 660, 'Notes text paragraph that is just body copy.')
c.save()
from PIL import Image, ImageDraw
im=Image.new('RGB',(850,1100),'white'); d=ImageDraw.Draw(im); d.text((100,100),'Scanned form Name ______',fill='black'); d.line((100,300,600,300),fill='black',width=3); im.save('scan.png')
c=canvas.Canvas('scan.pdf',pagesize=(612,792)); c.drawImage('scan.png',0,0,612,792); c.save()
from pypdf import PdfReader, PdfWriter
w=PdfWriter(); w.append(PdfReader('form.pdf')); w.append(PdfReader('scan.pdf')); w.write('form3.pdf')
import pikepdf
pdf=pikepdf.open('form3.pdf'); p=pdf.pages[1]
f=pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Annot,Subtype=pikepdf.Name.Widget,FT=pikepdf.Name.Tx,T=pikepdf.String('approver'),Rect=[140,696,260,712],F=4,P=p.obj))
p.obj.Annots=pdf.make_indirect(pikepdf.Array([f]))
pdf.Root.AcroForm=pikepdf.Dictionary(Fields=pikepdf.Array([f]),DA=pikepdf.String('/Helv 0 Tf 0 g'))
pdf.save('formx.pdf')
from docx import Document
d=Document(); d.add_heading('Nonconformance Report',1)
d.add_paragraph('NCR number: ____________________    Raised by: ____________________')
t=d.add_table(rows=4,cols=2); t.style='Table Grid'
for i,k in enumerate(['Customer','Part number','Quantity affected','Disposition']): t.cell(i,0).text=k
d.add_paragraph('')
t2=d.add_table(rows=1,cols=2); t2.style='Table Grid'
t2.cell(0,0).text='Description of the problem:'; t2.cell(0,1).text='Containment:'
for c in t2.rows[0].cells:
    for _ in range(4): c.add_paragraph('')
d.add_paragraph('')
t3=d.add_table(rows=4,cols=4); t3.style='Table Grid'
for j,h in enumerate(['Step','Owner','Due','Done']): t3.cell(0,j).text=h
for i in range(1,4): t3.cell(i,0).text=str(i)
d.add_paragraph('Approved: \\u2610 Yes   \\u2610 No')
d.add_paragraph('Signature: ______________________     Date: ____________')
d.save('ncr.docx')
d=Document(); d.add_heading('Quarterly quality summary',1)
for i in range(3): d.add_paragraph('The scrap rate fell this quarter after the new fixture was introduced on line 3. Customer returns were flat. '*3)
t=d.add_table(rows=4,cols=3); t.style='Table Grid'
for i in range(4):
    for j in range(3): t.cell(i,j).text=['Metric','Q1','Q2'][j] if i==0 else str(i*10+j)
d.add_paragraph('Next review in the new year.', style='List Bullet')
d.save('report.docx')
`);
if (r.status) { console.log(r.stderr); process.exit(1); }
sh('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', OUT, `${OUT}/ncr.docx`, `${OUT}/report.docx`]);
// a research paper (two columns, code with underscores and symbols, a booktabs table, a grid table with empty cells,
// boxes in a figure, a footnote rule): not a form (2.39.1)
fs.copyFileSync(new URL('./fixture-paper.tex', import.meta.url), `${OUT}/paper.tex`);
sh('pdflatex', ['-interaction=batchmode', '-output-directory', OUT, `${OUT}/paper.tex`], { timeout: 120000 });

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const tool = async (tab, t) => { await p.click(`.tab[data-tab="${tab}"]`); if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await tap(`#tray .tool[data-t="${t}"]`); } else await tap(`#toolstrip .tool[data-t="${t}"]`); };
  const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return f; };
  const open = async (f, n) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n, n); await p.waitForTimeout(700); };
  const find = async () => { await tool('sign', '@findfields'); await p.waitForSelector('#sheet[data-kind="findfields"]:not([hidden])', { timeout: 30000 }); await p.waitForTimeout(250); };
  const names = () => p.$$eval('#sheet .ff-name', l => l.map(i => i.value));
  const fieldsOn = (i) => p.evaluate((i) => window.__pdfstudio.S.pages[i].objs.filter(o => o.type === 'field').length, i);

  // 1) the inspection form
  await open(`${OUT}/formx.pdf`, 3);
  await find();
  const title = await p.textContent('#sheetTitle'), nm = await names(), n = nm.length;
  const want = ['Supplier', 'Date', 'Part number', 'Heat lot', 'Accepted', 'Rejected', 'Hold for MRB', 'Measured Bore diameter', 'Result Thread', 'Customer address', 'Comments', 'Inspector signature'];
  ok(title === `Found ${n} possible fields` && want.every(w => nm.includes(w)), `${tag} “${title}”: ${want.filter(w => nm.includes(w)).length}/${want.length} expected names (${nm.slice(0, 8).join(', ')}…)`);
  ok(!nm.some(x => /Receiving|Inspection Record|approver|Approved by|Notes text/i.test(x)) && nm.length <= 22, `${tag} no proposals for the heading's underline, the page rule, body text, or the blank that is already a field`);
  const types = await p.$$eval('#sheet .ff-row', l => Object.fromEntries(l.map(r => [r.querySelector('.ff-name').value, r.querySelector('.ff-type').value])));
  ok(types['Accepted'] === 'check' && types['Hold for MRB'] === 'check' && types['Comments'] === 'multiline' && types['Inspector signature'] === 'sig' && types['Supplier'] === 'text' && types['Customer address'] === 'multiline', `${tag} types: checkboxes, notes box for the stacked lines and the labelled box, signature for the signature line`);
  ok(/Nothing is added yet/.test(await p.textContent('#sheet .note')) && /Page 3 is a scan or photo and was skipped/.test(await p.textContent('#sheet .note')), `${tag} says nothing is added yet, and that page 3 (a scan) was skipped`);
  ok(await fieldsOn(0) === 0, `${tag} nothing added before Add`);
  const outl = await p.$$eval('.page svg rect.ff-prop.on', l => l.length);
  ok(outl >= n - 2, `${tag} proposals outlined on the page (${outl})`);
  // untick one, rename one, retype one, show one
  const row = (name) => `#sheet .ff-row:has(.ff-name[value="${name}"])`;
  await tap(`${row('Customer address')} .ff-on`);
  await p.fill(`${row('Supplier')} .ff-name`, 'Supplier name'); await p.dispatchEvent(`#sheet .ff-name >> nth=0`, 'change');
  await p.selectOption(`${row('Result Thread')} .ff-type`, 'check');
  await tap(`${row('Heat lot')} .ff-show`);
  ok(await p.$eval(row('Heat lot'), e => e.classList.contains('cur')) && await p.$$eval('.page svg rect.ff-prop.cur', l => l.length) === 1, `${tag} a row's page button shows that proposal (outlined orange)`);
  ok((await p.textContent('#ffAdd')) === `Add ${n - 1} fields`, `${tag} unticking one: “${await p.textContent('#ffAdd')}”`);
  await tap('#ffAdd');
  const t1 = await p.textContent('#toast');
  ok(new RegExp(`Added ${n - 1} fields`).test(t1) && await fieldsOn(0) === n - 1 && await p.$$eval('.page svg rect.ff-prop', l => l.length) === 0, `${tag} “${t1.trim()}” — ${await fieldsOn(0)} fields on page 1, outlines gone`);
  await p.click('#btnUndo'); await p.waitForTimeout(300);
  ok(await fieldsOn(0) === 0, `${tag} one Undo takes all of them off`);
  await p.click('#btnRedo').catch(() => { }); await p.waitForTimeout(300);
  if (await fieldsOn(0) !== n - 1) { await find(); await tap(`${row('Customer address')} .ff-on`); await p.fill(`${row('Supplier')} .ff-name`, 'Supplier name'); await p.dispatchEvent(`${row('Supplier name')} .ff-name`, 'change'); await p.selectOption(`${row('Result Thread')} .ff-type`, 'check'); await tap('#ffAdd'); }
  const f = await save(`found-${mobile ? 't' : 'd'}.pdf`);
  const chk = py(`
from pypdf import PdfReader
r=PdfReader('${f}'); F=r.get_fields() or {}
import json
out={k:(str(v.get('/FT')), int(v.get('/Ff',0))) for k,v in F.items()}
w=[a.get_object() for a in (r.pages[0].get('/Annots') or [])]
out['_bc']=sum(1 for a in w if a.get('/MK') and a['/MK'].get('/BC'))
out['_n0']=len(w)
print(json.dumps(out))`);
  const got = JSON.parse(chk.stdout || '{}');
  ok(got._n0 === n - 1 && got['Supplier name']?.[0] === '/Tx' && got['Accepted']?.[0] === '/Btn' && got['Result Thread']?.[0] === '/Btn' && got['Inspector signature']?.[0] === '/Sig' && (got['Comments']?.[1] & 4096) && got['approver']?.[0] === '/Tx' && !got['Customer address'], `${tag} saved: ${got._n0} real fields on page 1 (pypdf) — renamed, retyped, the unticked one left out, the old “approver” kept, notes multi-line`);
  ok(got._bc === 0, `${tag} found fields have no added border (the form already draws the line or box)`);
  ok(sh('qpdf', ['--check', f]).status === 0, `${tag} qpdf --check passes`);
  // the saved form again: everything is already a field
  await open(f, 3); await find();
  const left = await names();
  ok(left.length === 1 && left[0] === 'Customer address', `${tag} on the saved form only the unticked one is proposed again (${left.join(', ')})`);
  await p.click('#sheetClose').catch(() => { });
  // 2) a scan only
  await open(`${OUT}/scan.pdf`, 1); await find();
  ok((await p.textContent('#sheetTitle')) === 'No form fields found' && /scans or photos/.test(await p.textContent('#sheet .note')), `${tag} a scan: “No form fields found”, says it works on digital forms`);
  await tap('#sheet .btn.primary');
  // 3) a form made in Word
  await open(`${OUT}/ncr.pdf`, 1); await find();
  const wn = await names(), wt = await p.$$eval('#sheet .ff-row', l => Object.fromEntries(l.map(r => [r.querySelector('.ff-name').value, r.querySelector('.ff-type').value])));
  const wwant = ['NCR number', 'Raised by', 'Customer', 'Disposition', 'Description of the problem', 'Containment', 'Owner 1', 'Due 2', 'Done 3', 'Approved Yes', 'Approved No', 'Signature'];
  ok(wwant.every(w => wn.includes(w)) && wt['Signature'] === 'sig' && wt['Approved Yes'] === 'check' && wt['Description of the problem'] === 'multiline', `${tag} Word form: ${wwant.filter(w => wn.includes(w)).length}/${wwant.length} expected (${wn.length} found)`);
  // Cancel adds nothing and clears the outlines
  await tap('#sheet .save-actions .btn:not(.primary)');
  ok(await fieldsOn(0) === 0 && await p.$$eval('.page svg rect.ff-prop', l => l.length) === 0, `${tag} Cancel: nothing added, outlines gone`);
  // 4) an ordinary report
  await open(`${OUT}/report.pdf`, 1); await find();
  ok((await p.textContent('#sheetTitle')) === 'No form fields found', `${tag} an ordinary report with a full table: “${await p.textContent('#sheetTitle')}”`);
  // 5) a research paper: nothing (or next to nothing) proposed
  await open(`${OUT}/paper.pdf`, 4); await find();
  { const t = await p.textContent('#sheetTitle'), n = (await names()).length; ok(n <= 1, `${tag} a research paper (code, tables, figure boxes, footnotes): “${t}” (${n})`); }
  await p.click('#sheetClose').catch(() => { });
  // 6) a form built here (text boxes with blanks on a blank page, not saved yet): found, not called a scan
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.evaluate(async () => { const m = window.__pdfstudio, A = await import('./js/app.js?v=' + m.version), St = await import('./js/state.js?v=' + m.version); A.startDoc('Form.pdf'); const t = (y, text) => ({ id: 't' + y, type: 'text', rect: [72, y, 400, y + 16], rot: 0, text, family: 'sans', size: 12, color: '#000000', bold: false, italic: false }); m.S.pages.push({ key: 'k1', src: null, idx: 0, rot: 0, crop: null, blank: { w: 612, h: 792 }, objs: [t(700, 'Full name: ______________________'), t(670, 'Date: ____________'), t(640, 'Signature: ______________________')] }); St.emit('pages'); A.showEmpty(false); });
  await p.waitForTimeout(800); await find();
  { const nm2 = await names(), ty = await p.$$eval('#sheet .ff-row', l => l.map(r => r.querySelector('.ff-type').value)); ok(JSON.stringify(nm2) === '["Full name","Date","Signature"]' && ty[2] === 'sig', `${tag} a form built here (not saved yet) is read: ${nm2.join(', ')} (signature as a signature field)`); }
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nfindfields: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
