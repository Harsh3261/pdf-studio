// 3.8.0 / 1.15.0: a curled card in four narrow columns, photographed on a floor: its sides come out straight, no floor at the corners, its lines level, its true shape –
// a crop set by hand inside the paper is kept – and its tiny print is read, one column after the other. A line only looked at stays the page's own.
// node tests/bentpage.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/bentpage${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true }); let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, errs = [];
const py = (s, ...a) => { const r = spawnSync('python3', ['-c', s, ...a], { encoding: 'utf8', maxBuffer: 1e8 }); if (r.status) throw new Error(r.stderr); return r.stdout; };
py(`
import sys,json,random,glob,numpy as np,cv2
from PIL import Image,ImageDraw,ImageFont
O=sys.argv[1];W0='valve pump gauge bore depth surface finish pressure record reading supplier seal spring housing thread torque washer the and with for each after before until when not may only any other points program account member store offer'.split()
FF=glob.glob('/usr/share/fonts/**/LiberationSansNarrow-Regular.ttf',recursive=True) or glob.glob('/usr/share/fonts/**/LiberationSans-Regular.ttf',recursive=True)
def page(W,H,z,g,step,blank=0):
    R=random.Random(5);f=ImageFont.truetype(FF[0],z);im=Image.new('RGB',(W,H),(246,245,242));d=ImageDraw.Draw(im);m=int(W*.04);cw=(W-2*m-g*3)//4;words=[]
    for c in range(4):
        x0=m+c*(cw+g);y=int(H*.03)
        while y<H*.96:
            for i in range(R.randint(4,10)):
                if y>H*.96: break
                L=[];l=0
                while True:
                    w=R.choice(W0);q=d.textlength(w,font=f)
                    if l+q>cw: break
                    L.append((w,q));l+=q+z*.28
                gap=(cw-sum(q for _,q in L))/max(1,len(L)-1) if len(L)>2 else z*.28;x=x0
                for w,q in L: d.text((x,y),w,font=f,fill=(38,38,42));words.append(w);x+=q+min(gap,z*.9)
                y+=step
            y+=step*.8
    return im,words
im,w=page(1840,2790,15,44,14*1.12);a=np.asarray(im).astype(np.float32);a=cv2.GaussianBlur(a,(0,0),.75)+np.random.default_rng(1).normal(0,2,a.shape);Image.fromarray(np.clip(a,0,255).astype(np.uint8)).save(O+'/tiny.jpg',quality=93);json.dump(w,open(O+'/tiny.json','w'))
im,w=page(1500,2280,20,44,25);t=np.asarray(im);cv2.imwrite(O+'/truth.png',t[:,:,::-1]);H,W=t.shape[:2];Y,X=np.mgrid[0:2900,0:2100].astype(np.float32);u=(X-300)/W;v=(Y-310)/H
top=.030*np.sin(np.clip(u,0,1)*np.pi)-.012*np.clip(1-u*2.5,0,1);foot=.012*np.sin(np.clip(u,0,1)*2*np.pi);left=.022*np.sin(np.clip(v,0,1)*np.pi);right=-.016*np.sin(np.clip(v,0,1)*np.pi)
vv=(v+top)/(1+top-foot);uu=(u-left)/(1-left+right);m=((uu>0)&(uu<1)&(vv>0)&(vv<1)).astype(np.float32);p=cv2.remap(t,(uu*(W-1)).astype(np.float32),(vv*(H-1)).astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
r=np.random.default_rng(2);n=cv2.resize(r.normal(0,1,(60,40)).astype(np.float32),(2100,2900),interpolation=cv2.INTER_CUBIC);fl=np.array([92,62,42],np.float32)*(1+.25*n[...,None]);m=cv2.GaussianBlur(m,(0,0),1)[...,None];o=fl*(1-m)+p*.95*m;o=cv2.GaussianBlur(o,(0,0),.7)+r.normal(0,2,o.shape);Image.fromarray(np.clip(o,0,255).astype(np.uint8)).save(O+'/bent.jpg',quality=92)`, OUT);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio);
const run = (hand, quad) => p.evaluate(async ([u, hand, quad]) => { const v = new URL(document.querySelector('script[type=module]').src).search, S = await import(new URL('js/scan.js' + v, document.baseURI).href), i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); const im = g.getImageData(0, 0, c.width, c.height); let q = quad; if (!q) { const k = 800 / Math.max(c.width, c.height), s = document.createElement('canvas'); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height); const d = S.detectQuad(s.getContext('2d').getImageData(0, 0, s.width, s.height)); q = (d?.quad || d).map(([x, y]) => [x / k, y / k]); }
  const [W, H] = S.outSize(q, S.OUT_SIDE, c.width, c.height), o = S.straighten(im, q, W, H, hand).flat; c.width = o.width; c.height = o.height; c.getContext('2d').putImageData(o, 0, 0); return { W: o.width, H: o.height, q, u: c.toDataURL('image/jpeg', .94).split(',')[1] }; }, ['data:image/jpeg;base64,' + fs.readFileSync(`${OUT}/bent.jpg`).toString('base64'), hand, quad]);
