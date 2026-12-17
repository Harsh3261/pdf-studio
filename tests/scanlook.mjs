// Text edited on a scan is set in the scan's own look (1.7.0): nearest font and weight, words left alone keep their pixels,
// the ink is as dark as the scan's, the words stay searchable; undo, Scan look off, a paragraph, a photo page; and OCR
// reads Ø ± ° and a grainy page. node tests/scanlook.mjs [base]
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = '/tmp/scanlook'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, py = (s, ...a) => execFileSync('python3', ['-c', s, ...a]).toString().trim();
py(`
import numpy as np,cv2
from PIL import Image,ImageDraw,ImageFont
F='${new URL('../fonts/', import.meta.url).pathname}'
def mk(name,font,lines,noise,step=26,S=3,k=200/72):
    W,H=int(612*k*S),int(792*k*S);im=Image.new('L',(W,H),255);d=ImageDraw.Draw(im);f=ImageFont.truetype(F+font,int(12*k*S))
    for i,t in enumerate(lines): d.text((72*k*S,(72+step*i)*k*S),t,font=f,fill=0)
    a=cv2.GaussianBlur(cv2.resize(np.asarray(im,np.float32)/255,(W//S,H//S),interpolation=cv2.INTER_AREA),(0,0),.8);r=np.random.default_rng(1);n=cv2.GaussianBlur(r.normal(0,1,a.shape).astype(np.float32),(0,0),.6)
    v=np.clip(45+195*a+n/n.std()*noise,0,255).astype(np.uint8);Image.fromarray(v).save(f'${OUT}/{name}.jpg',quality=88);Image.fromarray(v).save(f'${OUT}/{name}.pdf',resolution=200)
mk('serif','LiberationSerif-Regular.ttf',['Certificate number 48213','Date of shipment: 14 March 2025','Material: steel bar, quenched and tempered','Quantity accepted 24 of 25 pieces'],5)
mk('bold','LiberationSans-Bold.ttf',['Certificate number 48213','Date of shipment: 14 March 2025','Quantity accepted 24 of 25 pieces'],5)
mk('para','LiberationSerif-Regular.ttf',['All finished parts shall be wiped clean and allowed to reach','room temperature before any measurement is recorded by the','operator, who then takes three readings along the length.'],5,14.5)
mk('dims','LiberationSans-Regular.ttf',['Bore \\u00d825.00 \\u00b10.05 mm','Chamfer 45\\u00b0 \\u00b11\\u00b0','Rod \\u00d81.500 \\u00b1.005'],4)
mk('grain','LiberationSans-Regular.ttf',['Certificate number 48213','Quantity accepted 24 of 25 pieces','Inspected and approved for shipment'],34)
`);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
const open = async (f, vp = { width: 1200, height: 900 }) => { const p = await (await b.newContext({ viewport: vp, serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/${f}.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr, null, { timeout: 90000 }); await p.waitForTimeout(900); return p; };
const words = (p) => p.evaluate(() => window.__pdfstudio.state.ocrLines(window.__pdfstudio.S.pages[0]).map(l => l.str).join('\n'));
const edit = async (p, has, from, to) => { const at = await p.evaluate((k) => { const { S, V, state } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), L = state.ocrLines(S.pages[0]).find(l => l.str.includes(k)), r = pv.vpRect(L.rect), q = pv.el.getBoundingClientRect(); return [q.left + (r[0] + r[2]) / 2, q.top + (r[1] + r[3]) / 2]; }, has); await p.mouse.click(...at); await p.waitForSelector('.inl-ed'); await p.evaluate(([a, z]) => { const e = document.querySelector('.inl-ed'); e.value = e.value.replace(a, z); e.dispatchEvent(new Event('input', { bubbles: true })); }, [from, to]); await p.waitForFunction(() => window.__pdfstudio.S.pages[0].objs.at(-1)?.scan, null, { timeout: 20000 }); await p.keyboard.press('Escape'); await p.waitForSelector('.scan-look', { state: 'attached', timeout: 10000 }); await p.waitForTimeout(300); return p.evaluate(() => { const { coverImg, ...o } = window.__pdfstudio.S.pages[0].objs.at(-1); return o; }); };
const save = async (p, n) => { const s = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (const c of o.bytes) t += String.fromCharCode(c); return btoa(t); }); fs.writeFileSync(`${OUT}/${n}.pdf`, Buffer.from(s, 'base64')); execFileSync('pdftoppm', ['-r', '200', '-png', '-singlefile', `${OUT}/${n}.pdf`, `${OUT}/${n}`]); return execFileSync('pdftotext', ['-layout', `${OUT}/${n}.pdf`, '-']).toString(); };
for (const [f, fam, bold] of [['serif', 'serif', false], ['bold', 'sans', true]]) {
  const p = await open(f), o = await edit(p, 'Date of', '14 March 2025', '27 March 2026');
  ok(o.family === fam && o.bold === bold && Math.abs(o.size - 12) < 1, `${f}: font ${o.family}${o.bold ? ' bold' : ''} ${o.size} pt found`);
  const t = await save(p, f + '-out'); ok(t.includes('27 March 2026') && !t.includes('14 March 2025'), `${f}: the new words are searchable, the old ones gone`);
  const m = JSON.parse(py(`
import cv2,numpy as np,json
import subprocess
def R(n): # (drawn large, then brought down: a reader rounds a picture's place to whole dots)
    subprocess.run(['pdftoppm','-r','800','-gray','-singlefile',n+'.pdf',n+'-big'],check=True);return cv2.resize(cv2.imread(n+'-big.pgm',0),(1700,2200),interpolation=cv2.INTER_AREA).astype(float)
a=R('${OUT}/${f}');b=R('${OUT}/${f}-out');k=200/72
def z(i,x0,x1,y0=97,y1=113): q=i[int(y0*k):int(y1*k),int(x0*k):int(x1*k)];return q
keep=np.abs(z(a,72,150)-z(b,72,150)).mean();ink=lambda q:float(np.median(q)-np.percentile(q,4))
print(json.dumps(dict(keep=keep,old=ink(z(a,170,240)),new=ink(z(b,170,240)),paper=abs(float(np.median(z(a,300,500))-np.median(z(b,300,500)))))))`));
  ok(m.keep < 6, `${f}: the words left alone keep their own pixels (mean difference ${m.keep.toFixed(1)} of 255)`); ok(Math.abs(m.old - m.new) < 28, `${f}: the new ink is as dark as the scan's (${m.old.toFixed(0)} / ${m.new.toFixed(0)})`);
  if (f === 'serif') {
    await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.at(-1); window.__pdfstudio.setTool('select'); }); const q = await p.evaluate(() => { const { S, V } = window.__pdfstudio, o = S.pages[0].objs.at(-1), pv = V.views.get(S.pages[0].key), r = pv.vpRect(o.rect), z = pv.el.getBoundingClientRect(); return [z.left + (r[0] + r[2]) / 2, z.top + (r[1] + r[3]) / 2]; });
    await p.mouse.click(...q); await p.waitForSelector('[data-act="scan-look"]', { state: 'attached' }); await p.locator('[data-act="scan-look"]').evaluate(x => x.click()); await p.waitForTimeout(300);
    ok(await p.locator('.scan-look').count() === 0 && /Date of shipment: 27 March 2026/.test(await save(p, 'off')), 'Scan look off: plain text, still saved'); await p.click('#btnUndo'); await p.waitForTimeout(500); ok(await p.locator('.scan-look').count() > 0, 'Undo brings the scan look back');
  }
  await p.close();
}
{ const p = await open('para'), o = await edit(p, 'room temperature', 'any measurement', 'each new measurement'); const t = await save(p, 'para-out'); ok(/each new/.test(t.replace(/\s+/g, ' ')) && !/any measurement/.test(t.replace(/\s+/g, ' ')), `paragraph on a scan: rewrapped and saved (${o.wrapW ? 'as a paragraph' : 'as a line'})`); await p.screenshot({ path: `${OUT}/para-screen.png` }); await p.close(); }
{ const p = await open('dims'), t = await words(p); ok(/Ø25\.00 ±0\.05/.test(t) && /45° ±1°/.test(t) && /Ø1\.500 ±\.005/.test(t), `OCR reads Ø ± ° (${t.replace(/\n/g, ' | ')})`); await p.close(); }
{ const p = await open('grain'), t = await words(p); ok(/48213/.test(t) && /24 of 25/.test(t) && /approved/.test(t), `OCR reads a grainy page (${t.replace(/\n/g, ' | ')})`); await p.close(); }
{ // a photo page (Photos to PDF), the old picture path
  const p = await (await b.newContext({ viewport: { width: 1200, height: 900 }, serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); await p.evaluate(() => window.__pdfstudio.Panels.openPhotos()); await p.setInputFiles('#fileImages', `${OUT}/serif.jpg`);
  const mk = p.locator('#sheet button', { hasText: /Create|Make|Add/ }).last(); await mk.waitFor(); await p.waitForTimeout(800); await mk.click(); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 20000 }); await p.waitForTimeout(600); if (await p.locator('#modal:not([hidden])').count()) await p.locator('#modalActions button').first().click();
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr, null, { timeout: 90000 }); await p.waitForTimeout(900); const o = await edit(p, 'Quantity', '24 of', '23 of'); ok(o.family === 'serif' && /23 of 25/.test(await save(p, 'photo-out')), `photo page: edited in the scan's look (${o.family} ${o.size})`); await p.close(); }
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); process.exit(bad ? 1 : 0);
