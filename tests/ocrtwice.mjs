// Reading a scan twice at once: Edit text reads the page by itself, and a tap on "Read the text on this page" while it does
// must neither start a second reading nor leave one waiting for ever (the reader was switched off under it).
import fs from 'fs'; import { execFileSync } from 'child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/', OUT = fs.mkdtempSync('/tmp/ocr2-');
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont
import glob
f = ImageFont.truetype((glob.glob('/usr/share/fonts/**/LiberationSans-Regular.ttf', recursive=True) + glob.glob('/usr/share/fonts/**/DejaVuSans.ttf', recursive=True))[0], 40)
ims = []
for n in (1, 2, 3):
    im = Image.new('RGB', (1240, 1754), (236, 236, 232)); d = ImageDraw.Draw(im)
    for i in range(16): d.text((110, 140 + i * 90), f'Page {n} line {i + 1} thread gauge checked and passed today', font=f, fill=(40, 40, 40))
    ims.append(im)
ims[0].save('${OUT}/one.pdf', resolution=150); ims[0].save('${OUT}/three.pdf', resolution=150, save_all=True, append_images=ims[1:])`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
if (!process.env.ONLY) for (const phone of [false, true]) for (const [file, n] of [['one.pdf', 1], ['three.pdf', 3]]) for (const wait of [0, 900, 2200]) {
  const tag = `[${phone ? 'phone' : 'desktop'}, ${n} page${n > 1 ? 's' : ''}, tap ${wait} ms into the reading]`;
  const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' }), p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/${file}`); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n && document.querySelector('#busy').hidden, n); await p.waitForTimeout(400);
  await p.evaluate(() => { window.__pdfstudio.setTab('edit', true); window.__pdfstudio.setTool('edittext'); });
  await p.waitForFunction(() => /Reading the text on/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 }); await p.waitForTimeout(wait);
  const tapped = await p.evaluate(() => { const b = document.querySelector('[data-act="edit-scan-ocr"]'); b?.click(); return !!b; }); // (gone already: the page has been read)
  const t0 = Date.now(), end = tapped ? await p.waitForSelector('#sheet .ocr-result', { timeout: 60000 }).then(() => true, () => false) : true;
  const txt = tapped && end ? await p.textContent('#sheet .ocr-result') : '';
  ok(end && (!tapped || /Read 1 page: \d\d+ words found/.test(txt)), `${tag} the panel finishes ${tapped ? `in ${((Date.now() - t0) / 1000).toFixed(1)} s: “${txt.trim()}”` : '(nothing to tap: read already)'}`);
  const all = await p.waitForFunction(() => window.__pdfstudio.S.pages.every(e => e.ocr?.words?.length > 60), null, { timeout: 60000 }).then(() => true, () => false);
  ok(all, `${tag} …and every page is read (${await p.evaluate(() => window.__pdfstudio.S.pages.map(e => e.ocr?.words?.length ?? '–').join(', '))} words)`);
  // the reader still works afterwards: another scan is read by itself
  await p.evaluate(() => document.querySelector('#sheetClose').click()); await p.evaluate(() => { window.__pdfstudio.S.dirty = false; window.__pdfstudio.Panels.action('close'); }); await p.waitForFunction(() => !window.__pdfstudio.S.pages.length, null, { timeout: 9000 }).catch(() => { });
  await p.setInputFiles('#fileOpen', `${OUT}/one.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1 && document.querySelector('#busy').hidden); await p.evaluate(() => { window.__pdfstudio.setTab('edit', true); window.__pdfstudio.setTool('edittext'); });
  ok(await p.waitForFunction(() => window.__pdfstudio.S.pages[0]?.ocr?.words?.length > 60, null, { timeout: 45000 }).then(() => true, () => false), `${tag} …and the next scan is read by itself too`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`); await c.close(); if (bad && process.env.QUICK) break;
}
// the two readings overlapped at many moments, on a photo-like page (it is read in several passes: that is where one was cut off)
{
  execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import glob, random
random.seed(4)
f = ImageFont.truetype((glob.glob('/usr/share/fonts/**/LiberationSans-Regular.ttf', recursive=True) + glob.glob('/usr/share/fonts/**/DejaVuSans.ttf', recursive=True))[0], 34)
im = Image.new('RGB', (1240, 900), (232, 232, 228)); d = ImageDraw.Draw(im)
for i in range(6): d.text((90, 80 + i * 84), f'Line {i + 1} thread plug gauge M12 showed slight wear on the end', font=f, fill=(63, 63, 63))
d.rectangle([90, 640, 700, 740], fill=(70, 40, 120)); d.text((110, 668), 'Passed inspection 4471', font=f, fill=(255, 255, 255)); d.text((900, 780), '12.5', font=f, fill=(90, 90, 90))
px = im.load()
for _ in range(60000):
    x, y = random.randrange(1240), random.randrange(900); k = random.randrange(-22, 22); px[x, y] = tuple(max(0, min(255, v + k)) for v in px[x, y])
im.filter(ImageFilter.GaussianBlur(0.6)).save('${OUT}/photo.pdf', resolution=150)`]);
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/photo.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(400);
  const N = +process.env.N || 24, r = await p.evaluate(async (N) => {
    const m = window.__pdfstudio, O = m.Ocr, e = m.S.pages[0], z = (t) => new Promise(r => setTimeout(r, t)), out = { panel: [], auto: [], words: new Set() };
    for (let i = 0; i < N; i++) {
      e.ocr = null; e.ocrTried = false; let done = false; O.autoRead(() => true, () => { }).then(() => { done = true; }); const d = i * 3000 / N; await z(d); O.openOcr({ pages: [e], auto: true });
      const t = performance.now(); while (!document.querySelector('#sheet .ocr-result') && performance.now() - t < 25000) await z(30);
      const a = document.querySelector('#sheet .ocr-result'); if (!a) out.panel.push(Math.round(d) + ' ms: ' + document.querySelector('#sheetBody').innerText.slice(0, 30)); else out.words.add(e.ocr?.n);
      const t2 = performance.now(); while (!done && performance.now() - t2 < 15000) await z(30); if (!done) out.auto.push(Math.round(d)); document.querySelector('#sheetClose').click(); await z(80); if (out.panel.length + out.auto.length > 2) break;
    }
    // closed in the middle, then read again at once
    e.ocr = null; O.openOcr({ pages: [e], auto: true }); await z(700); document.querySelector('#sheetClose').click(); await z(50); O.openOcr({ pages: [e], auto: true }); const t = performance.now(); while (!document.querySelector('#sheet .ocr-result') && performance.now() - t < 25000) await z(30);
    out.again = document.querySelector('#sheet .ocr-result')?.textContent || ''; out.words = [...out.words]; return out;
  }, N);
  ok(!r.panel.length, `the panel never gets stuck when both readings overlap (${N} moments)${r.panel.length ? ' – stuck at ' + r.panel.join('; ') : ''}`);
  ok(!r.auto.length, `…nor does Edit's own reading${r.auto.length ? ' – stuck at ' + r.auto.join(', ') : ''}`);
  ok(r.words.length === 1 && r.words[0] > 40, `…and the same words are found every time (${r.words.join(', ')})`);
  ok(/Read 1 page: \d\d+ words/.test(r.again), `closed in the middle and started again at once: “${r.again.trim()}”`);
}
await b.close(); console.log(`\nocrtwice: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
