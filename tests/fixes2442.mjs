// 2.44.2 fixes. node tests/fixes2442.mjs [base]
// 1) scans kept at Adobe-Scan-like resolution: a 12 MP photo of a page gives a page picture of about 300 dpi
//    (long side up to 3300 px, was 2200), never more than the photo had;
// 2) the camera's light: a button beside the zoom only where the camera has a light; Auto turns it on when the page
//    is dim, On / Off / Auto by tapping, remembered; glare with the light on says so.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2442'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
// a made-up 4032×3024 photo: a page of lines on a grey desk
let r = spawnSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont
im = Image.new('RGB', (3024, 4032), (95, 90, 85)); d = ImageDraw.Draw(im)
d.polygon([(250, 260), (2790, 300), (2760, 3800), (220, 3760)], fill=(236, 232, 224))
f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 60)
for i in range(24): d.text((420, 500 + i * 128), 'Line %d of a made-up inspection page, bore 25.00 mm' % (i + 1), font=f, fill=(30, 30, 35))
im.save('${OUT}/big.jpg', quality=92)
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];

// 1) resolution
{ const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileScan', `${OUT}/big.jpg`); await p.waitForSelector('#sheet [data-act="scan-next"]', { timeout: 20000 }); await p.waitForTimeout(400);
  await p.click('#sheet [data-act="scan-next"]'); await p.waitForSelector('#sheet [data-act="scan-add"]', { timeout: 30000 }); await p.waitForTimeout(600);
  await p.click('#sheet [data-act="scan-add"]'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 30000 }); await p.waitForTimeout(500);
  const a = await p.evaluate(() => { const { S } = window.__pdfstudio; const e = S.pages[0], o = e.objs.find(o => o.asset), x = S.assets.get(o.asset); return { w: x.w, h: x.h, bytes: x.bytes?.length || x.data?.length || 0, pw: e.blank?.w, ph: e.blank?.h }; });
  const dpi = Math.max(a.w, a.h) / (Math.max(a.pw, a.ph) / 72);
  ok(Math.max(a.w, a.h) > 3000 && Math.max(a.w, a.h) <= 3300, `a 12 MP photo of a page: the page kept at ${a.w}×${a.h} px (was at most 2200)`);
  ok(dpi > 270, `…about ${Math.round(dpi)} dpi on the page`);
  await p.close(); }

// 2) the light
const FAKE = (torch) => {
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1440; const g = cv.getContext('2d');
  window.__torch = { on: false, calls: [] };
  const paint = () => { const k = window.__torch.on ? 1 : 0.42; g.fillStyle = `rgb(${60 * k},${58 * k},${55 * k})`; g.fillRect(0, 0, 1920, 1440); g.fillStyle = `rgb(${235 * k},${232 * k},${225 * k})`; g.beginPath(); g.moveTo(420, 160); g.lineTo(1500, 180); g.lineTo(1480, 1290); g.lineTo(440, 1270); g.fill(); g.fillStyle = `rgb(${40 * k},${40 * k},${40 * k})`; for (let i = 0; i < 18; i++) g.fillRect(520, 260 + i * 55, 800 - (i % 3) * 120, 14); };
  setInterval(paint, 33); paint();
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
  navigator.mediaDevices.getUserMedia = async () => { const s = cv.captureStream(30), t = s.getVideoTracks()[0];
    const gc = t.getCapabilities?.bind(t); t.getCapabilities = () => ({ ...(gc ? gc() : {}), ...(torch ? { torch: true } : {}) });
    const ac = t.applyConstraints.bind(t); t.applyConstraints = async (c) => { const v = c?.advanced?.find(x => 'torch' in x); if (v) { window.__torch.calls.push(v.torch); window.__torch.on = !!v.torch; paint(); return; } return ac(c); };
    return s; };
};
for (const torch of [false, true]) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(FAKE, torch); await ctx.addInitScript(() => { try { localStorage.setItem('pdfstudio.camReview', '0'); } catch { } });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile');
  await p.click('.tile[data-tile="scan"]'); await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.running, null, { timeout: 8000 }); await p.waitForTimeout(800);
  const vis = await p.isVisible('[data-act="cam-flash"]');
  if (!torch) { ok(!vis, 'a camera without a light: no light button'); await ctx.close(); continue; }
  ok(vis && /Auto/.test(await p.textContent('[data-act="cam-flash"]')), `a camera with a light: the button shows "${(await p.textContent('[data-act="cam-flash"]'))?.trim()}"`);
  const t0 = Date.now(); const on = await p.waitForFunction(() => window.__torch.on, null, { timeout: 8000 }).then(() => true).catch(() => false);
  const hint = await p.evaluate(() => window.__pdfstudio.Scan.Live.liveState()?.hint);
  ok(on, `Auto: a dim page – the light turned on by itself (${Date.now() - t0} ms)`);
  ok(await p.getAttribute('[data-act="cam-flash"]', 'aria-pressed') === 'true', 'the button lit while the light is on');
  await p.tap('[data-act="cam-flash"]'); await p.waitForTimeout(200);
  ok(/On/.test(await p.textContent('[data-act="cam-flash"]')) && await p.evaluate(() => window.__torch.on && localStorage.getItem('pdfstudio.flash') === 'on'), 'tap: On (remembered)');
  await p.tap('[data-act="cam-flash"]'); await p.waitForTimeout(200);
  ok(/Off/.test(await p.textContent('[data-act="cam-flash"]')) && await p.evaluate(() => !window.__torch.on), 'tap: Off – the light goes off');
  await p.waitForTimeout(2000); ok(await p.evaluate(() => !window.__torch.on), 'Off: it stays off on the dim page');
  await p.tap('[data-act="cam-flash"]'); await p.waitForTimeout(200);
  ok(/Auto/.test(await p.textContent('[data-act="cam-flash"]')) && await p.evaluate(() => localStorage.getItem('pdfstudio.flash') === 'auto'), 'tap: back to Auto');
  // reopened with On chosen: the light comes on at once
  await p.evaluate(() => localStorage.setItem('pdfstudio.flash', 'on')); await p.evaluate(() => document.querySelector('[data-act="cam-close"]').click()); await p.waitForTimeout(600);
  await p.evaluate(() => { window.__torch.on = false; document.querySelector('.tile[data-tile="scan"]').click(); }); await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.running, null, { timeout: 8000 });
  ok(await p.waitForFunction(() => window.__torch.on, null, { timeout: 3000 }).then(() => true).catch(() => false), 'On remembered: the light on as the camera opens');
  await ctx.close();
}
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2442: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
