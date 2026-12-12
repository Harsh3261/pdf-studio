// 2.46.8: Batch offers the same choices as the tools for one document. node tests/fixes2469.mjs [base]
// Watermark (size, angle, colour, position, pages), header & footer (own text in any slot), document control,
// password restrictions, page size, rotate, fit for email, searchable text and PDF/A — each checked in the files that
// come back. The watermark / header & footer controls are the very same ones as the single-document sheets.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2469'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', maxBuffer: 1 << 28, ...o });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter, landscape
from PIL import Image, ImageDraw, ImageFont
import random
random.seed(5)
im = Image.new('RGB', (2400, 1800)); px = im.load()
for y in range(0, 1800, 2):
    for x in range(0, 2400, 2): px[x, y] = (random.randint(0, 255), (x * 7) % 256, (y * 5) % 256)
im.save('${OUT}/photo.jpg', quality=97)
def doc(name, pages, photo=False, land=()):
    c = canvas.Canvas('${OUT}/' + name, pagesize=letter)
    for i in range(pages):
        if i in land: c.setPageSize(landscape(letter))
        else: c.setPageSize(letter)
        c.setFont('Helvetica', 14); c.drawString(72, 500, f'{name} page {i+1}')
        if photo: c.drawImage('${OUT}/photo.jpg', 40, 40, 530, 400)
        c.showPage()
    c.save()
doc('one.pdf', 3, land=(1,)); doc('two.pdf', 1)
doc('big.pdf', 4, True)
# a scanned page: a picture of text, no text layer
s = Image.new('L', (1700, 2200), 255); d = ImageDraw.Draw(s)
f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 64)
d.text((150, 300), 'Batch reading check', font=f, fill=0); d.text((150, 420), 'Hydraulic cylinder report', font=f, fill=0)
s.save('${OUT}/scan.png')
c = canvas.Canvas('${OUT}/scan.pdf', pagesize=letter); c.drawImage('${OUT}/scan.png', 0, 0, 612, 792); c.showPage(); c.save()
`]);
const unzip = (z, dir) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir); sh('unzip', ['-o', '-q', z, '-d', dir]); return fs.readdirSync(dir).sort(); };
const txt = (f, a = []) => sh('pdftotext', [...a, f, '-']).stdout;
const py = (code) => sh('python3', ['-c', code]).stdout.trim();

const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
async function session(mobile) {
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="batch"]');
  return { p, errs, ctx };
}
const { p, errs } = await session(false);
const click = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 15000 }); await e.scrollIntoViewIfNeeded(); await e.click(); await p.waitForTimeout(80); };
const setRange = (label, v) => p.evaluate(([l, v]) => { const r = document.querySelector(`#sheet input[type=range][aria-label="${l}"]`); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); }, [label, v]);
const segPick = (lbl, text) => p.evaluate(([lbl, text]) => {
  const head = [...document.querySelectorAll('#sheet .batch-opts .lbl')].find(x => x.textContent === lbl);
  let n = head.nextElementSibling; while (n && !n.matches('.seg')) n = n.nextElementSibling;
  [...n.querySelectorAll('button')].find(x => x.textContent === text).click();
}, [lbl, text]);
const job = async (jobId, names, setup, expectToast) => {
  await click('.tile[data-tile="batch"]'); await p.waitForSelector('#sheet[data-kind="batch"]');
  await p.setInputFiles('#sheet [data-batch="input"]', names.map(n => `${OUT}/${n}`));
  await click(`#sheet [data-job="${jobId}"]`); await p.waitForTimeout(150);
  if (setup) await setup();
  if (expectToast) {
    await click('#sheet [data-act="batch-run"]');
    const t = await p.waitForFunction(() => document.querySelector('#toast, .toast')?.textContent || '', null, { timeout: 5000 }).then(h => h.jsonValue()).catch(() => '');
    await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200);
    return { toast: t };
  }
  const dlP = p.waitForEvent('download', { timeout: 240000 });
  await click('#sheet [data-act="batch-run"]');
  const d = await dlP; const f = `${OUT}/r-${jobId}-${d.suggestedFilename()}`; await d.saveAs(f);
  const lines = await p.$$eval('#sheet [data-batch="progress"] li', ls => ls.map(l => l.textContent));
  await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200);
  return { f, name: d.suggestedFilename(), lines };
};

