// Scan mode: a synthetic "phone photo" of a Letter page (rotated, in perspective, with a shadow across it, on a textured
// background) with known corners. Checks: edges found (vs. the true corners), corners draggable, the straightened page
// has level text lines, Auto gives a white page with the shadow gone, B&W is black and white, Letter page size,
// "Scan another page", the saved PDF; a photo with no page asks for the corners by hand. Desktop + phone touch.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
// a Letter sheet (8.5 × 11) tilted in 3-D, seen by a pinhole camera (focal 1500 px, centre of the 1600×1400 photo)
const CORNERS = (() => {
  const f = 1500, cx = 800, cy = 700, ax = 0.35, ay = -0.15, az = 0.10, dist = 2.6, s = 0.62;
  const pts = [[-4.25, -5.5], [4.25, -5.5], [4.25, 5.5], [-4.25, 5.5]].map(([x, y]) => [x * s / 4.25, y * s / 4.25, 0]);
  const rot = ([x, y, z]) => { let [a, b, c] = [x, y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)]; [a, c] = [a * Math.cos(ay) + c * Math.sin(ay), -a * Math.sin(ay) + c * Math.cos(ay)]; [a, b] = [a * Math.cos(az) - b * Math.sin(az), a * Math.sin(az) + b * Math.cos(az)]; return [a, b, c + dist]; };
  return pts.map(p => rot(p)).map(([x, y, z]) => [Math.round(cx + f * x / z), Math.round(cy + f * y / z)]);
})(); // tl, tr, br, bl in the photo
execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import random, json
random.seed(4)
W, H = 850, 1100
page = Image.new('RGB', (W, H), (246, 244, 238)); d = ImageDraw.Draw(page)
try: f = ImageFont.truetype('/home/claude/pdf-studio/fonts/LiberationSans-Bold.ttf', 34)
except Exception: f = ImageFont.load_default()
d.text((80, 70), 'INSPECTION RECORD', fill=(20, 20, 20), font=f)
for i, y in enumerate(range(180, 1000, 90)): d.rectangle([80, y, 770, y + 14], fill=(25, 25, 30))
bg = Image.new('RGB', (1600, 1400), (92, 70, 52)); bd = ImageDraw.Draw(bg)
for i in range(0, 1600, 7): bd.line([(i, 0), (i + random.randint(-40, 40), 1400)], fill=(88 + random.randint(-12, 12), 66 + random.randint(-10, 10), 48 + random.randint(-8, 8)), width=3)
corners = ${JSON.stringify(CORNERS)}
# perspective: map output (photo) coords -> page coords
def coeffs(pa, pb):
    import numpy as np
    A = []; B = []
    for (x, y), (u, v) in zip(pa, pb):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); B.append(v)
    return list(np.linalg.solve(np.array(A, float), np.array(B, float)))
c = coeffs(corners, [(0, 0), (W, 0), (W, H), (0, H)])
warped = page.transform(bg.size, Image.PERSPECTIVE, c, Image.BICUBIC)
mask = Image.new('L', (W, H), 255).transform(bg.size, Image.PERSPECTIVE, c, Image.BICUBIC)
bg.paste(warped, (0, 0), mask)
# a soft shadow over the right part of the photo
sh = Image.new('L', bg.size, 255); sd = ImageDraw.Draw(sh)
for x in range(800, 1600): sd.line([(x, 0), (x, 1400)], fill=int(255 - 85 * min(1, (x - 800) / 500)))
sh = sh.filter(ImageFilter.GaussianBlur(30))
bg = Image.composite(bg, Image.new('RGB', bg.size, (0, 0, 0)), sh)
bg.save('/tmp/scan-photo.jpg', quality=88)
n = Image.effect_noise((900, 700), 60).convert('RGB'); n.save('/tmp/scan-nopage.jpg', quality=85)
# harder cases: light table, page filling the frame, rotated 30 degrees, busy background
import math
def place2(bg, cs, name, lines=60):
    p2 = Image.new('RGB', (W, H), (246, 244, 238)); d2 = ImageDraw.Draw(p2)
    for y in range(150, 1000, lines): d2.rectangle([80, y, 770, y + 10], fill=(30, 30, 35))
    c2 = coeffs(cs, [(0, 0), (W, 0), (W, H), (0, H)])
    bg.paste(p2.transform(bg.size, Image.PERSPECTIVE, c2, Image.BICUBIC), (0, 0), Image.new('L', (W, H), 255).transform(bg.size, Image.PERSPECTIVE, c2, Image.BICUBIC)); bg.save('/tmp/scan-' + name + '.jpg', quality=88); return cs
