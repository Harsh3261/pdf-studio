// Scanner quality (2.39). node tests/scanq.mjs [base]
// 1) Clean-up on a synthetic page photo (paper grain, a shadow across a corner, normal print, faint pencil, thin
//    lines, a shaded box with text): Grayscale keeps the pencil visible with white paper (in the shadow too); Black &
//    white keeps the pencil and thin lines black, the shaded box clean (not blotchy), no specks, no shadow turned
//    black; compared with 2.38's output on the same picture.
// 1b) Black & white on a soft-focus, noisy phone photo of small print (2.39.2): letters solid (not hollow), edges
//    smooth (outline length against the true letters'), no specks on the paper, the shadowed corner included.
// 2) A black & white page is saved as a 1-bit picture (pikepdf), much smaller than the same page as JPEG.
// 3) The live camera waits for a readable page: out of focus, glare, too dark, too small → no automatic capture, the
//    reason on screen and the outline amber; a good page → captured; a page that stays blurry while held still is
//    taken after a while with a warning; with Auto off the reason shows next to "tap the button".
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OLD = process.env.OLD_BASE || null;
const OUT = '/tmp/scanqtest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
execFileSync('python3', [new URL('./live-frames.py', import.meta.url).pathname, OUT]);
const TRUTH = JSON.parse(fs.readFileSync(`${OUT}/truth.json`, 'utf8')), NAMES = Object.keys(TRUTH);
let r = sh('python3', ['-c', `
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W,H=1700,2200; rng=np.random.default_rng(3)
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',34); F2=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',30)
masks={}
def put(name, draw):
    m=Image.new('L',(W,H),0); draw(ImageDraw.Draw(m)); masks[name]=np.asarray(m)>128
put('print',lambda g:[g.text((120,200+i*70),'Bore diameter 25.000 mm measured at receiving %d'%i,fill=255,font=F) for i in range(8)])
put('pencil',lambda g:[g.text((120,900+i*70),'pencil note: deburr edge, recheck %d'%i,fill=255,font=F2) for i in range(5)])
put('thin',lambda g:[g.line([(120,1400+i*40),(1500,1400+i*40)],fill=255,width=2) for i in range(6)])
put('greybox',lambda g:g.rectangle([120,1700,900,1850],fill=255))
put('greyboxtext',lambda g:g.text((150,1750),'HEADER IN GREY BOX',fill=255,font=F))
blank=np.zeros((H,W),bool); blank[1900:2150,1000:1650]=True; blank[60:180,100:1600]=True; masks['blank']=blank
s=np.zeros((H,W),np.float32)
for n,v in [('print',0.85),('pencil',0.17),('thin',0.55),('greybox',0.33)]: s[masks[n]]=v
s[masks['greyboxtext']]=0.85
yy,xx=np.mgrid[0:H,0:W]; light=1.0-0.38*np.clip((xx/W+yy/H-1.0)*1.6,0,1)
img=228.0*light*(1-s)+rng.normal(0,5,(H,W))
im=Image.fromarray(np.clip(np.stack([img,img*0.98,img*0.94],-1),0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7)); im.save('${OUT}/page.jpg',quality=88)
masks['shadowpaper']=(light<0.8)&(s==0); masks['boxinside']=masks['greybox']&~masks['greyboxtext']
eroded=np.zeros_like(masks['boxinside']); eroded[1712:1838,132:888]=True; masks['boxinside']=masks['boxinside']&eroded
np.savez_compressed('${OUT}/masks.npz',**masks)`]);
if (r.status) { console.log(r.stderr); process.exit(1); }
const SRC = 'data:image/jpeg;base64,' + fs.readFileSync(`${OUT}/page.jpg`).toString('base64');
const SCORE = (f) => JSON.parse(sh('python3', ['-c', `
import numpy as np, json
from PIL import Image
M=np.load('${OUT}/masks.npz'); a=np.asarray(Image.open('${f}').convert('L')).astype(float); b=a<128
print(json.dumps({'mean':{k:round(float(a[M[k]].mean()),1) for k in ['print','pencil','thin','boxinside','greyboxtext','blank','shadowpaper']},'black':{k:round(float(b[M[k]].mean())*100,2) for k in ['print','pencil','thin','boxinside','greyboxtext','blank','shadowpaper']},'specks':int(b[M['blank']].sum())}))`]).stdout);
async function cleaned(p, mode, src = SRC) {
  const png = await p.evaluate(async ([mode, src]) => { const S = await import('./js/scan.js?v=' + window.__pdfstudio.version); const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const t = performance.now(); const r = S.enhance(g.getImageData(0, 0, c.width, c.height), mode, 0.5, 0.5); const ms = performance.now() - t; g.putImageData(r, 0, 0); return [c.toDataURL('image/png'), ms]; }, [mode, src]);
  return png;
}