const r = await run(false); fs.writeFileSync(`${OUT}/flat.jpg`, Buffer.from(r.u, 'base64')); ok(Math.abs(r.H / r.W - 1.52) < 0.045, `the page's shape: ${(r.H / r.W).toFixed(3)} (true 1.520)`);
const m = JSON.parse(py(`
import sys,cv2,json,numpy as np
a=cv2.imread(sys.argv[1]);h,w=a.shape[:2];e=int(w*.012);s=a[:,:,2].astype(int);rim=np.concatenate([s[e:e+3].ravel(),s[-e-3:-e].ravel(),s[:,e:e+3].ravel(),s[:,-e-3:-e].ravel()]);t=cv2.imread(sys.argv[2],0);H,W=t.shape;g=cv2.resize(cv2.cvtColor(a,cv2.COLOR_BGR2GRAY),(W,H),interpolation=cv2.INTER_AREA);g=cv2.GaussianBlur(g,(0,0),1.4);t=cv2.GaussianBlur(t,(0,0),1.4);D=[]
for y in np.linspace(120,H-120,14).astype(int):
    for x in np.linspace(130,W-130,9).astype(int):
        q=t[y-45:y+45,x-95:x+95]
        if q.std()<10: continue
        y0,x0=max(0,y-45-90),max(0,x-95-90);z=cv2.matchTemplate(g[y0:y+135,x0:x+185],q,cv2.TM_CCOEFF_NORMED);_,v,_,l=cv2.minMaxLoc(z)
        if v>.4: D.append(np.hypot(l[0]+x0-(x-95),l[1]+y0-(y-45))/H*100)
print(json.dumps([float((rim<140).mean()),float(np.sqrt(np.mean(np.square(D)))),len(D)]))`, `${OUT}/flat.jpg`, `${OUT}/truth.png`));
ok(m[0] < 0.004, `no floor along its sides (${(m[0] * 100).toFixed(1)} %)`); ok(m[2] > 60 && m[1] < 0.8, `everything lies where it belongs (off by ${m[1].toFixed(2)} % of the height on average, ${m[2]} places)`);
// a crop inside the paper, set by hand: stays
{ const q = [[480, 560], [1620, 560], [1620, 2300], [480, 2300]], c = await run(true, q), n = await run(true, r.q); ok(Math.abs(c.H / c.W - 1740 / 1140) < 0.02, `corners set by hand inside the paper are kept (${c.W} × ${c.H})`); ok(Math.abs(n.H / n.W - 1.52) < 0.06, 'corners set by hand at the paper’s corners still follow its sides'); }
// tiny print
await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')); await p.setInputFiles('#fileImages', `${OUT}/tiny.jpg`); await p.waitForSelector('#sheet[data-kind="photos"]'); await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(400); await p.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p.waitForSelector('[data-act="ocr-run"]'); { const c = p.locator('[data-act="ocr-careful"]'); if (!(await c.isChecked())) await c.click(); } await p.click('[data-act="ocr-run"]'); await p.waitForSelector('.ocr-result', { timeout: 500000 });
fs.writeFileSync(`${OUT}/read.json`, JSON.stringify(await p.evaluate(() => window.__pdfstudio.S.pages[0].ocr.words.map(w => w.t)))); const o = JSON.parse(py(`
import json,sys,difflib
t=json.load(open(sys.argv[1]));o=' '.join(json.load(open(sys.argv[2]))).split();print(json.dumps([len(t),sum(b.size for b in difflib.SequenceMatcher(None,t,o,autojunk=False).get_matching_blocks())/len(t)]))`, `${OUT}/tiny.json`, `${OUT}/read.json`)); ok(o[1] > 0.93, `tiny print in four columns: ${(o[1] * 100).toFixed(1)} % of ${o[0]} words right and in order`);
// a typeface whose a looks like an o; and a table, which is not read in columns
{ const z = await p.evaluate(async () => { const v = new URL(document.querySelector('script[type=module]').src).search, F = await import(new URL('js/ocrfuse.js' + v, document.baseURI).href), mk = (t, i) => ({ t, a: [50 + (i % 9) * 40, 700 - 12 * Math.floor(i / 9)], b: [80 + (i % 9) * 40, 700 - 12 * Math.floor(i / 9)], h: 8, c: 92, l: Math.floor(i / 9) }), T = (s) => { const w = s.split(' ').map(mk); F.finish(w); return w.map(x => x.t).join(' '); }; const T2 = []; for (let r = 0; r < 24; r++) ['Groove', 'width', (20 + r) + '.50', (20 + r) + '.52', 'Pass'].forEach((t, c) => T2.push({ t, a: [[50, 85, 200, 300, 400][c], 700 - 14 * r], b: [[80, 110, 225, 325, 425][c], 700 - 14 * r], h: 8, c: 95, l: r })); const was = T2.map(x => x.t).join(); F.finish(T2);
    return { a: T('moy ond the purchose of ony progrom thot you hove corefully reod for your occount is on offer to moke ond to send by post or on line ond ogree'), b: T('please go to the shop on the corner and look for ond one more time'), t: T2.map(x => x.t).join() === was }; }); ok(z.a === 'may and the purchase of any program that you have carefully read for your account is on offer to make and to send by post or on line and agree', `a typeface with a round a: “${z.a}”`); ok(z.b.includes('go to the shop on the corner') && z.b.includes('look for ond one more'), `one such word changes nothing (“${z.b}”)`); ok(z.t, 'the rows of a table stay rows'); }