var = {}
var['light table'] = [place2(Image.new('RGB', (1600, 1400), (200, 198, 192)), [[420, 160], [1180, 230], [1250, 1220], [340, 1130]], 'v1'), 'v1', 1600]
var['fills the frame'] = [place2(Image.new('RGB', (1200, 1500), (60, 60, 65)), [[25, 30], [1170, 15], [1185, 1470], [15, 1480]], 'v2'), 'v2', 1200]
a = math.radians(30); pts = [(-330, -430), (330, -430), (330, 430), (-330, 430)]
var['rotated 30°'] = [place2(Image.new('RGB', (1600, 1400), (70, 90, 70)), [[round(800 + x * math.cos(a) - y * math.sin(a)), round(700 + x * math.sin(a) + y * math.cos(a))] for x, y in pts], 'v3'), 'v3', 1600]
bb = Image.new('RGB', (1600, 1400), (110, 100, 90)); dd = ImageDraw.Draw(bb)
for i in range(120):
    x, y = random.randint(0, 1600), random.randint(0, 1400); r = random.randint(10, 60); gg = random.randint(60, 230); dd.ellipse([x - r, y - r, x + r, y + r], fill=(gg, gg, gg))
var['busy background'] = [place2(bb, [[430, 190], [1190, 260], [1270, 1210], [330, 1120]], 'v4'), 'v4', 1600]
json.dump(var, open('/tmp/scan-variants.json', 'w'))
# a real-phone-like photo: 4032 px wide, stored sideways with EXIF Orientation 6 (how iPhones save portrait shots)
big = Image.open('/tmp/scan-photo.jpg').resize((4032, 3528), Image.BICUBIC)
stored = big.transpose(Image.ROTATE_90)  # stored pixels: displayed image turned 90 degrees counter-clockwise
ex = Image.Exif(); ex[0x0112] = 6
stored.save('/tmp/scan-iphone.jpg', quality=90, exif=ex.tobytes())
`]);

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  // this test covers the photo path (phone camera app / Photos); the live camera is tests/livescan.mjs
  await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = undefined; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="scan"]');
  const click = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); await p.waitForTimeout(250); };
  ok(await p.getAttribute('#fileScan', 'capture') === 'environment', `${tag} "Scan document" tile; opens the back camera on a phone`);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('.tile[data-tile="scan"]')]);
  await fc.setFiles('/tmp/scan-photo.jpg');
  await p.waitForSelector('#sheet[data-kind="scan"] .scan-h', { timeout: 20000 }); await p.waitForTimeout(300);
  const handles = () => p.$$eval('#sheet .scan-h', n => n.map(c => [+c.getAttribute('cx'), +c.getAttribute('cy')]));
  let q = await handles();
  const diag = Math.hypot(1600, 1400), err = Math.max(...q.map((c, i) => Math.hypot(c[0] - CORNERS[i][0], c[1] - CORNERS[i][1]))) / diag * 100;
  ok(/Page found/.test(await p.textContent('#sheet .hint')) && err < 2.5, `${tag} edges found: corners within ${err.toFixed(2)}% of the true ones`);
  // drag the top-left handle
  const r = await p.$eval('#sheet .scan-ovl', s => { const b = s.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; });
  const toScr = ([x, y]) => [r[0] + x / 1600 * r[2], r[1] + y / 1400 * r[3]];
  const [hx, hy] = toScr(q[0]), [tx, ty] = toScr([300, 120]);
  if (mobile) { const cdp = await ctx.newCDPSession(p); const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [[hx, hy]]); for (let i = 1; i <= 8; i++) await t('touchMove', [[hx + (tx - hx) * i / 8, hy + (ty - hy) * i / 8]]); await t('touchEnd', []); }
  else { await p.mouse.move(hx, hy); await p.mouse.down(); await p.mouse.move(tx, ty, { steps: 8 }); await p.mouse.up(); }
  await p.waitForTimeout(200);
  const q2 = await handles();
  ok(Math.hypot(q2[0][0] - 300, q2[0][1] - 120) < 12, `${tag} a corner follows the finger (${q2[0].map(Math.round).join(',')})`);
  await click('#sheet [data-act="redetect"]'); q = await handles();
  ok(Math.hypot(q[0][0] - CORNERS[0][0], q[0][1] - CORNERS[0][1]) / diag < 0.025, `${tag} "Detect again" puts it back on the page corner`);
  await click('#sheet [data-act="scan-next"]');
  await p.waitForSelector('#sheet[data-kind="scan"] canvas.scan-prev', { timeout: 30000 }); await p.waitForTimeout(400);
  ok(await p.$$eval('#sheet .look-modes button', n => n.map(x => x.textContent).join('|')) === 'Auto|Bright white|Notes|Colour pop|Whiteboard|Light text|Blueprint|Grayscale|Black & white|Original', `${tag} look: the presets (Auto keeps colour, 2.44.0)`);
  await click('#sheet [data-act="look-adjust"]'); await p.waitForTimeout(200);
  ok(await p.$$eval('#sheet .look-adj input[type=range]', n => n.map(x => x.getAttribute('aria-label')).join('|')) === 'Brightness|Contrast|Shadows|Highlights|Colour|Warmth|Sharpness' && await p.isVisible('#sheet input[aria-label="Brightness"]'), `${tag} Adjust: brightness, contrast, shadows, highlights, colour, warmth, sharpness`);
  { const px = () => p.evaluate(() => { const c = document.querySelector('#sheet canvas.scan-prev'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s / (d.length / 4); });
    const a0 = await px(); await p.$eval('#sheet input[aria-label="Brightness"]', (r) => { r.value = -60; r.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(400); const a1 = await px();
    ok(a1 < a0 - 15, `${tag} Brightness down: the preview darker (${a0.toFixed(0)} → ${a1.toFixed(0)})`);
    await click('#sheet [data-act="look-reset"]'); await p.waitForTimeout(400); const a2 = await px();
    ok(Math.abs(a2 - a0) < 2, `${tag} Reset: as before (${a2.toFixed(0)})`); }
  await click('#sheet [data-act="scan-add"]');
  await p.waitForSelector('#sheet[data-kind="scan-done"]', { timeout: 30000 });
  const pg = await p.evaluate(() => { const { S } = window.__pdfstudio; const e = S.pages[0]; return { n: S.pages.length, w: e.blank.w, h: e.blank.h, name: S.fileName }; });
  const fl = await p.evaluate(() => { const { S } = window.__pdfstudio; const a = S.assets.get(S.pages[0].objs[0].asset); return [a.w, a.h]; });
  ok(pg.n === 1 && pg.w === 612 && pg.h === 792 && Math.abs(fl[1] / fl[0] - 11 / 8.5) < 0.03, `${tag} page added: true shape recovered (${fl.join('×')} = ${(fl[1] / fl[0]).toFixed(3)}, Letter is 1.294) → Letter ${pg.w}×${pg.h} ("${pg.name}")`);
  // measure the cleaned page: white paper (also where the shadow was), dark text bars that run level
  const m = await p.evaluate(async () => {
    const { S } = window.__pdfstudio; const a = S.assets.get(S.pages[0].objs[0].asset);
    const im = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = a.url; });
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data;
    const L = (x, y) => { const i = (Math.round(y) * c.width + Math.round(x)) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; };
    const W = c.width, H = c.height; const paper = (fx, fy) => L(W * fx, H * fy);
    // paper between bars (bars at y = 180 + 90k .. +14 of 1100); sample at y = 180+90k+45
    const gaps = [], leftP = [], rightP = []; for (let k = 0; k < 8; k++) { const y = (180 + 90 * k + 50) / 1100; leftP.push(paper(0.2, y)); rightP.push(paper(0.85, y)); }
    // bar rows: darkest row near each bar, left part vs right part
    // each bar's centre (middle of its dark rows) on the left and on the right: level bars → same height
    const slope = []; for (let k = 1; k < 8; k++) { const y0 = (180 + 90 * k + 7) / 1100 * H, win = 0.03 * H; const centre = (fx) => { let sy = 0, n = 0; for (let y = Math.round(y0 - win); y <= Math.round(y0 + win); y++) { let s = 0; for (let x = W * fx - 6; x <= W * fx + 6; x++) s += L(x, y); if (s / 13 < 128) { sy += y; n++; } } return n ? sy / n : NaN; }; slope.push(Math.abs(centre(0.15) - centre(0.85)) / H * 100); }
    const barDark = L(W * 0.5, (180 + 90 * 3 + 7) / 1100 * H);
    return { W, H, minL: Math.min(...leftP), minR: Math.min(...rightP), meanL: leftP.reduce((a, b) => a + b) / 8, meanR: rightP.reduce((a, b) => a + b) / 8, slope: Math.max(...slope), barDark };
  });
  ok(m.minL > 235 && m.minR > 235, `${tag} Auto: white paper (left ${m.meanL.toFixed(0)}, right/shadow side ${m.meanR.toFixed(0)}, min ${Math.min(m.minL, m.minR).toFixed(0)})`);
  ok(Math.abs(m.meanL - m.meanR) < 8, `${tag} the shadow is gone (left/right paper differ by ${Math.abs(m.meanL - m.meanR).toFixed(1)})`);
  ok(m.slope < 0.8 && m.barDark < 70, `${tag} straightened: text lines level (worst tilt ${m.slope.toFixed(2)}% of the height), text dark (${m.barDark.toFixed(0)})`);
  // scan another page, in black & white
  const [fc2] = await Promise.all([p.waitForEvent('filechooser'), click('#sheet [data-act="scan-more"]')]);
  await fc2.setFiles('/tmp/scan-photo.jpg');
  await p.waitForSelector('#sheet[data-kind="scan"] .scan-h', { timeout: 20000 });
  await click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet canvas.scan-prev', { timeout: 30000 });
  await click('#sheet .look-modes [data-mode="bw"]');
  ok(await p.isVisible('#sheet .look-bwnote') || await p.isHidden('#sheet .look-adj'), `${tag} B&W: tones and colour are said not to apply`);
  await click('#sheet [data-act="scan-add"]'); await p.waitForSelector('#sheet[data-kind="scan-done"]', { timeout: 30000 });
  const bw = await p.evaluate(async () => { const { S } = window.__pdfstudio; const a = S.assets.get(S.pages[1].objs[0].asset); const im = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = a.url; }); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let ext = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 7) { n++; if (d[i] < 40 || d[i] > 215) ext++; } return ext / n; });
  ok(bw > 0.95, `${tag} B&W page: ${(bw * 100).toFixed(1)}% of pixels pure black or white`);
  await click('#sheet [data-act="scan-done"]');
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length) === 2 && await p.isHidden('#sheet'), `${tag} "Scan another page" → 2 pages; Done closes`);
  await click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const out = `/tmp/scan-${mobile ? 'touch' : 'desk'}.pdf`; await dl.saveAs(out);
  const info = execFileSync('pdfinfo', [out]).toString();
  ok(/Pages:\s+2/.test(info) && /612 x 792/.test(info) && /No syntax or stream encoding errors/.test(execFileSync('qpdf', ['--check', out]).toString()), `${tag} saved PDF: 2 Letter pages, qpdf clean (${fmt(fs.statSync(out).size)})`);
  await click('#sheetClose');
  // no page in the photo: honest, corners by hand
  const [fc3] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => window.__pdfstudio.Scan.startScan())]);
  await fc3.setFiles('/tmp/scan-nopage.jpg');
  await p.waitForSelector('#sheet[data-kind="scan"] .scan-h', { timeout: 20000 });
  ok(/Couldn’t find the page edges/.test(await p.textContent('#sheet .hint')), `${tag} no page in the photo: "${(await p.textContent('#sheet .hint')).trim()}"`);
  await click('#sheetClose');
  // Pages → Scan page adds to the open document
  await p.evaluate(() => window.__pdfstudio.setTab('pages', true)); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !!document.querySelector('.tool[data-t="@scan"]')), `${tag} Pages tab has "Scan page"`);
  // a full-size phone photo stored sideways with an orientation tag: shown upright, page found, cleaned page upright
  if (!mobile) {
    const t0 = Date.now();
    const [fci] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => window.__pdfstudio.Scan.startScan())]); await fci.setFiles('/tmp/scan-iphone.jpg');
    await p.waitForSelector('#sheet[data-kind="scan"] .scan-h', { timeout: 30000 }); const tFind = Date.now() - t0;
    const vb = await p.$eval('#sheet .scan-ovl', s => s.getAttribute('viewBox').split(' ').slice(2).map(Number)), k = vb[0] / 1600;
    const qi = await handles(), ei = Math.max(...qi.map((c, i) => Math.hypot(c[0] - CORNERS[i][0] * k, c[1] - CORNERS[i][1] * k))) / Math.hypot(...vb) * 100;
    ok(vb[0] > vb[1] && /Page found/.test(await p.textContent('#sheet .hint')) && ei < 1, `${tag} 4032-px phone photo stored sideways (EXIF 6): shown upright (${vb.join('×')} after the 3000-px cap), page found, corners within ${ei.toFixed(2)}% (${tFind} ms)`);
    const t1 = Date.now(); await click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet canvas.scan-prev', { timeout: 30000 }); const tStr = Date.now() - t1;
    const t2 = Date.now(); await click('#sheet [data-act="scan-add"]'); await p.waitForSelector('#sheet[data-kind="scan-done"]', { timeout: 60000 }); const tAdd = Date.now() - t2;
    const up = await p.evaluate(async () => { const { S } = window.__pdfstudio; const e = S.pages[S.pages.length - 1], a = S.assets.get(e.objs[0].asset); const im = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = a.url; }); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height;
      const dark = (x0, y0, x1, y1) => { let n = 0, t = 0; for (let y = Math.round(y0 * H); y < y1 * H; y += 2) for (let x = Math.round(x0 * W); x < x1 * W; x += 2) { t++; if (d[(y * W + x) * 4] < 100) n++; } return n / t; };
      return { w: W, h: H, page: [e.blank.w, e.blank.h], titleTopLeft: dark(0.08, 0.05, 0.5, 0.11), titleBottomRight: dark(0.5, 0.93, 0.92, 0.98) }; });
    ok(up.h > up.w && up.page.join('x') === '612x792' && up.titleTopLeft > 0.08 && up.titleBottomRight < 0.02, `${tag} cleaned page is upright Letter (${up.w}×${up.h}; title ink top-left ${(up.titleTopLeft * 100).toFixed(0)}%, bottom-right ${(up.titleBottomRight * 100).toFixed(1)}%); straighten ${tStr} ms, clean + add ${tAdd} ms`);
    await click('#sheet [data-act="scan-done"]');
  }
  // harder photos: corners still found
  if (!mobile) for (const [label, [corners, file, pw]] of Object.entries(JSON.parse(fs.readFileSync('/tmp/scan-variants.json')))) {
    const [fcv] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => window.__pdfstudio.Scan.startScan())]); await fcv.setFiles(`/tmp/scan-${file}.jpg`);
    await p.waitForSelector('#sheet[data-kind="scan"] .scan-h', { timeout: 20000 }); await p.waitForTimeout(150);
    const qv = await handles(), vb = await p.$eval('#sheet .scan-ovl', s => s.getAttribute('viewBox').split(' ').slice(2).map(Number)), k = vb[0] / pw;
    const ev = Math.max(...qv.map((c, i) => Math.hypot(c[0] - corners[i][0] * k, c[1] - corners[i][1] * k))) / Math.hypot(...vb) * 100;
    ok(/Page found/.test(await p.textContent('#sheet .hint')) && ev < 1, `${tag} ${label}: page found, corners within ${ev.toFixed(2)}%`);
    await click('#sheetClose');
  }
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
const fmt = (n) => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1e3) + ' KB';
await run(false); await run(true);
console.log(`\nscan: ${results.filter(Boolean).length}/${results.length} passed`);
