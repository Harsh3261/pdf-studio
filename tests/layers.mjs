// 3.6.0 / 1.13.0: Compress → Scans: a scanned page of print in layers (ink as lossless JBIG2, the paper small), photos left alone; nothing lost: a coloured stamp, a
// bleached decimal point, white letters on a dark band; a table photographed a little crooked to Excel; the doubtful words' count and list agree.
// node tests/layers.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/layers${new URL(BASE).port}`, FONT = new URL('../fonts/', import.meta.url).pathname; fs.mkdirSync(OUT, { recursive: true });
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, py = (s, ...a) => { const r = spawnSync('python3', ['-c', s, ...a], { encoding: 'utf8', maxBuffer: 1e8 }); if (r.status) throw new Error(r.stderr); return r.stdout; };
py(`
import sys,numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageFilter
O,F=sys.argv[1:3];S=lambda p:ImageFont.truetype(F+'LiberationSans-Regular.ttf',p);r=np.random.default_rng(4)
def out(im,n,s=3.2,q=88): a=np.array(im).astype(np.float32)*.96+4; a+=r.normal(0,s,a.shape); Image.fromarray(np.clip(a,0,255).astype(np.uint8)).save(O+'/'+n,quality=q)
im=Image.new('RGB',(1700,2200),(250,248,243));g=ImageDraw.Draw(im);g.rectangle([100,80,1600,170],fill=(38,66,110));g.text((130,100),'WORK RECORD 2031-118',font=S(44),fill=(255,255,255))
for i in range(34): g.text((120,230+i*44),['The cylinder was filled slowly and held at 3,000 psi.','Order 68093 replaces order 60893; check both numbers.','Reading 101.62 mm, then 101.58 mm, then 101.65 mm.'][i%3],font=S(27),fill=(30,30,34))
g.rectangle([1100,900,1560,1000],outline=(196,30,40),width=5);g.text((1130,915),'APPROVED',font=S(60),fill=(196,30,40))
g.text((1150,1200),'35',font=S(40),fill=(30,30,34));g.text((1208,1200),'4',font=S(40),fill=(30,30,34));g.rectangle([1199,1231,1204,1236],fill=(205,204,200))
out(im.filter(ImageFilter.GaussianBlur(.45)),'page.jpg')
y,x=np.mgrid[0:1400,0:1800];z=np.stack([128+90*np.sin(x/90)*np.cos(y/70),120+80*np.cos(x/55+y/130),100+80*np.sin((x+y)/77)],-1);out(Image.fromarray(np.clip(z,0,255).astype(np.uint8)),'photo.jpg',9)
# a table, photographed a little crooked
T=[['No.','Feature','Nominal','Found','Result']]+[[str(i+1),['Groove width','Port depth','Wall thickness'][i%3],'%.2f'%(40+i*3.17),'%.2f'%(40.02+i*3.17),'Pass'] for i in range(12)]
im=Image.new('RGB',(1700,2200),(252,252,250));g=ImageDraw.Draw(im);X=[120,260,760,1040,1320,1580]
for j,R in enumerate(T):
    Y=300+j*64
    for k,t in enumerate(R): g.rectangle([X[k],Y,X[k+1],Y+64],outline=(50,50,55),width=2);g.text((X[k]+14,Y+18),t,font=S(26),fill=(25,25,30))
w,h=im.size;im=im.transform((w,h),Image.QUAD,(0,-14,0,h+6,w,h-16,w,26-14),Image.BICUBIC,fillcolor=(250,250,248));out(im,'table.jpg')`, OUT, FONT);
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] }), errs = [];
const open = async (f) => { const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio); await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')); await p.setInputFiles('#fileImages', `${OUT}/${f}`); await p.waitForSelector('#sheet[data-kind="photos"]'); await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(400); return p; };
const make = async (p, level, name) => { const s = await p.evaluate(async (compress) => { const r = await window.__pdfstudio.save.buildPdf({ compress, noScanOriginals: true }); window.__pdfstudio.S.dirty = false; let t = ''; for (let i = 0; i < r.bytes.length; i += 8192) t += String.fromCharCode(...r.bytes.subarray(i, i + 8192)); return btoa(t); }, level); const B = Buffer.from(s, 'base64'); fs.writeFileSync(`${OUT}/${name}.pdf`, B); return B.length; };
// the coder: what goes in comes out
let p = await open('page.jpg');
{ const r = await p.evaluate(async () => { const v = new URL(document.querySelector('script[type=module]').src).search, L = await import(new URL('js/layers.js' + v, document.baseURI).href), W = 531, H = 377, bits = new Uint8Array(W * H); let s = 7; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { s = (s * 1103515245 + 12345) & 0x7fffffff; bits[y * W + x] = y < 40 ? 0 : y < 90 ? (x >> 3) & 1 : y < 200 ? (s >> 16) & 1 : ((x - 200) ** 2 + (y - 290) ** 2 < 5000 ? 1 : 0); } const o = L.jbig2(bits, W, H); return { o: [...o], bits: [...bits], W, H }; });
  fs.writeFileSync(`${OUT}/j.json`, JSON.stringify(r)); ok(py(`
import json,sys,subprocess,pikepdf
from PIL import Image
d=json.load(open(sys.argv[1]+'/j.json'));pdf=pikepdf.new();pdf.add_blank_page(page_size=(d['W'],d['H']));s=pdf.make_stream(bytes(d['o']));s.Type=pikepdf.Name.XObject;s.Subtype=pikepdf.Name.Image;s.Width=d['W'];s.Height=d['H'];s.BitsPerComponent=1;s.ColorSpace=pikepdf.Name.DeviceGray;s.Filter=pikepdf.Name.JBIG2Decode
pdf.pages[0].Resources=pikepdf.Dictionary(XObject=pikepdf.Dictionary(I=s));pdf.pages[0].Contents=pdf.make_stream(b'q %d 0 0 %d 0 0 cm /I Do Q'%(d['W'],d['H']));pdf.save(sys.argv[1]+'/j.pdf');subprocess.run(['pdfimages','-png',sys.argv[1]+'/j.pdf',sys.argv[1]+'/j'],check=True)
q=list(Image.open(sys.argv[1]+'/j-000.png').convert('L').getdata());print(sum((v<128)!=bool(b) for v,b in zip(q,d['bits'])),len(q)==len(d['bits']))`, OUT).trim() === '0 True', 'the ink comes back dot for dot (200,187 dots, noise and all)'); }
const plain = await make(p, null, 'plain'), strong = await make(p, 'strong', 'strong'), scan = await make(p, 'scan', 'scan');
ok(scan < strong * 0.8 && scan < plain * 0.12, `a scanned page: ${plain >> 10} KB, Strong ${strong >> 10} KB, Scans ${scan >> 10} KB`);
const seen = JSON.parse(py(`
import sys,json,subprocess
from PIL import Image,ImageChops
def pg(n): subprocess.run(['pdftoppm','-r','200','-png','-singlefile',n+'.pdf',n],check=True,stderr=subprocess.DEVNULL); return Image.open(n+'.png').convert('RGB')
a=pg(sys.argv[1]+'/plain');b=pg(sys.argv[1]+'/scan').resize(a.size)
w=a.convert('L').point(lambda v:255 if v<252 else 0).getbbox();k=(w[2]-w[0])/1700;ox,oy=w[0],w[1]
def m(i,x0,y0,x1,y1): c=list(i.crop([round(ox+x0*k),round(oy+y0*k),round(ox+x1*k),round(oy+y1*k)]).getdata()); n=len(c); return [sum(v[j] for v in c)/n for j in range(3)]
d=list(ImageChops.difference(a,b).convert('L').getdata())
import numpy as np
def ink(i): z=np.array(i.convert('L')).astype(float); return z
A,B=ink(a),ink(b);t=(slice(round(oy+225*k),round(oy+1700*k)),slice(round(ox+110*k),round(ox+1000*k)));cc=float(np.corrcoef(A[t].ravel(),B[t].ravel())[0,1])
print(json.dumps(dict(far=sum(v>70 for v in d)/len(d),cc=cc,stamp=m(b,1105,902,1550,904),stamp0=m(a,1105,902,1550,904),band=m(b,900,100,1500,150),dot=m(b,1200,1232,1203,1235),dot0=m(a,1200,1232,1203,1235),by=m(b,1200,1215,1203,1222))))`, OUT));
ok(seen.cc > 0.9 && seen.far < 0.012, `the print looks the same (${(seen.cc * 100).toFixed(1)} % alike, ${(seen.far * 100).toFixed(2)} % of the dots far off)`);
ok(Math.abs(seen.stamp[0] - seen.stamp0[0]) < 30 && seen.stamp[0] - seen.stamp[1] > 90, 'the red stamp stays red'); ok(seen.band[2] - seen.band[0] > 50 && seen.band[0] < 70, 'the dark band stays as it was');
ok(seen.by[0] - seen.dot[0] > 18, `a bleached decimal point is still there (${seen.dot[0] | 0} on ${seen.by[0] | 0}, was ${seen.dot0[0] | 0})`);
{ await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); const q = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); await q.goto(BASE); await q.waitForFunction(() => window.__pdfstudio); await q.setInputFiles('#fileOpen', `${OUT}/scan.pdf`); await q.waitForFunction(() => { const A = window.__pdfstudio, v = A.S.pages[0] && A.V.views.get(A.S.pages[0].key); return v?.drawn; }, null, { timeout: 30000 }); ok(await q.evaluate(() => { const A = window.__pdfstudio, c = A.V.views.get(A.S.pages[0].key).canvas, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 110) k++; const s = k / (d.length / 4); return s > 0.02 && s < 0.25; }), 'the app opens the smaller file and shows its print'); await q.context().close(); }
await p.context().close();
// a dark band with white letters kept whole (3.7.0 / 1.14.0): pieces of it were taken for paper, and its letters showed twice between the kept pieces
{ const F = new URL('./files/scan-form.pdf', import.meta.url).pathname, q = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); await q.goto(BASE); await q.waitForFunction(() => window.__pdfstudio); await q.setInputFiles('#fileOpen', F); await q.waitForFunction(() => window.__pdfstudio.S.pages.length === 1 && document.querySelector('#busy').hidden);
  const o = await q.evaluate(async () => { const A = window.__pdfstudio, r = await A.save.buildPdf({ compress: 'scan' }); let s = ''; for (let i = 0; i < r.bytes.length; i += 8192) s += String.fromCharCode(...r.bytes.subarray(i, i + 8192)); A.S.dirty = false; return btoa(s); }); fs.writeFileSync(`${OUT}/band.pdf`, Buffer.from(o, 'base64'));
  const worst = +py(`
import sys,subprocess,numpy as np
from PIL import Image,ImageFilter
v=[]
for i,f in enumerate(sys.argv[2:]):
    subprocess.run(['pdftoppm','-r','200','-png','-singlefile',f,sys.argv[1]+'/band%d'%i],check=True);v.append(np.asarray(Image.open(sys.argv[1]+'/band%d.png'%i).convert('L').filter(ImageFilter.BoxBlur(3))).astype(float)[170:324,60:1600])
print(np.min([np.abs(v[0]-np.roll(v[1],(a,c),(0,1))) for a in range(-2,3) for c in range(-2,3)],0)[4:-4,4:-4].max())`, OUT, F, `${OUT}/band.pdf`); ok(worst < 30 && /JBIG2Decode/.test(fs.readFileSync(`${OUT}/band.pdf`, 'latin1')), `white letters on a dark band: the band looks the same all along (largest difference ${worst.toFixed(0)} of 255)`); await q.context().close(); }
p = await open('photo.jpg'); const ph = await make(p, 'scan', 'photo'); ok(!/JBIG2Decode/.test(fs.readFileSync(`${OUT}/photo.pdf`, 'latin1')), `a photograph is left a photograph (${ph >> 10} KB)`); await p.context().close();
// the crooked table → Excel
p = await open('table.jpg'); await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('[data-act="ocr-run"]'); const care = p.locator('[data-act="ocr-careful"]'); if (await care.count() && !(await care.isChecked())) await care.click(); await p.click('[data-act="ocr-run"]'); await p.waitForSelector('.ocr-result', { timeout: 200000 });
{ const s = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(), v = new URL(document.querySelector('script[type=module]').src).search, X = await import(new URL('js/toexcel.js' + v, document.baseURI).href), r = await X.pdfToXlsx(o.bytes), u = new Uint8Array(await r.blob.arrayBuffer()); window.__pdfstudio.S.dirty = false; return btoa(String.fromCharCode(...u)); }); fs.writeFileSync(`${OUT}/t.xlsx`, Buffer.from(s, 'base64'));
  const g = JSON.parse(py(`import openpyxl,json,sys;print(json.dumps([list(r) for r in openpyxl.load_workbook(sys.argv[1]).worksheets[0].iter_rows(values_only=True)]))`, `${OUT}/t.xlsx`)), want = Array.from({ length: 12 }, (_, i) => [i + 1, ['Groove width', 'Port depth', 'Wall thickness'][i % 3], +(40 + i * 3.17).toFixed(2), +(40.02 + i * 3.17).toFixed(2), 'Pass']), right = want.filter(w => g.some(r => JSON.stringify(r.slice(0, 5)) === JSON.stringify(w))).length; ok(right >= 11, `a photographed table, crooked: ${right} of 12 rows whole and in their columns`); ok(g.filter(r => r.every(v => v == null || v === '')).length <= 2, 'no empty rows between its rows'); }
// 70 doubtful words: the count and the list say the same
await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; e.ocr = { conf: 80, n: 70, words: Array.from({ length: 70 }, (_, i) => ({ t: 'w' + i, a: [50 + (i % 7) * 60, 700 - 8 * i], b: [80 + (i % 7) * 60, 700 - 8 * i], h: 7, c: 60, l: i, d: 1 })) }; window.__pdfstudio.S.dirty = false; return import(new URL('js/ocr.js' + new URL(document.querySelector('script[type=module]').src).search, document.baseURI).href).then(O => O.openDoubts()); });
await p.waitForSelector('.doubt'); ok(/^70 words/.test(await p.textContent('#sheet .hint[role=status]')) && (await p.textContent('[data-act=doubts-more]')) === 'Show the other 10', '70 to look at: 60 shown, and a button for the other 10'); await p.click('[data-act=doubts-more]'); ok(await p.locator('.doubt').count() === 70 && await p.locator('[data-act=doubts-more]').isHidden(), '…then all 70');
ok(!errs.length, 'no errors ' + errs.slice(0, 2).join(' | ')); console.log(`\n${good} passed, ${bad} failed`); await b.close(); process.exit(bad ? 1 : 0);