// opened, nothing changed, closed
{ const q = await (await b.newContext({ serviceWorkers: 'block', viewport: { width: 1300, height: 900 } })).newPage(); await q.goto(BASE); await q.waitForFunction(() => window.__pdfstudio); await q.setInputFiles('#fileOpen', fileURLToPath(new URL('./files/scan-form.pdf', import.meta.url))); await q.waitForFunction(() => window.__pdfstudio.S.pages.length && document.querySelector('#busy').hidden); await q.evaluate(() => window.__pdfstudio.setTool('edittext')); await q.waitForFunction(() => document.querySelectorAll('.tbox-row').length >= 2, null, { timeout: 60000 }); await q.waitForTimeout(800); for (const s of ['.tbox:not(.tbox-row)', '.tbox-row']) { await q.locator(s).first().click(); await q.waitForSelector('.inl-ed'); await q.waitForTimeout(1200); await q.keyboard.press('Escape'); await q.waitForTimeout(500); }
  ok(await q.evaluate(() => window.__pdfstudio.S.pages[0].objs.length) === 0, 'a line and a row of boxes only looked at are not marked as edited'); await q.locator('.tbox:not(.tbox-row)').first().click(); await q.waitForSelector('.inl-ed'); await q.keyboard.type(' x'); await q.keyboard.press('Escape'); await q.waitForTimeout(500); ok(await q.evaluate(() => window.__pdfstudio.S.pages[0].objs.length) === 1, '…one that was changed is'); { const r = await q.evaluate(() => { const r = document.querySelector('.obj').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await q.mouse.click(...r); } await q.waitForTimeout(600); ok(await q.evaluate(() => !!document.querySelector('.inl-ed')), '…and one tap opens it again'); await q.evaluate(() => { window.__pdfstudio.S.dirty = false; }); }
ok(!errs.length, 'no errors ' + errs.slice(0, 2).join(' | ')); console.log(`\n${good} passed, ${bad} failed`); await b.close(); process.exit(bad ? 1 : 0);
