// 3.6.0 / 1.13.0: PDF → Word: a report with a running header and “Page 2 of 3”, a ruled table with a heading and a paragraph after it, a table with shaded rows and
// no rules, lists, three columns. What went in must come out as Word's own things. node tests/wordback.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/wordback${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true });
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, py = (s, ...a) => { const r = spawnSync('python3', ['-c', s, ...a], { encoding: 'utf8', maxBuffer: 1e8 }); if (r.status) throw new Error(r.stderr); return r.stdout; };
py(`
import sys
from reportlab.pdfgen import canvas
O=sys.argv[1];S='The pump is started with the valve closed and the pressure is raised in steps of ten bar until the gauge holds.'.split()
def para(c,x,y,w,n,z=10.5,k=0):
    c.setFont('Helvetica',z);line='';out=0
    for i in range(n):
        t=S[(i+k)%len(S)];q=(line+' '+t).strip()
        if c.stringWidth(q,'Helvetica',z)>w: c.drawString(x,y,line);y-=z*1.25;line=t
        else: line=q
    c.drawString(x,y,line);return y-z*2.2
c=canvas.Canvas(O+'/r.pdf',pagesize=(612,792))
for p in range(1,4):
    c.setFont('Helvetica',9);c.drawString(72,752,'Northfield Works');c.drawRightString(540,752,'Pump handbook');c.drawCentredString(306,36,'Page %d of 3'%p);c.line(72,50,540,50)
    c.setFont('Helvetica-Bold',15);c.drawString(72,700,['Purpose','Results','Remarks'][p-1]);y=para(c,72,676,468,60,k=p)
    if p==1:
        for i,t in enumerate(('Close the valve.','Start the pump.','Write down the reading.')): c.setFont('Helvetica',10.5);c.drawString(80,y,'%d.'%(i+1));c.drawString(98,y,t);y-=16
    if p==2:
        for i in range(5):
            for j in range(3): c.rect(72+j*120,y-18-i*18,120,18);c.setFont('Helvetica-Bold' if i==0 else 'Helvetica',10);c.drawString(78+j*120,y-13-i*18,(['Feature','Nominal','Found'] if i==0 else ['Bore %d'%i,'%.2f'%(20+i*3.1),'%.2f'%(20.02+i*3.1)])[j])
        y-=18*5+26;c.setFont('Helvetica-Bold',13);c.drawString(72,y,'After the table');y=para(c,72,y-18,468,40)
    if p==3:
        for i in range(4):
            c.setFillColorRGB(*((.2,.35,.6) if i==0 else (.93,.95,.98) if i%2 else (1,1,1)));c.rect(72,y-20-i*20,300,20,stroke=0,fill=1);c.setFillColorRGB(*((1,1,1) if i==0 else (0,0,0)));c.setFont('Helvetica-Bold' if i==0 else 'Helvetica',10);c.drawString(78,y-14-i*20,['Checked by','A. Moreau','T. Lindqvist','B. Okafor'][i]);c.drawString(240,y-14-i*20,['Date','3 April 2031','4 April 2031','5 April 2031'][i])
        c.setFillColorRGB(0,0,0)
    c.showPage()
c.save()
c=canvas.Canvas(O+'/c.pdf',pagesize=(612,792));c.setFont('Helvetica-Bold',22);c.drawCentredString(306,730,'The Valve Letter')
for j in range(3):
    y=690
    for k in range(5): y=para(c,54+j*174,y,156,44,9.5,k+j*3) if y>200 else y
    c.setFont('Helvetica',9.5);c.drawString(54+j*174,y,'End of column %d, read before the next one.'%(j+1) if False else 'END%d of this column of words'%(j+1))
c.save()`, OUT);
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }), p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio);
const conv = async (n) => { const s = await p.evaluate(async (d) => { const W = await import(new URL('js/word.js' + new URL(document.querySelector('script[type=module]').src).search, document.baseURI).href), r = await W.pdfToDocx(Uint8Array.from(atob(d), c => c.charCodeAt(0))), v = new Uint8Array(await r.blob.arrayBuffer()); let t = ''; for (let i = 0; i < v.length; i += 8192) t += String.fromCharCode(...v.subarray(i, i + 8192)); return btoa(t); }, fs.readFileSync(`${OUT}/${n}.pdf`).toString('base64')); fs.writeFileSync(`${OUT}/${n}.docx`, Buffer.from(s, 'base64'));
  return JSON.parse(py(`
import docx,json,sys,subprocess,re
from docx.oxml.ns import qn
f=sys.argv[1];d=docx.Document(f+'.docx');o=[]
for e in d.element.body.iterchildren():
    if e.tag==qn('w:p'):
        q=docx.text.paragraph.Paragraph(e,d)
        if q.text.strip(): o.append(['p',q.style.name,q.text.strip(),e.pPr is not None and e.pPr.numPr is not None])
    elif e.tag==qn('w:tbl'): o.append(['t',[[c.text for c in r.cells] for r in docx.table.Table(e,d).rows]])
s=d.sections[0];subprocess.run(['soffice','--headless','--convert-to','pdf','--outdir',f+'_o',f+'.docx'],capture_output=True,timeout=170);n=f.split('/')[-1];t=subprocess.run(['pdftotext','-layout',f+'_o/'+n+'.pdf','-'],capture_output=True,text=True).stdout
print(json.dumps(dict(o=o,head=' '.join(q.text for q in s.header.paragraphs),foot=s.footer._element.xml,pages=t.count(chr(12)),said=re.findall(r'Page \\d+ of \\d+',t),frames='framePr' in d.element.xml,cols=re.findall(r'<w:cols w:num="(\\d)"',d.element.xml))))`, `${OUT}/${n}`)); };
let r = await conv('r'), T = r.o.filter(x => x[0] === 't'), P = r.o.filter(x => x[0] === 'p');
ok(/Northfield Works\s+Pump handbook/.test(r.head) && !P.some(x => /Northfield|Page \d/.test(x[2])), 'the running header is Word’s own header, not repeated in the text'); ok(/instr=" PAGE "/.test(r.foot) && /instr=" NUMPAGES "/.test(r.foot), '“Page 2 of 3” counts by itself');
ok(r.pages === 3 && r.said.join() === 'Page 1 of 3,Page 2 of 3,Page 3 of 3', `three pages again, numbered right (${r.pages}; ${r.said.join(', ')})`); ok(!r.frames, 'running text, no fixed frames');
ok(T.length === 2 && T[0][1].length === 5 && T[0][1][2].join('|') === 'Bore 2|26.20|26.22', 'the ruled table, its five rows'); ok(T[1]?.[1].length === 4 && T[1][1][2].join('|') === 'T. Lindqvist|4 April 2031', 'the table with shaded rows is a table, not a picture');
ok(P.some(x => /^Heading/.test(x[1]) && x[2] === 'After the table') && P.some(x => x[2].startsWith('The pump is started with the valve closed and') && x[2].split(' ').length === 40), 'the heading and the paragraph after the table stand by themselves'); ok(P.filter(x => x[3]).map(x => x[2]).join('|') === 'Close the valve.|Start the pump.|Write down the reading.', 'the numbered list is a list');
r = await conv('c'); const all = r.o.filter(x => x[0] === 'p').map(x => x[2]).join(' '); ok(r.cols.includes('3') && all.indexOf('END1') < all.indexOf('END2') && all.indexOf('END2') < all.indexOf('END3') && all.indexOf('END1') > 0, `three columns, read one after the other (${r.cols.join()})`); ok(r.pages === 1, `still one page (${r.pages})`);
ok(!errs.length, 'no errors ' + errs.join()); console.log(`\n${good} passed, ${bad} failed`); await b.close(); process.exit(bad ? 1 : 0);
