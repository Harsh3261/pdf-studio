// 3.5.0 / 1.12.0: better scans – bent pages pushed flat, fingers at the edge painted over, blurred pictures noticed. All pictures are made here.
// node tests/flatpages.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/flatpages${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true }); const FONT = new URL('../fonts/', import.meta.url).pathname;
const r = spawnSync('python3', ['-c', `
import sys,json,math,random,numpy as np,cv2
from PIL import Image,ImageDraw,ImageFont
O,F=sys.argv[1:3]; random.seed(4); np.random.seed(4); W,H=1275,1650
f=ImageFont.truetype(F+'LiberationSans-Regular.ttf',24)
T=['Check the bore with a plug gauge and write the reading on the traveller, then sign it.','Torque the tie rods to 85 in a cross pattern, then to 140 in two more passes.','The bearing housing is pressed into the end plate before the seal kit is fitted there.','Hold test pressure at 3,000 for 60 seconds and note any drop on the sheet below.']
def text(n=26,extra=None):
    im=Image.new('RGB',(W,H),(250,249,244));g=ImageDraw.Draw(im)
    for i in range(n): g.text((120,130+i*54),T[i%4],font=f,fill=(32,32,36))
    if extra: extra(g,im)
    return np.array(im)[:,:,::-1].astype(np.float32)
ys,xs=np.mgrid[0:H,0:W].astype(np.float32);u=xs/W;v=ys/H
bend=lambda a,d:cv2.remap(a,xs,(ys-(d*H)).astype(np.float32),cv2.INTER_CUBIC,borderValue=(244,249,250))
def photo(a,name,fingers=(),desk=(52,60,66),blur=0,shake=0,light=True):
    h,w=1900,1500; q=np.float32([[112,118],[1390,96],[1428,1790],[78,1806]]); bg=np.zeros((h,w,3),np.float32)+np.array(desk[::-1],np.float32)+np.random.normal(0,5,(h,w,1))
    M=cv2.getPerspectiveTransform(np.float32([[0,0],[W,0],[W,H],[0,H]]),q); p=cv2.warpPerspective(a,M,(w,h),flags=cv2.INTER_LINEAR); m=cv2.warpPerspective(np.ones((H,W),np.float32),M,(w,h)); im=bg*(1-m[:,:,None])+p*m[:,:,None]
    for (x,y,ang,L,R,c) in fingers: # a fingertip from outside the page inwards
        t=math.radians(ang); Y,X=np.mgrid[0:h,0:w].astype(np.float32); a0=(X-x)*math.cos(t)+(Y-y)*math.sin(t); b0=-(X-x)*math.sin(t)+(Y-y)*math.cos(t); d=np.where(a0>0,np.hypot(a0,b0),np.abs(b0)); k=np.clip((R-d)/2.5,0,1)*(a0>-L); sh=np.clip((R*1.35-d)/(R*.35),0,1)*(a0>-L)*.35; shade=1-.28*np.clip(d/R,0,1)**2
        im=im*(1-sh[:,:,None]); im=im*(1-k[:,:,None])+np.array(c[::-1],np.float32)*shade[:,:,None]*k[:,:,None]
    if light: im*= (1-.25*(np.mgrid[0:h,0:w][0]/h))[:,:,None]*np.array([.93,.98,1.0])
    if blur: im=cv2.GaussianBlur(im,(0,0),blur)
    if shake: K=np.zeros((shake,shake),np.float32);K[shake//2]=1/shake;im=cv2.filter2D(im,-1,K)
    im+=np.random.normal(0,3,im.shape); cv2.imwrite(f'{O}/{name}.jpg',np.clip(im,0,255).astype(np.uint8),[1,90]); return q.tolist()
Q={}
Q['plain']=photo(text(),'plain')
Q['spine']=photo(bend(text(),.045*np.exp(-u*6)*(1-2*v)),'spine'); Q['curl']=photo(bend(text(),.022*np.sin(np.pi*u)),'curl'); Q['wave']=photo(bend(text(),.011*np.sin(2.2*np.pi*u+.5)*(1.2-v)),'wave')
tones={'light':(232,186,160),'middle':(190,130,98),'dark':(118,76,56)}
for n,c in tones.items(): Q['finger_'+n]=photo(text(),'finger_'+n,[(150,1150,0,400,46,c),(1370,760,180,400,44,c)])
Q['finger_foot']=photo(text(),'finger_foot',[(700,1742,-90,400,52,tones['middle'])])
def logo(g,im): g.rectangle([0,60,78,190],fill=(196,60,44)); g.ellipse([1180,1400,1275,1500],fill=(214,120,70)); g.rectangle([0,900,60,1010],fill=(206,150,118))
Q['logo']=photo(text(extra=logo),'logo')
Q['wood']=photo(text(),'wood',desk=(176,122,84))
def pic(g,im):
    for y in range(600,1000): g.line([(0,y),(420,y)],fill=(200-(y-600)//6,140-(y-600)//8,110-(y-600)//9))
Q['picture']=photo(text(12,pic),'picture')
Q['blurred']=photo(text(),'blurred',blur=4.2); Q['shaken']=photo(text(),'shaken',shake=15); Q['abit']=photo(text(),'abit',blur=1.1)
Q['rows']=photo(text(3),'rows'); json.dump(Q,open(O+'/q.json','w'))
cv2.imwrite(O+'/flat.png',text().astype(np.uint8))`, OUT, FONT], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const Q = JSON.parse(fs.readFileSync(`${OUT}/q.json`)); let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, errs = [];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio);
const run = async (n) => { const x = await p.evaluate(async ([u, q]) => {
  const v = new URL(document.querySelector('script[type=module]').src).search, C = await import(new URL('js/curves.js' + v, location.href)), S = window.__pdfstudio.Scan, i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); const im = g.getImageData(0, 0, c.width, c.height);
  const [W, H] = S.outSize(q, 3300, c.width, c.height), t = performance.now(), { flat, angle } = S.straighten(im, q, W, H), ms = performance.now() - t, plain = S.warp(im, q, W, H), B = C.bendOf(flat), B0 = C.bendOf(plain); let diff = 0; for (let k = 0; k < flat.data.length; k += 4) if (Math.abs(flat.data[k + 1] - plain.data[k + 1]) > 24) diff++;
  // skin left near the edge, and the colour at three places of the logo page
  const at = (x, y) => { const o = 4 * (Math.round(y * H) * W + Math.round(x * W)); return [...flat.data.slice(o, o + 3)]; }; let skin = 0; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { if (x > W * 0.12 && x < W * 0.88 && y < H * 0.9) continue; const o = 4 * (y * W + x), r = flat.data[o], g = flat.data[o + 1], b = flat.data[o + 2]; if (r > b * 1.35 && r - b > 24) skin++; }
  c.width = W; c.height = H; g.putImageData(flat, 0, 0); return { ms: Math.round(ms), angle, bent: B?.most, worst: B?.w1 === undefined ? null : B.w0, was: B0?.most, wasWorst: B0?.w0, fingers: flat.fingers || 0, bend: flat.bend || 0, diff: diff / (W * H), skin: skin * 4 / (W * H), logo: at(0.03, 0.075), tan: at(0.02, 0.58), url: c.toDataURL('image/jpeg', 0.8), blur: S.blurOf(flat) };
}, ['data:image/jpeg;base64,' + fs.readFileSync(`${OUT}/${n}.jpg`).toString('base64'), Q[n]]); fs.writeFileSync(`${OUT}/${n}_out.jpg`, Buffer.from(x.url.split(',')[1], 'base64')); return x; };
let x = await run('plain'); ok(!x.bend && !x.fingers && x.diff < 0.002 && !x.blur, `a flat, sharp page is left exactly as it is (${(x.diff * 100).toFixed(2)}% changed, ${x.ms} ms)`);
for (const n of ['spine', 'curl', 'wave']) { x = await run(n); ok(x.bend && x.worst < 1 && x.wasWorst > 1.6, `${n}: the lines of text come out straight (off by ${x.wasWorst?.toFixed(1)} before, ${x.worst?.toFixed(1)} after; ${x.ms} ms)`); }
for (const n of ['light', 'middle', 'dark']) { x = await run('finger_' + n); ok(x.fingers === 2 && x.skin < 0.0012, `fingers at both edges are gone, ${n} skin (${x.fingers} found, ${(x.skin * 100).toFixed(2)}% left)`); }
x = await run('finger_foot'); ok(x.fingers === 1, `a finger at the foot of the page (${x.fingers})`);
x = await run('logo'); ok(!x.fingers && x.logo[0] > x.logo[2] * 1.8 && x.tan[0] > x.tan[2] * 1.2, `a red logo, an orange dot and a skin-coloured box at the edge stay (${x.logo} · ${x.tan})`);
x = await run('wood'); ok(!x.fingers && x.diff < 0.004, `a page on a wooden table: nothing painted over (${x.fingers})`); x = await run('picture'); ok(!x.fingers, `a warm picture at the edge stays (${x.fingers})`);
x = await run('blurred'); ok(/Out of focus/.test(x.blur), `out of focus is noticed (“${x.blur}”)`); x = await run('shaken'); ok(/Shaken/.test(x.blur), `a shaken picture is noticed (“${x.blur}”)`); x = await run('abit'); ok(!x.blur, `a little soft is fine (“${x.blur}”)`); x = await run('rows'); ok(!x.bend, 'three lines only: no guessing');
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\nflatpages: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