// 1. the watermark choices are all there, and they reach every file
await click('.tile[data-tile="batch"]'); await click('#sheet [data-job="watermark"]');
await p.waitForSelector('#sheet .batch-opts [aria-label="Watermark text"]');
const has = await p.evaluate(() => { const o = document.querySelector('#sheet .batch-opts'); const lbls = [...o.querySelectorAll('.lbl')].map(x => x.textContent); return { lbls, size: !!o.querySelector('input[type=range][aria-label="Size"]'), op: !!o.querySelector('input[type=range][aria-label="Opacity"]'), font: !!o.querySelector('select[aria-label="Font"]'), sw: o.querySelectorAll('.sw').length, from: !!o.querySelector('[aria-label="From page"]') }; });
ok(['Text', 'Angle', 'Position', 'Layer', 'Pages'].every(l => has.lbls.includes(l)) && has.size && has.op && has.font && has.sw >= 5 && has.from, `watermark offers text, font, size, colour, opacity, angle, position, layer and pages (${has.lbls.join(', ')})`);
await p.click('#sheetClose'); await p.waitForTimeout(200);
let r = await job('watermark', ['one.pdf', 'two.pdf'], async () => {
  await p.fill('#sheet [aria-label="Watermark text"]', 'BATCH MARK');
  await setRange('Size', 40); await p.waitForTimeout(100);
  await segPick('Angle', 'Level'); await segPick('Position', 'Top'); await segPick('Layer', 'On top');
  await p.click('#sheet .batch-opts .sw[data-c="#1f5fd6"]');
  await p.fill('#sheet [aria-label="From page"]', '2'); await p.dispatchEvent('#sheet [aria-label="From page"]', 'input');
});
let files = unzip(r.f, `${OUT}/wm`);
const bb = txt(`${OUT}/wm/one.pdf`, ['-bbox']);
const words = [...bb.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)].map(m => ({ h: +m[2], ws: [...m[3].matchAll(/yMin="([\d.]+)" xMax="[\d.]+" yMax="([\d.]+)">(BATCH|MARK)</g)].map(w => ({ y0: +w[1], y1: +w[2] })) }));
ok(words[0].ws.length === 0 && words[1].ws.length === 2 && words[2].ws.length === 2, `watermark only from page 2 (${words.map(w => w.ws.length).join('/')})`);
const w2 = words[2].ws[0];
ok(w2 && Math.abs((w2.y1 - w2.y0) - 40) < 14 && w2.y0 < words[2].h * 0.3 && Math.abs(words[2].ws[0].y0 - words[2].ws[1].y0) < 2, `watermark level (both words on one line), near the top, about 40 pt (height ${(w2.y1 - w2.y0).toFixed(1)} pt, top at ${w2.y0.toFixed(0)} pt)`);
const blue = py(`import pypdf,re
r=pypdf.PdfReader('${OUT}/wm/one.pdf');c=r.pages[2].get_contents().get_data().decode('latin1')
print(bool(re.search(r'0\\.12\\d* 0\\.37\\d* 0\\.83\\d* (rg|sc)',c)))`);
ok(blue === 'True', `watermark in the blue that was picked`);
ok(r.lines.some(l => /two\.pdf.*✓.*only 1 page.*left as it was/.test(l)), `a file shorter than the range is left as it was, with the reason (${r.lines.find(l => /two/.test(l))})`);

// 2. header & footer: own text in a slot, a token, the font size
r = await job('pagenum', ['one.pdf', 'two.pdf'], async () => {
  await p.waitForSelector('#sheet [data-slot="hl"]');
  await p.fill('#sheet [data-slot="fc"]', ''); await p.fill('#sheet [data-slot="hl"]', 'QA copy {file}');
  await p.fill('#sheet [data-slot="fr"]', 'p{page}/{pages}');
});
files = unzip(r.f, `${OUT}/hf`);
const t1 = txt(`${OUT}/hf/one.pdf`), t2 = txt(`${OUT}/hf/two.pdf`);
ok(/QA copy one\b/.test(t1) && /p3\/3/.test(t1) && /QA copy two\b/.test(t2) && /p1\/1/.test(t2) && !/Page 1 of/.test(t1), `header & footer: own header with the file name and own page numbers on each file`);

// 3. document control
r = await job('control', ['two.pdf'], async () => {
  await p.waitForSelector('#sheet [data-ctrl="docNo"]');
  await p.click('#sheet [data-status="APPROVED"]').catch(() => { });
  await p.fill('#sheet [data-ctrl="docNo"]', 'QA-777'); await p.fill('#sheet [data-ctrl="rev"]', 'D');
});
const tc = txt(r.f);
ok(/QA-777/.test(tc) && /\bD\b/.test(tc), `document control: number and revision on the page (${tc.replace(/\s+/g, ' ').slice(0, 90)})`);

// 4. password: restrictions only (no open password) → opens freely but printing is blocked
r = await job('protect', ['two.pdf'], async () => { await p.check('#sheet [data-perm="noPrint"]'); await p.check('#sheet [data-perm="noCopy"]'); });
const enc = sh('qpdf', ['--show-encryption', r.f]).stdout;
ok(/print low resolution: not allowed|print high resolution: not allowed/.test(enc) && /extract for any purpose: not allowed/.test(enc) && /modify document assembly: allowed|modify other: allowed/.test(enc), `password: no printing, no copying – and it still opens without a password`);
let t = await job('protect', ['two.pdf'], async () => { await p.uncheck('#sheet [data-perm="noPrint"]'); await p.uncheck('#sheet [data-perm="noCopy"]'); }, true);
ok(/password or tick a restriction/.test(t.toast), `password with nothing set: says what to do (“${t.toast}”)`);

