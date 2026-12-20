// 3.8.2 / 1.15.2: a table with a line drawn between its columns and gaps about a letter wide: each cell is a text of its own – one edited and coloured stays in its place, its
// neighbours and the line between them untouched. A list's numbers stay with their words. The ring is on the black dot for a PDF's own black. node tests/cells.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const PWM = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs'), kit = !!process.env.PW, eng = kit ? PWM.webkit : PWM.chromium;
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/', OUT = '/tmp/cells' + (new URL(BASE).port || ''); fs.mkdirSync(OUT, { recursive: true }); let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, errs = [];
const py = (s, ...a) => { const r = spawnSync('python3', ['-c', s, ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); return r.stdout; };
py(`import sys
from reportlab.pdfgen import canvas
c=canvas.Canvas(sys.argv[1],pagesize=(612,792));c.setFont('Helvetica',11);c.drawString(60,730,'SAMPLE RESULTS, NOT REAL');s=lambda t:c.stringWidth(t,'Helvetica',11)
R=[('Alder','0.6','Maple','0.01'),('Birch','0.02','Cedar','78.6'),('Hazel','< 0.01','Poplar','0.02'),('Linden and Elm','5.1','Rowan','4.8'),('Willow','0.03','Juniper','10.8'),('Yew','< 0.01','Cedar and Sum of Named Trees','99.9')]
for i,(a,v,b,w) in enumerate(R):
    y=690-i*27;c.drawString(60,y,a);c.drawString(206-s(v),y,v);c.drawString(221,y,'wt %');c.drawString(258,y,b);c.drawString(500-s(w),y,w);c.drawString(514,y,'wt %')
c.setLineWidth(.6);c.line(251,700,251,545)
for i,t in enumerate(['Every sample is kept for a month and then thrown away.','Results below the limit are shown with a sign before them.','The sheet is an example, made for a test, and means nothing.']): c.drawString(60,500-i*20,f'{i+1}.');c.drawString(82,500-i*20,t)
c.save()`, `${OUT}/t.pdf`);
const b = await eng.launch(kit ? {} : { executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), p = await (await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true })).newPage(); p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.waitForTimeout(900); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(900);
const L = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key).lines.map(l => [l.str, Math.round(l.x), Math.round(l.y)]); }), row = (y) => L.filter(l => l[2] === y).map(l => l[0]).join(' | ');
ok(row(663) === 'Birch | 0.02 | wt % | Cedar | 78.6 | wt %' && row(555) === 'Yew | < 0.01 | wt % | Cedar and Sum of Named Trees | 99.9 | wt %' && [690, 636, 609, 582].every(y => L.filter(l => l[2] === y).length === 6), `six cells in every row (${row(663)})`);
ok([500, 480, 460].every((y, i) => L.filter(l => l[2] === y).length === 1 && row(y).startsWith(`${i + 1}. `)), `a list's numbers stay with their words (${row(500).slice(0, 24)}…)`);
const tap = async (x, y) => { const q = await p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [a, c] = pv.vp.convertToViewportPoint(x, y), r = pv.el.getBoundingClientRect(); return [r.left + a, r.top + c]; }, [x, y]); await p.touchscreen.tap(...q); await p.waitForSelector('textarea.inl-ed'); await p.waitForTimeout(500); };
await tap(272, 585); const t = await p.evaluate(() => document.querySelector('textarea.inl-ed').value); ok(t === 'Juniper', `a tap on a cell opens that cell only (“${t}”)`); await p.evaluate(() => { const a = document.querySelector('textarea.inl-ed'); a.focus(); a.setSelectionRange(0, a.value.length); a.dispatchEvent(new Event('select')); }); await p.waitForTimeout(400);
const ring = () => p.evaluate(() => [...document.querySelectorAll('#propbar .sw[aria-pressed="true"]')].map(b => b.dataset.c).join()); ok(await ring() === '#111111', `the PDF's own black: the ring is on the black dot (${await ring()})`); { const e = await p.waitForSelector('#propbar .sw[data-c="#c62828"]'); await e.scrollIntoViewIfNeeded(); await e.tap(); await p.waitForTimeout(500); } ok(await ring() === '#c62828', 'red chosen: the ring is on red');
await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(600); await p.click('#btnSave'); await p.waitForFunction(() => !document.querySelector('[data-act="save-download"]')?.disabled && document.querySelector('[data-act="save-download"]'), null, { timeout: 30000 }); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="save-download"]')]); await dl.saveAs(`${OUT}/s.pdf`);
const d = JSON.parse(py(`import sys,json,subprocess,numpy as np
from PIL import Image
I=[]
for n in 'ts': subprocess.run(['pdftoppm','-r','144','-png','-singlefile',f'{sys.argv[1]}/{n}.pdf',f'{sys.argv[1]}/{n}'],check=True);I.append(np.asarray(Image.open(f'{sys.argv[1]}/{n}.png').convert('RGB')).astype(int))
a,b=I;m=np.abs(a-b).max(2)>60;cell=np.zeros_like(m);cell[int((792-594)*2):int((792-577)*2),int(256*2):int(300*2)]=1
r=b[int((792-594)*2):int((792-577)*2),int(256*2):int(300*2)];red=(r[:,:,0]>r[:,:,1]+60);x=np.flatnonzero(red.any(0))
line=b[int((792-699)*2):int((792-546)*2),int(250*2):int(252.5*2)].min(axis=(1,2))
print(json.dumps([int((m&~cell).sum()),int(red.sum()),float(x[0]/2+256) if len(x) else 0,int((line>170).sum())]))`, OUT)); ok(d[0] < 12, `nothing else on the page moved (${d[0]} dots differ outside the cell)`); ok(d[1] > 120 && Math.abs(d[2] - 258.5) < 1.2, `the word is red and where it was (starts at ${d[2]} pt)`); ok(d[3] === 0, `the line between the columns is whole (${d[3]} gaps)`);
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\ncells: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