// ---------- 1) clean-up quality ----------
{
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.goto(BASE); await p.waitForSelector('.tile');
  const res = {};
  for (const mode of ['gray', 'bw']) { const [png, ms] = await cleaned(p, mode); fs.writeFileSync(`${OUT}/new-${mode}.png`, Buffer.from(png.split(',')[1], 'base64')); res[mode] = { ...SCORE(`${OUT}/new-${mode}.png`), ms }; }
  let old = null;
  if (OLD) { await p.goto(OLD); await p.waitForSelector('.tile'); old = {}; for (const mode of ['gray', 'bw']) { const [png] = await cleaned(p, mode); fs.writeFileSync(`${OUT}/old-${mode}.png`, Buffer.from(png.split(',')[1], 'base64')); old[mode] = SCORE(`${OUT}/old-${mode}.png`); } }
  const g = res.gray, w = res.bw, cmp = (k, m, f) => old ? ` (2.38: ${old[m][f][k]})` : '';
  ok(g.mean.blank >= 250 && g.mean.shadowpaper >= 245, `Grayscale: paper white (${g.mean.blank}), in the shadow too (${g.mean.shadowpaper})${cmp('shadowpaper', 'gray', 'mean')}`);
  ok(g.mean.pencil <= 225 && g.mean.pencil >= 150, `Grayscale: faint pencil kept visible, mean ${g.mean.pencil}/255${cmp('pencil', 'gray', 'mean')}`);
  ok(g.mean.print <= 40 && g.mean.thin <= 110, `Grayscale: print black (${g.mean.print}), thin lines dark (${g.mean.thin})`);
  ok(w.black.pencil >= 85, `Black & white: faint pencil kept – ${w.black.pencil}% of its strokes black${cmp('pencil', 'bw', 'black')}`);
  ok(w.black.print >= 99 && w.black.thin >= 95 && w.black.greyboxtext >= 98, `Black & white: print ${w.black.print}%, thin lines ${w.black.thin}%, text in the shaded box ${w.black.greyboxtext}% black`);
  ok(w.black.boxinside <= 10, `Black & white: the shaded box comes out clean, not blotchy (${w.black.boxinside}% of its inside black)`);
  ok(w.specks === 0 && w.black.shadowpaper < 1, `Black & white: no specks on blank paper (${w.specks}), shadow not turned black (${w.black.shadowpaper}% of shadowed paper)`);
  ok(g.ms < 6000 && w.ms < 6000, `clean-up time on a 1700×2200 page: grayscale ${Math.round(g.ms)} ms, black & white ${Math.round(w.ms)} ms (desktop Chrome)`);
  // ---------- 1b) a soft-focus, noisy photo of small print ----------
  sh('python3', ['-c', `
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W,H=1700,2200; rng=np.random.default_rng(5)
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',22); F2=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',22)
m=Image.new('L',(W,H),0); g=ImageDraw.Draw(m)
for i in range(24): g.text((120,200+i*76),'Bore diameter 25.000 mm measured at receiving, lot %d'%i,fill=255,font=F if i%2 else F2)
tl=np.asarray(m).astype(float)/255; np.save('${OUT}/soft-truth.npy',tl>0.5)
yy,xx=np.mgrid[0:H,0:W]; light=1.0-0.38*np.clip((xx/W+yy/H-1.0)*1.6,0,1)
im=Image.fromarray(np.clip(228.0*light*(1-tl*0.85),0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5))
a=np.asarray(im).astype(float)+rng.normal(0,9,(H,W))
Image.fromarray(np.clip(np.stack([a,a*0.98,a*0.94],-1),0,255).astype(np.uint8)).save('${OUT}/soft.jpg',quality=85)`]);
  const SOFT = 'data:image/jpeg;base64,' + fs.readFileSync(`${OUT}/soft.jpg`).toString('base64');
  const softScore = (f) => JSON.parse(sh('python3', ['-c', `
import numpy as np, json
from PIL import Image
from scipy import ndimage as nd
t=np.load('${OUT}/soft-truth.npy'); b=np.asarray(Image.open('${f}').convert('L'))<128
reg=nd.binary_dilation(t,iterations=6); bb=b&reg; core=nd.binary_erosion(t,iterations=1)
per=lambda x: int((x[:,1:]!=x[:,:-1]).sum()+(x[1:,:]!=x[:-1,:]).sum())
print(json.dumps({'core':round(float(b[core].mean()*100),1),'edge':round(per(bb)/per(t),2),'specks':int(nd.label(b&~reg)[1]),'weight':round(float(bb.sum()/t.sum()),2)}))`]).stdout);
  await p.goto(BASE); await p.waitForSelector('.tile');
  const [spng] = await cleaned(p, 'bw', SOFT); fs.writeFileSync(`${OUT}/soft-bw.png`, Buffer.from(spng.split(',')[1], 'base64'));
  const sw = softScore(`${OUT}/soft-bw.png`);
  let so = null; if (OLD) { await p.goto(OLD); await p.waitForSelector('.tile'); const [opng] = await cleaned(p, 'bw', SOFT); fs.writeFileSync(`${OUT}/soft-old.png`, Buffer.from(opng.split(',')[1], 'base64')); so = softScore(`${OUT}/soft-old.png`); await p.goto(BASE); await p.waitForSelector('.tile'); }
  const sc = (k) => so ? ` (before: ${so[k]})` : '';
  ok(sw.core >= 99, `Soft-focus photo, black & white: letters solid, not hollow – ${sw.core}% of their insides black${sc('core')}`);
  ok(sw.edge <= 1.0, `Soft-focus photo: smooth edges – outline ${sw.edge}× the true letters' (ragged edges make it longer)${sc('edge')}`);
  ok(sw.specks === 0, `Soft-focus photo: no specks on the paper, shadowed corner included (${sw.specks})${sc('specks')}`);
  ok(sw.weight <= 2.6, `Soft-focus photo: letters not swollen into blobs (ink ${sw.weight}× the true letters')${sc('weight')}`);
  // ---------- 2) a black & white page is written as a 1-bit picture ----------
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.evaluate(() => localStorage.setItem('pdfstudio.keepScanSrc', '0')); // (the page's own picture compared: the photo as taken, kept in the file since 2.44.8, left out)
  const sizes = {};
  for (const mode of ['bw', 'gray']) {
    const bytes = await p.evaluate(async ([mode, src]) => {
      const m = window.__pdfstudio, S = await import('./js/scan.js?v=' + m.version); const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0);
      m.S.pages.length = 0; await S.pushScanPage(c.getContext('2d').getImageData(0, 0, c.width, c.height), mode, 0.5, 0.5, { scroll: false });
      const o = await m.save.buildPdf({}); return Array.from(o.bytes);
    }, [mode, SRC]);
    fs.writeFileSync(`${OUT}/scan-${mode}.pdf`, Buffer.from(bytes)); sizes[mode] = bytes.length;
  }
  const info = sh('python3', ['-c', `import pikepdf; p=pikepdf.open('${OUT}/scan-bw.pdf'); im=[v for v in p.pages[0].Resources.XObject.values() if v.get('/Subtype')=='/Image'][0]; print(int(im.BitsPerComponent), str(im.ColorSpace), int(im.Width), int(im.Height))`]).stdout.trim();
  const look = +sh('python3', ['-c', `
import subprocess, numpy as np
from PIL import Image
subprocess.run(['pdftoppm','-r','40','-png','-singlefile','${OUT}/scan-bw.pdf','${OUT}/sbw'])
a=np.asarray(Image.open('${OUT}/sbw.png').convert('L')).astype(float); print(round(float((a<128).mean()*100),2))`]).stdout.trim();
  const [bwW] = info.split(' ').slice(2).map(Number);
  ok(/^1 \/DeviceGray \d+ \d+$/.test(info) && bwW >= 1700 * 1.3 && sizes.bw < sizes.gray * 0.6, `Black & white page saved as a 1-bit picture, drawn at ${(bwW / 1700).toFixed(2)}× the photo's resolution for smoother edges (${info}); ${Math.round(sizes.bw / 1024)} KB vs ${Math.round(sizes.gray / 1024)} KB as grayscale JPEG`);
  ok(look > 1 && look < 20, `…and it renders as a page of black text on white (${look}% black at 40 dpi)`);
  await b.close();
}

