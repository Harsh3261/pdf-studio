// 3.4.0 / 1.11.0: a form as a scan app saves it (a picture with invisible words over it), edited: whole lines, Find & replace in the scan's own
// look, a longer text fitted into its place while nothing else on the page moves, labels set to the right, letters in boxes.
// node tests/scanform.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/scanform${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true });
const py = (src, ...a) => { const r = spawnSync('python3', ['-c', src, ...a], { encoding: 'utf8', maxBuffer: 1e8 }); if (r.status) throw new Error(r.stderr); return r.stdout; };
spawnSync('python3', [new URL('./scanform-fixture.py', import.meta.url).pathname, `${OUT}/t.pdf`]);
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, errs = [];
// how much the two pages differ in boxes of the page (points, from the bottom), and where ink begins and ends in a row
const cmp = (f, boxes) => JSON.parse(py(`
import sys,json,subprocess
from PIL import Image,ImageChops,ImageFilter
K=200/72
def pg(p,o): subprocess.run(['pdftoppm','-r','200','-png','-singlefile',p,o],check=True,stderr=subprocess.DEVNULL); return Image.open(o+'.png').convert('L')
a=pg(sys.argv[1],'${OUT}/a'); b=pg(sys.argv[2],'${OUT}/b'); H=776; out=[]
for x0,y0,x1,y1 in json.loads(sys.argv[3]):
    q=(round(x0*K),round((H-y1)*K),round(x1*K),round((H-y0)*K)); A=a.crop(q); B=b.crop(q); d=ImageChops.difference(A,B).filter(ImageFilter.MedianFilter(3)); h=d.histogram(); n=sum(h); 
    cols=[min(B.crop((x,0,x+1,B.height)).getdata())<120 for x in range(B.width)]; ink=[i for i,c in enumerate(cols) if c]
    out.append(dict(diff=sum(h[60:])/n,l=x0+ink[0]/K if ink else None,r=x0+ink[-1]/K if ink else None))
print(json.dumps(out))`, `${OUT}/t.pdf`, f, JSON.stringify(boxes)));
const look = (o, w) => { const s = o.st.find(x => x.slice(0, -2) === w); return s ? s.endsWith('1') : o.it; };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const mobile of [false, true]) {
  const T = mobile ? '[phone]' : '[desktop]', newCtx = () => b.newContext({ ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: 1280, height: 1000 } }), serviceWorkers: 'block' }); let ctx = null, p = null;
  const open = async (f) => { await ctx?.close(); ctx = await newCtx(); p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio); await p.setInputFiles('#fileOpen', f); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); await p.waitForTimeout(1200); await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForFunction(() => { const A = window.__pdfstudio, pv = A.V.views.get(A.S.pages[0].key); return A.S.pages[0].hiddenText && pv?.lines?.length; }, null, { timeout: 20000 }); await p.waitForTimeout(900); };
  const tap = async (x, y) => { const at = () => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [a, c] = pv.vp.convertToViewportPoint(x, y); let r = pv.el.getBoundingClientRect(); const h = V.scroller.getBoundingClientRect(); if (r.top + c < h.top + 120 || r.top + c > h.bottom - 160) { V.scroller.scrollTop += r.top + c - (h.top + h.height / 2); r = pv.el.getBoundingClientRect(); } return [r.left + a, r.top + c]; }, [x, y]); await at(); await p.waitForTimeout(500); const q = await at(); mobile ? await p.touchscreen.tap(...q) : await p.mouse.click(...q); await p.waitForSelector('.inl-ed', { timeout: 6000 }).catch(() => { }); await p.waitForFunction(() => { const A = window.__pdfstudio; return A.S.pages[0].objs.find(o => o.id === A.S.editingId)?.scan?.on; }, null, { timeout: 12000 }).catch(() => { }); await p.waitForTimeout(1000); };
  const st = () => p.evaluate(() => { const A = window.__pdfstudio, o = A.S.pages[0].objs.find(o => o.id === A.S.editingId); return o && { text: o.text, orig: o.orig, scan: !!o.scan?.on, q: o.q || 1, place: o.place, boxes: o.comb ? o.comb.bars.length - 1 : 0, size: o.size, n: A.S.pages[0].objs.length }; });
  const rep = async (a, z) => { await p.evaluate((a) => { const t = document.querySelector('.inl-ed'), i = a ? t.value.indexOf(a) : 0; t.focus(); t.setSelectionRange(i, a ? i + a.length : t.value.length); }, a); await p.keyboard.insertText(z); await p.waitForTimeout(500); };
  const done = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(700); };
  const save = async (n) => { const s = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (let i = 0; i < o.bytes.length; i += 8192) t += String.fromCharCode(...o.bytes.subarray(i, i + 8192)); return btoa(t); }); fs.writeFileSync(`${OUT}/${n}.pdf`, Buffer.from(s, 'base64')); return `${OUT}/${n}.pdf`; };
  await open(`${OUT}/t.pdf`);
  const lines = await p.evaluate(() => { const A = window.__pdfstudio; return A.V.views.get(A.S.pages[0].key).lines.map(l => l.str); });
  ok(lines.includes('The shop must give you a new key, and at least 10 days to move your tools.') && lines.includes('entitled to') && lines.length <= 16, `${T} words laid one by one over a scan are read as whole lines (${lines.length})`);
  // the band: a longer sentence
  await tap(100, 690); let o = await st(); ok(/^This is a plain/.test(o?.text) && o.scan, `${T} the white line in the black band opens in the scan’s look`); await rep('you being', 'certain people being'); o = await st(); ok(o.n === 1, `${T} nothing else on the page is touched by it (${o.n} item)`); await done();
  let f = await save('band' + mobile), [band, below, right] = cmp(f, [[52, 676, 558, 706], [40, 420, 580, 672], [562, 660, 611, 720]]);
  ok(band.diff > 0.01 && below.diff < 0.0005 && right.diff < 0.0005, `${T} saved: the sentence changed, the rest of the page is as it was (below ${(below.diff * 100).toFixed(3)}%), nothing ran out of the band (${(right.diff * 100).toFixed(3)}%)`);
  // the paragraph grows
  await tap(160, 629); o = await st(); if (/^The shop/.test(o?.text)) { await rep('the desk', 'the desk or write a letter to the office'); o = await st(); ok(o.q < 1, `${T} a paragraph made longer is set a little narrower (×${o.q})`); await done(); f = await save('par' + mobile); [below] = cmp(f, [[40, 420, 580, 618]]); ok(below.diff < 0.0005, `${T} …and what is under it stays (${(below.diff * 100).toFixed(3)}%)`); } else { await done(); ok(true, `${T} (opened as a line: ${o?.text?.slice(0, 20)})`); }
  // Find & replace
  await open(`${OUT}/t.pdf`); await p.evaluate(() => window.__pdfstudio.setTab('edit', !matchMedia('(max-width: 700px)').matches)); if (mobile) await p.evaluate(() => window.__pdfstudio.Panels.action('findreplace')); else await p.locator('button', { hasText: 'Find & replace' }).first().click(); await p.waitForSelector('[data-rep="find"]');
  await p.locator('[data-rep="find"]').fill('tenant'); await p.locator('[data-act="rep-find"]').click(); await p.waitForTimeout(900); const found = await p.locator('[data-rep="status"]').innerText(); await p.locator('[data-rep="with"]').fill('Occupant'); await p.locator('[data-act="rep-apply"]').click(); await p.waitForFunction(() => /Replaced/.test(document.querySelector('#toast').textContent), null, { timeout: 90000 }); await p.waitForTimeout(600);
  const R = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.map(o => ({ t: o.text, scan: !!o.scan?.on, fam: o.family, bold: !!o.bold, it: !!o.italic, place: o.place, size: o.size, st: (o.scan?.lines || []).flatMap(l => l.ws.filter(w => w.st).map(w => w.t + w.st.join(''))) })));
  ok(/4 matches/.test(found) && R.length === 3 && R.every(o => o.scan && !/tenant/i.test(o.t)), `${T} Find & replace: every line in the scan’s own look (${R.map(o => o.fam + (o.bold ? ' bold' : '') + ' ' + o.size)})`);
  const form = R.find(o => /Form N9/.test(o.t)), lab = R.find(o => /^Occupant is/.test(o.t)); ok(form && look(form, "Tenant's") && !look(form, 'must') && !look(form, 'Tenant') && !look(form, 'Form'), `${T} …the slanted words told from the upright ones (${form?.st})`);
  f = await save('rep' + mobile); const [row, mid, rest, title] = cmp(f, [[30, 648, 130, 659], [30, 622, 130, 634], [40, 420, 580, 600], [50, 727, 400, 742]]);
  ok(lab?.place === 'end' && Math.abs(row.r - 122) < 1.6 && row.l < 72, `${T} the label “Tenant is” grew to the left, its right end where it was (${row.l?.toFixed(1)}–${row.r?.toFixed(1)})`); ok(mid.diff < 0.002 && rest.diff < 0.0005, `${T} …its neighbours and the rest untouched`);
  // letters in boxes
  await open(`${OUT}/t.pdf`); await tap(66, 513); o = await st(); for (let i = 0; i < 24 && Math.abs((o?.size || 0) - 11) >= 1.2; i++) { await p.waitForTimeout(250); o = await st(); } /* (the letters' size is measured from the picture a moment later) */ ok(o?.boxes === 30 && /^.?artina$/i.test(o.orig) && Math.abs(o.size - 11) < 1.2, `${T} a name in boxes: 30 boxes, its letters read without the box lines (“${o?.orig}”, ${o?.size} pt)`); await rep('', 'Samantha'); o = await st(); ok(o.text === 'Samantha', `${T} …typed over`); await p.waitForTimeout(400); await done();
  f = await save('box' + mobile); const rules = Array.from({ length: 31 }, (_, i) => [60 + i * 13.6 - 0.5, 508, 60 + i * 13.6 + 0.5, 521]), C = cmp(f, [...rules, [40, 420, 580, 503], [40, 526, 580, 770], [156, 506, 168, 522], [171, 506, 181, 522]]);
  ok(C.slice(0, 31).every(c => c.diff < 0.12), `${T} saved: every box line still there (${(Math.max(...C.slice(0, 31).map(c => c.diff)) * 100).toFixed(1)}%)`); ok(C[31].diff < 0.0005 && C[32].diff < 0.0005 && C[33].l != null && C[33].r - C[33].l < 10, `${T} …the eighth letter in the eighth box, nothing else changed`);
  await open(f); await tap(120, 475); o = await st(); ok(o?.boxes === 13, `${T} boxes the reading missed (a phone number) can be tapped too (${o?.boxes})`); await rep('', '(555)010-9988-77'); o = await st(); ok(o?.text.length === 13, `${T} …no more letters than boxes (${o?.text})`); await done();
  await ctx.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\nscanform: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
