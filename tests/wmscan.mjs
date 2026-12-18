// A watermark on scanned pages, photo pages and opened scans (pictures that fill the page): shown on screen and in the saved file, behind
// the text (the writing stays dark) and on top; also on text pages, in Hindi, with a footer, through Batch's builder and as PDF/A.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/', OUT = fs.mkdtempSync('/tmp/wmscan-'), SAMPLE = new URL('../samples/sample-text.pdf', import.meta.url).pathname;
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
execFileSync('python3', ['-c', `
from PIL import Image,ImageDraw
im=Image.new('RGB',(1275,1650),(236,233,226)); d=ImageDraw.Draw(im)
for i in range(40): d.rectangle([100,60+i*40,1175,72+i*40],fill=(25,25,30))
im.save('${OUT}/page.png'); im.save('${OUT}/scan.pdf',resolution=150)`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
// red: share of paper tinted red; ink: the darkest writing under the watermark (its red value)
const measure = (png) => JSON.parse(execFileSync('python3', ['-c', `
import sys,json; from PIL import Image; import numpy as np
a=np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(int); r,g,b=a[...,0],a[...,1],a[...,2]; t=(r-g>22)&(r-b>14)
print(json.dumps({'red':round(float(t.mean())*100,2),'darkInk':int(((r<75)&(g<75)).sum()),'redInk':int(((g<60)&(b<70)&(r-g>25)).sum())}))`, png]).toString());
for (const mobile of [false, true]) for (const kind of ['scan', 'photo', 'opened scan', 'text page']) {
  const c = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' }), p = await c.newPage(), tag = `[${mobile ? 'phone' : 'desktop'} ${kind}]`; p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile');
  if (kind === 'scan') await p.evaluate(async (d) => { const S = window.__pdfstudio.Scan, i = new Image(); i.src = d; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); await S.pushScanPage(g.getImageData(0, 0, c.width, c.height), 'original', .5, .5); }, 'data:image/png;base64,' + fs.readFileSync(`${OUT}/page.png`).toString('base64'));
  else await p.setInputFiles('#fileOpen', kind === 'photo' ? `${OUT}/page.png` : kind === 'text page' ? SAMPLE : `${OUT}/scan.pdf`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length && document.querySelector('#busy').hidden, null, { timeout: 30000 }); await p.waitForTimeout(700);
  const shot = async (n) => { await p.evaluate(() => { document.querySelector('#toast').classList.remove('on'); }); await p.waitForTimeout(500); const bx = await p.locator('.page').first().boundingBox(), y0 = Math.max(bx.y, mobile ? 120 : 170), h = Math.min(bx.y + bx.height, mobile ? 700 : 840) - y0; await p.screenshot({ path: `${OUT}/${n}.png`, clip: { x: Math.max(0, bx.x), y: y0, width: Math.min(bx.width, mobile ? 390 : 1280), height: h } }); return measure(`${OUT}/${n}.png`); };
  const save = async (n) => { const r = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (const c of o.bytes) t += String.fromCharCode(c); return btoa(t); }); fs.writeFileSync(`${OUT}/${n}.pdf`, Buffer.from(r, 'base64')); execFileSync('pdftoppm', ['-r', '72', '-l', '1', '-singlefile', '-png', `${OUT}/${n}.pdf`, `${OUT}/${n}`]); return measure(`${OUT}/${n}.png`); };
  const plain = await save('plain');
  for (const layer of ['behind', 'on top']) {
    await p.evaluate(() => window.__pdfstudio.Panels.action('watermark')); await p.waitForSelector('#sheet[data-kind="marks-wm"]'); if (layer === 'on top') await p.click('#sheet button:has-text("On top")'); await p.click('#sheet [data-act="pm-apply-wm"]'); await p.waitForTimeout(400); if (await p.isVisible('#sheet')) await p.click('#sheetClose');
    const s = await shot('screen'), f = await save('file'); ok(s.red > 0.8 && f.red > 2, `${tag} ${layer}: the watermark is there on screen (${s.red} %) and in the saved file (${f.red} %)`);
    if (layer === 'behind') ok(f.redInk <= plain.redInk + 20 && f.darkInk > plain.darkInk * 0.85, `${tag} … the writing stays dark through it (${f.darkInk} of ${plain.darkInk} dark spots)`); else ok(f.redInk > 300 || kind === 'text page', `${tag} … over the writing too (${f.redInk})`);
    ok(/No syntax or stream encoding errors/.test(execFileSync('bash', ['-c', `qpdf --check ${OUT}/file.pdf 2>&1 || true`]).toString()), `${tag} … a clean file`);
  }
  if (!mobile && kind === 'scan') {
    await p.evaluate(() => { const S = window.__pdfstudio.S; S.marks.wm = { ...S.marks.wm, text: 'गोपनीय', behind: true }; }); const h = await save('hindi'); ok(h.red > 1.5 && h.redInk <= plain.redInk + 20, `${tag} a Hindi watermark, behind: in the file (${h.red} %), writing dark`);
    const a = await p.evaluate(async () => { const A = window.__pdfstudio, o = await A.save.buildPdf(), P = await import('./js/pdfa.js?v=' + A.version); try { const r = await P.toPdfA(o.bytes, { fontBytes: async (f) => new Uint8Array(await (await fetch('fonts/' + f + (/\./.test(f) ? '' : '.ttf'))).arrayBuffer()) }); return r.bytes.length; } catch (e) { return e.reasons?.join(' ') || e.message; } }); ok(a > 1000, `${tag} and as PDF/A (${a})`);
  }
  await c.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\nwmscan: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
