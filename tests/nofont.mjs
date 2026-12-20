// 3.10.2 / 1.17.2, 3.10.3 / 1.17.3: a letter the PDF's own font lists but does not have (a box, or nothing) comes from the look-alike – on screen, while typing and in the saved file.
// The page is made by nofont-fixture.py, all invented. node tests/nofont.mjs [base]
import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const PWM = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs'), kit = !!process.env.PW, eng = kit ? PWM.webkit : PWM.chromium;
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/', OUT = '/tmp/nofont' + (new URL(BASE).port || ''); fs.mkdirSync(OUT, { recursive: true });
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
execFileSync('python3', [fileURLToPath(new URL('./nofont-fixture.py', import.meta.url)), `${OUT}/in.pdf`]);
const b = await eng.launch(kit ? {} : { executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), p = await (await b.newContext({ serviceWorkers: 'block', viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 3, acceptDownloads: true })).newPage(), errs = [];
p.on('pageerror', e => errs.push(e.message));
const open = async (f) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.waitForTimeout(900); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(900); };
const spot = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [a, c] = pv.vp.convertToViewportPoint(x, y); V.scroller.scrollTop = pv.el.offsetTop + 60; const r = pv.el.getBoundingClientRect(); return [r.left + a, r.top + c]; }, [x, y]);
// (the page scrolls first; then the tap, and nothing is typed before the text is open)
const tap = async (x, y) => { await spot(x, y); await p.waitForTimeout(400); await p.mouse.click(...await spot(x, y)); await p.waitForFunction(() => document.querySelector('.inl-ed'), null, { timeout: 8000 }); await p.waitForTimeout(400); };
await open(`${OUT}/in.pdf`);
const NAMES = ['pointed at the box', 'left empty', 'a CID font, pointed at the box', 'CFF, drawn as the box', 'n listed twice, first as the box', 'Type 1 as TeX embeds it'], LINES = ['Test piece A 0.12 mm', 'Second line B 0.34 mm', 'Third entry C 0.56 mm', 'Later sample D 0.78 mm', 'Manganese E 0.91 mm', 'Chromium plate G 0.27 mm'], made = LINES.map(l => `${l.split(' ')[0]} FOR the quick brown fox jumps over the lazy dog`);
for (const [i, t] of made.entries()) {
  await tap(90, 704 - i * 60); await p.keyboard.press('ControlOrMeta+A'); await p.keyboard.type(t); await p.waitForTimeout(250); await p.keyboard.press('Escape'); await p.waitForTimeout(350);
  await p.screenshot({ path: `${OUT}/step${i}.png` });
}
await tap(76, 344); await p.keyboard.press('ControlOrMeta+A'); await p.keyboard.type('> 0.02'); await p.waitForTimeout(250); await p.keyboard.press('Escape'); await p.waitForTimeout(350);
const all = await p.evaluate(async () => { const v = new URL(document.querySelector('script[type=module]').src).search, D = await import(new URL('js/docfonts.js' + v, document.baseURI).href), ST = await import(new URL('js/state.js' + v, document.baseURI).href), { S } = window.__pdfstudio; return S.pages[0].objs.filter(o => o.type === 'textedit').map(o => ({ t: o.text, doc: D.has(o.family), F: D.has(o.family) && [...'Fjxz'].some(c => D.covers(o.family, c)), same: D.has(o.family) && D.covers(o.family, o.orig), css: ST.FAMILIES[o.family].css, w: Math.round(o.rect[2] - o.rect[0]), h: Math.round(o.rect[3] - o.rect[1]) })); });
const fams = all.slice(0, 6), num = all[6]; ok(num?.t === '> 0.02' && !/Cousine|Inconsolata|Code/.test(num.css) && num.w < 47, `a font that has only digits here is not taken for a typewriter's (${JSON.stringify(num)})`);
for (const [i, n] of NAMES.entries()) ok(fams[i]?.t === made[i] && fams[i].doc && fams[i].same && !fams[i].F, `${n}: the page's own font for the letters it has, and it does not claim F, j, x or z (${JSON.stringify(fams[i])})`);
{ const [x0, y0] = await spot(40, 740), [x1, y1] = await spot(572, 370); await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#bannerDone').parentElement.style.setProperty('display', 'none', 'important'); }); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/screen.png`, clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } }); }
const ws = fams.map(f => f.w); ok(fams.every(f => f.h < 25) && Math.max(...ws) - Math.min(...ws) < 70, `no line has its letters set apart: each stays one line, about as wide as the others (${ws.join(', ')} pt)`);
// the F on screen and in the file: next to the F of the face itself, by the pixels
await p.click('#btnSave'); await p.waitForFunction(() => document.querySelector('[data-act="save-download"]') && !document.querySelector('[data-act="save-download"]').disabled, null, { timeout: 30000 }); { const [q] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="save-download"]')]); await q.saveAs(`${OUT}/s.pdf`); }
const back = execFileSync('pdftotext', ['-layout', `${OUT}/s.pdf`, '-']).toString().split('\n').map(s => s.trim().replace(/ +/g, ' ')).filter(Boolean); ok(made.every(t => back.includes(t)), `saved: every line is found and copied as typed (${back.join(' | ')})`);
const ink = JSON.parse(execFileSync('python3', ['-c', `import sys,json,subprocess,re,numpy as np
from PIL import Image
subprocess.run(['pdftoppm','-r','288','-png','-singlefile',sys.argv[1]+'/s.pdf',sys.argv[1]+'/s'],check=True);I=np.asarray(Image.open(sys.argv[1]+'/s.png').convert('L')).astype(int)
o=[]
import pikepdf
x=subprocess.run(['pdftotext','-bbox',sys.argv[1]+'/s.pdf','-'],capture_output=True,text=True).stdout
for m in re.finditer(r'xMin="([\\d.]+)" yMin="([\\d.]+)" xMax="([\\d.]+)" yMax="([\\d.]+)">FOR<',x):
    a,t,b,d=[float(v)*4 for v in m.groups()]; w=(b-a); r=I[int(t):int(d),int(a):int(a+w*0.285)]<128; c=np.flatnonzero(r.any(0)); y=np.flatnonzero(r.any(1)); 
    if not len(c): o.append(None); continue
    r=r[y[0]:y[-1]+1,c[0]:c[-1]+1]; h,w=r.shape; o.append([round(float(r[:,:max(2,w//8)].mean()),2),round(float(r[int(h*.8):,w//2:].mean()),2),round(h/4,1)])
print(json.dumps(o))`, OUT]).toString());
ok(ink.length === 6 && ink.every(v => v && v[0] > 0.9 && v[1] < 0.1 && v[2] > 8.5 && v[2] < 11.5), `saved: each is drawn as an F – a stem at the left, nothing at the lower right, as tall as a capital (${JSON.stringify(ink)})`);
const read = (f) => execFileSync('tesseract', [f, '-', '--psm', '6', '--dpi', '288'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString(), want = 'FOR the quick brown fox jumps over the lazy dog', t1 = read(`${OUT}/s.png`); ok(t1.split(want).length === 7, `saved: every line can be read (${t1.split('\n').filter(Boolean).join(' | ')})`);
const t2 = read(`${OUT}/screen.png`); ok(t2.split(want).length === 7, `on screen: every line can be read (${t2.split('\n').filter(l => /FOR|quick|lazy/.test(l)).join(' | ')})`);
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\nnofont: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