// 5. page size → A4
r = await job('pagesize', ['one.pdf', 'two.pdf'], async () => { await p.waitForSelector('#sheet [data-opt="size"][data-v="a4"]'); await p.click('#sheet [data-opt="size"][data-v="a4"]'); });
files = unzip(r.f, `${OUT}/ps`);
const sizes = py(`import pypdf
for n in ('one','two'):
  r=pypdf.PdfReader('${OUT}/ps/'+n+'.pdf'); print(' '.join(f"{round(float(p.mediabox.width))}x{round(float(p.mediabox.height))}" for p in r.pages))`);
ok(sizes === '595x842 842x595 595x842\n595x842', `page size: every page A4, the landscape one stays landscape (${sizes.replace('\n', ' | ')})`);

// 6. rotate the landscape pages only
r = await job('rotate', ['one.pdf', 'two.pdf'], async () => { await p.click('#sheet [data-opt="rotWhich"][data-v="land"]'); });
files = unzip(r.f, `${OUT}/rot`);
const rots = py(`import pypdf
print(' '.join(str(p.rotation) for p in pypdf.PdfReader('${OUT}/rot/one.pdf').pages))`);
ok(rots === '0 90 0' && r.lines.some(l => /two\.pdf.*no pages matched/.test(l)), `rotate: only the landscape page turned (${rots}); a file without one is left as it was`);

// 7. compress: fit under 1 MB isn't offered – 5 MB is the smallest; the photo file is made to fit
const bigSize = fs.statSync(`${OUT}/big.pdf`).size;
r = await job('compress', ['big.pdf'], async () => { await p.click('#sheet [data-opt="preset"][data-v="fit"]'); await p.waitForSelector('#sheet [data-opt="fitMb"][data-v="5"]'); await p.click('#sheet [data-opt="fitMb"][data-v="5"]'); });
const fitSize = fs.statSync(r.f).size;
ok(bigSize > 5 * 1048576 ? fitSize <= 5 * 1048576 : /already under/.test(r.lines.join()), `fit for email: ${(bigSize / 1048576).toFixed(1)} MB → ${(fitSize / 1048576).toFixed(1)} MB (${r.lines[0]})`);
// a file never comes back bigger: one already as small as it gets is kept as it was
fs.copyFileSync(r.f, `${OUT}/tight.pdf`);
r = await job('compress', ['tight.pdf'], async () => { await p.click('#sheet [data-opt="preset"][data-v="medium"]'); });
ok(fs.statSync(r.f).size <= fs.statSync(`${OUT}/tight.pdf`).size && (/no reduction – kept as it was/.test(r.lines.join()) || /→/.test(r.lines.join())), `compress: never bigger than the file it started from (${r.lines[0]})`);

// 8. searchable text: the scan gets words, the text file is left alone
r = await job('ocr', ['scan.pdf', 'two.pdf']);
files = unzip(r.f, `${OUT}/ocr`);
const ts = txt(`${OUT}/ocr/scan.pdf`);
ok(/Batch/i.test(ts) && /cylinder/i.test(ts) && r.lines.some(l => /two\.pdf.*already has text/.test(l)), `searchable text: the scan can be searched (“${ts.replace(/\s+/g, ' ').trim().slice(0, 50)}”); a text PDF is left as it was`);

// 9. PDF/A
r = await job('pdfa', ['two.pdf']);
const meta = py(`import pypdf
r=pypdf.PdfReader('${r.f}'); x=r.trailer['/Root'].get('/Metadata'); print('pdfaid:part' in (x.get_object().get_data().decode('utf8','ignore') if x else '') or 'pdfaid' in str(x and x.get_object().get_data()))`);
ok(/PDFA\.pdf$/.test(r.name) && meta === 'True', `PDF/A: ${r.name} carries the PDF/A identification`);

// 10. on a phone the same controls show
const ph = await session(true);
await ph.p.tap('.tile[data-tile="batch"]'); await ph.p.waitForSelector('#sheet[data-kind="batch"]');
await ph.p.tap('#sheet [data-job="watermark"]'); await ph.p.waitForSelector('#sheet .batch-opts [aria-label="Watermark text"]');
const fits = await ph.p.evaluate(() => { const o = document.querySelector('#sheet .batch-opts'); return o.scrollWidth <= o.clientWidth + 1 && !!o.querySelector('input[type=range][aria-label="Size"]'); });
ok(fits, `[phone] the watermark controls show in Batch and fit the width`);
ok(!errs.length && !ph.errs.length, `no page errors ${[...errs, ...ph.errs].join(' | ')}`);
await b.close();
fs.rmSync(OUT, { recursive: true, force: true });
const fl = results.filter(x => !x).length; console.log(`\nfixes2469: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
