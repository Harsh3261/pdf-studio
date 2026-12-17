// 1.7.1, the bugs of the 17 Dec 2026 test round: text in other scripts is saved as it looks and reads back as typed; µ stays
// µ; OCR gives ± and µ; separate lines are not run into one paragraph; the save panel says when the document has changed
// since; the page fits a window made narrow; the look presets are all in reach. node tests/fixes171.mjs [base]
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = '/tmp/fixes171'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
execFileSync('python3', ['-c', `
from PIL import Image,ImageDraw,ImageFont
import numpy as np,cv2
from reportlab.pdfgen import canvas
F='${new URL('../fonts/', import.meta.url).pathname}'
im=Image.new('L',(1700,900),250);d=ImageDraw.Draw(im);f=ImageFont.truetype(F+'LiberationSans-Regular.ttf',34)
for i,r in enumerate([('Item','Dimension','Finish'),('Bore','1.250 \\u00b1 0.002 in','Ra 0.4 \\u00b5m'),('Rod','2.500 \\u00b1 0.005 in','Ra 0.8 \\u00b5m'),('Seal','0.375 \\u00b1 0.010 in','Ra 1.6 \\u00b5m')]):
    for x,t in zip((150,500,1050),r): d.text((x,120+i*90),t,font=f,fill=30)
    d.line((130,185+i*90,1500,185+i*90),fill=60,width=2)
a=cv2.GaussianBlur(np.asarray(im,np.float32),(0,0),1.1)
M=cv2.getRotationMatrix2D((850,450),2.2,1);t=cv2.warpAffine(a,M,(1700,900),borderValue=250)
Image.fromarray(a.astype('uint8')).save('${OUT}/flat.pdf',resolution=200);Image.fromarray(t.astype('uint8')).save('${OUT}/tilt.pdf',resolution=200)
c=canvas.Canvas('${OUT}/lines.pdf',pagesize=(612,792));c.setFont('Helvetica',12)
for i,t in enumerate(['Customer: Northern Hydraulics Ltd','Order number for the parts 48213','Shipping by road on Friday morning']): c.drawString(72,700-i*16,t)
for i,t in enumerate(['All finished parts shall be wiped clean and allowed to reach room temperature before','any measurement is recorded by the operator, who then takes three readings along the','length of the bore and writes the largest of them down.']): c.drawString(72,600-i*14,t)
for i,t in enumerate(['1. Wipe the part clean with a dry cloth','2. Measure it at three places along it','3. Write the largest value on the sheet']): c.drawString(72,500-i*16,t)
c.save()
`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
const open = async (f, vp = { width: 1280, height: 900 }) => { const p = await (await b.newContext({ viewport: vp, serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); if (f) { await p.setInputFiles('#fileOpen', f); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.waitForTimeout(700); } return p; };
const save = async (p, n) => { const s = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (const c of o.bytes) t += String.fromCharCode(c); return { d: btoa(t), w: o.warnings }; }); fs.writeFileSync(`${OUT}/${n}.pdf`, Buffer.from(s.d, 'base64')); return s.w; };
const SAMPLE = new URL('../samples/sample-text.pdf', import.meta.url).pathname;
const TEXTS = ['English 中文简体 then words (ok)', 'हिन्दी में क्षत्रिय श्री कर्मचारी कि', 'ગુજરાતી ક્ષેત્ર જ્ઞાન શ્રી', '한국어 문장 테스트', 'ภาษาไทย ที่นี่ น้ำ', '日本語のテスト、漢字', 'বাংলা ক্ষমতা র্য কি', 'தமிழ் கொண்டு ஸ்ரீ', 'తెలుగు క్షేత్రం ಕನ್ನಡ മലയാളം', 'Plain ⌀ ± 5 µm Ω Я'];
{ const p = await open(SAMPLE);
  await p.evaluate((T) => { const A = window.__pdfstudio, e = A.S.pages[0]; e.objs.push(...T.map((t, i) => ({ id: 't' + i, type: 'text', text: t, rect: [72, 560 - i * 36, 540, 580 - i * 36], rot: 0, family: i === 2 ? 'serif' : 'sans', bold: i === 1, size: 16, color: '#111111' })), { id: 'ar', type: 'text', text: 'Arabic: مرحبا بالعالم 123 (نص) end', rect: [72, 170, 540, 190], rot: 0, family: 'sans', size: 16, color: '#111111' }); A.S.dirty = true; }, TEXTS);
  const w = await save(p, 'lang'); ok(!w.length, `every script has a font: no warning (${w.join(' | ')})`);
  const t = execFileSync('pdftotext', ['-l', '1', '-layout', `${OUT}/lang.pdf`, '-']).toString(); for (const x of TEXTS) ok(t.includes(x), `other readers find “${x}”`);
  ok(/Type0|CID/.test(execFileSync('pdffonts', [`${OUT}/lang.pdf`]).toString()) && fs.statSync(`${OUT}/lang.pdf`).size < 160000, `only the letters used are in the file (${fs.statSync(`${OUT}/lang.pdf`).size} bytes)`); await p.close();
  const q = await open(`${OUT}/lang.pdf`), L = await q.evaluate(async () => (await window.__pdfstudio.state.textLines(window.__pdfstudio.S.pages[0])).map(l => l.str)); for (const x of TEXTS) ok(L.includes(x), `opened here again: “${x}”`); ok(L.some(x => x.includes('مرحبا') && x.includes('بالعالم')), 'Arabic words read back whole'); await q.close();
  const px = execFileSync('python3', ['-c', `import subprocess;from PIL import Image;import numpy as np
subprocess.run(['pdftoppm','-r','100','-l','1','-gray','-singlefile','${OUT}/lang.pdf','${OUT}/lang']);a=np.asarray(Image.open('${OUT}/lang.pgm'));print(all((a[int((792-580+i*36)*100/72):int((792-556+i*36)*100/72),100:400]<128).sum()>120 for i in range(10)))`]).toString().trim(); ok(px === 'True', 'every line has ink on the page'); }
for (const [f, what] of [['flat', 'straight'], ['tilt', 'tilted']]) { const p = await open(`${OUT}/${f}.pdf`); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr, null, { timeout: 90000 }); await p.waitForTimeout(400); const t = await p.evaluate(() => window.__pdfstudio.state.ocrLines(window.__pdfstudio.S.pages[0]).map(l => l.str).join(' | ')); ok((t.match(/±/g) || []).length === 3 && (t.match(/µm/g) || []).length === 3, `${what} scan: three ± and three µm read (${t})`); await p.close(); }
{ const p = await open(`${OUT}/lines.pdf`); const at = async (k) => p.evaluate(async (k) => { const A = window.__pdfstudio, e = A.S.pages[0], all = await A.state.textLines(e), F = await import('./js/flow.js?v=' + A.version); const P = F.paragraphOf(all, all.find(l => l.str.includes(k))); return P ? P.lines.length : 1; }, k);
  ok(await at('Order number') === 1 && await at('Shipping') === 1 && await at('Customer') === 1, 'three separate lines: each edited by itself'); ok(await at('any measurement') === 3, 'a real paragraph still opens whole'); ok(await at('2. Measure') === 1, 'numbered items stay apart'); await p.close(); }
{ const p = await open(SAMPLE); await p.click('#btnSave'); await p.waitForSelector('.save-status.ok'); await p.waitForTimeout(700); ok(await p.locator('.save-status.ok').count() === 1, 'saved: the panel says so and goes on saying it');
  await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].objs.push({ id: 'r1', type: 'shape', sub: 'rect', rect: [100, 300, 200, 360], color: '#e5383b', width: 2, opacity: 1 }); state.emit('objs', S.pages[0].key); }); ok(/Changed since it was saved/.test(await p.textContent('.save-status')) && await p.isDisabled('[data-act="save-download"]'), 'a change after it: the panel says so, the old file is not offered');
  await p.click('[data-act="save-again"]'); await p.waitForSelector('.save-status.ok'); ok(await p.isEnabled('[data-act="save-download"]'), 'Save again: ready'); await p.close(); }
{ const p = await open(SAMPLE, { width: 1366, height: 800 }); await p.evaluate(() => window.__pdfstudio.viewer.setZoom(1.17)); await p.setViewportSize({ width: 500, height: 800 }); await p.waitForTimeout(900); const r = await p.evaluate(() => { const q = document.querySelector('.page').getBoundingClientRect(), V = window.__pdfstudio.V; return [q.left, q.right, V.scroller.clientWidth, V.scroller.scrollWidth]; }); ok(r[0] >= 0 && r[1] <= r[2] && r[3] <= r[2], `made narrow: the page fits, centred (${r.map(Math.round)})`); await p.close(); }
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); process.exit(bad ? 1 : 0);
