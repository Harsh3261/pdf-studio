// 2.45.1: long files on a phone. (1) A 120-page PDF scrolled fast end to end: the pages drawn at once stay within an
// iPhone's canvas memory (pages finished drawing after they were scrolled away were kept for good, and piled up past
// it); every page still draws. (2) Photos to PDF with 12 phone photos: the cards show small copies (the photos shown
// whole kept hundreds of megapixels decoded). node tests/fixes2451.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2451'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from PIL import Image, ImageDraw
import numpy as np
c = canvas.Canvas('${OUT}/long.pdf', pagesize=letter)
for p in range(120):
    c.setFont('Helvetica-Bold', 16); c.drawString(72, 740, 'Page %d' % (p + 1)); c.setFont('Helvetica', 10)
    for i in range(40): c.drawString(72, 712 - i * 14, 'Line %d: bore 25.000 mm, rod 18.000 mm, stroke 300 mm, 3000 psi' % (i + 1))
    c.showPage()
c.save()
rng = np.random.default_rng(2)
for k in range(12):
    im = Image.new('RGB', (3024, 4032), (190, 185, 175)); d = ImageDraw.Draw(im)
    for i in range(40): d.rectangle((200, 200 + i * 90, 2400, 240 + i * 90), fill=(30, 30, 35))
    im.save('${OUT}/ph%02d.jpg' % k, quality=85)
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const drawn = () => p.evaluate(() => { let c = 0, i = 0; for (const x of document.querySelectorAll('canvas')) c += x.width * x.height; for (const x of document.querySelectorAll('img')) if (x.naturalWidth) i += x.naturalWidth * x.naturalHeight; return { canvas: c / 1e6, img: i / 1e6 }; });
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/long.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 120, null, { timeout: 60000 });
const H = await p.evaluate(() => document.querySelector('#scroller').scrollHeight); let peak = 0;
for (let y = 0; y < H; y += 700) { await p.evaluate((y) => document.querySelector('#scroller').scrollTop = y, y); await p.waitForTimeout(40); if ((y / 700) % 10 === 0) peak = Math.max(peak, (await drawn()).canvas); }
await p.waitForTimeout(1500); peak = Math.max(peak, (await drawn()).canvas);
ok(peak < 60, `120 pages scrolled fast on a phone: at most ${peak.toFixed(0)} megapixels drawn at once (an iPhone stops near 96)`);
const last = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return !!V.views.get(S.pages.at(-1).key)?.canvas?.width; });
ok(last, 'the last page is drawn');
await p.evaluate(() => document.querySelector('#scroller').scrollTop = document.querySelector('#scroller').scrollHeight / 2); await p.waitForTimeout(1500);
const mid = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const vis = [...V.views.values()].filter(v => v.visible); return { vis: vis.length, drawn: vis.filter(v => v.canvas?.width).length }; });
ok(mid.vis > 0 && mid.drawn === mid.vis, `back in the middle: every page in view is drawn (${mid.drawn}/${mid.vis})`);
// photos
await p.goto(BASE); await p.waitForSelector('.tile');
await p.evaluate(() => window.__pdfstudio.Panels.action('imgpages')).catch(() => { });
await p.setInputFiles('#fileImages', fs.readdirSync(OUT).filter(f => /^ph\d+\.jpg$/.test(f)).sort().map(f => `${OUT}/${f}`)); await p.waitForSelector('#sheet[data-kind="photos"] .pcard img', { timeout: 60000 });
await p.waitForFunction(() => [...document.querySelectorAll('#sheet .pcard img')].every(i => i.naturalWidth > 0), null, { timeout: 60000 }).catch(() => { });
const cards = await p.evaluate(() => [...document.querySelectorAll('#sheet .pcard img')].map(i => Math.max(i.naturalWidth, i.naturalHeight)));
ok(cards.length === 12 && Math.max(...cards) <= 360, `12 phone photos: the cards are small copies (largest ${Math.max(...cards)} px, the photos 4032)`);
await p.click('#sheet button:has-text("Create PDF")'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 12, null, { timeout: 120000 });
const d2 = await drawn(); ok(d2.img < 10, `after the PDF is made, ${d2.img.toFixed(1)} megapixels of pictures held on screen`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2451: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