// ---------- 3) the live camera waits for a readable page ----------
const FAKE = () => {
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1440; const g = cv.getContext('2d'); const imgs = {}; let cur = null;
  const paint = () => { if (cur && imgs[cur]) g.drawImage(imgs[cur], 0, 0); else { g.fillStyle = '#222'; g.fillRect(0, 0, 1920, 1440); } };
  setInterval(paint, 33);
  window.__cam = { async load(n, url) { const i = new Image(); i.src = url; await i.decode(); imgs[n] = i; }, show(n) { cur = n; paint(); } };
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
  navigator.mediaDevices.getUserMedia = async () => { paint(); return cv.captureStream(30); };
};
async function live(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  await ctx.addInitScript(FAKE);
  await ctx.addInitScript(() => { try { localStorage.setItem('pdfstudio.camReview', '0'); } catch { } });
  await ctx.route('**/__live/*', (rt) => rt.fulfill({ path: `${OUT}/${rt.request().url().split('/').pop()}`, contentType: 'image/jpeg' }));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.evaluate(async (names) => { for (const n of names) await window.__cam.load(n, `/__live/${n}.jpg`); }, NAMES);
  const st = () => p.evaluate(() => window.__pdfstudio.Scan.Live.liveState());
  const show = (n) => p.evaluate((n) => window.__cam.show(n), n);
  const tap = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); };
  await show('desk'); await tap('.tile[data-tile="scan"]');
  for (let i = 0; i < 60 && !(await st())?.running; i++) await p.waitForTimeout(100);
  await p.waitForTimeout(500);
  const state = () => p.evaluate(() => document.querySelector('#cam')?.dataset.state);
  for (const [frame, re, what] of [['blur', /Out of focus/, 'out of focus'], ['glare', /Glare on the page/, 'glare'], ['dark', /Too dark/, 'too dark'], ['small', /Move closer/, 'page too small']]) {
    await show(frame); await p.waitForTimeout(1600);
    const s = await st();
    ok(s.count === 0 && re.test(s.hint) && await state() === 'warn', `${tag} ${what}: no capture after 1.6 s held still – “${s.hint}”, outline amber${frame === 'blur' ? ` (focus ${s.sharp?.toFixed(2)})` : ''}`);
    await show('desk'); await p.waitForTimeout(500);
  }
  await show('A');
  let s = null; for (let i = 0; i < 40; i++) { s = await st(); if (s.count === 1) break; await p.waitForTimeout(100); }
  ok(s.count === 1, `${tag} a sharp, well-lit page is captured by itself (focus ${s.sharp?.toFixed(2)})`);
  await show('desk'); await p.waitForTimeout(600);
  // stays blurry while held still: taken after a while, with a warning
  await show('blurC');
  for (let i = 0; i < 60; i++) { s = await st(); if (s.count === 2) break; await p.waitForTimeout(100); }
  const tt = (await p.textContent('#toast')).trim();
  ok(s.count === 2 && /taken with a problem: out of focus/.test(tt), `${tag} a page that stays out of focus is taken after ~${3 * 0.9} s held still, with a warning – “${tt}”`);
  // Auto off: the reason next to "tap the button"
  await show('desk'); await p.waitForTimeout(400);
  await tap('[data-act="cam-auto"]'); await show('glare'); await p.waitForTimeout(1200);
  s = await st();
  ok(/Glare on the page.*tap the button to capture now/.test(s.hint), `${tag} Auto off: “${s.hint}”`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await live(false); await live(true);
const fl = results.filter(x => !x).length; console.log(`\nscanq: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
