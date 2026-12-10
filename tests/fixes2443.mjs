// 2.44.3: the scanner takes a real photo from the camera (ImageCapture.takePhoto – the whole sensor) where the
// browser can, and the page is cut from it: the outline found in the video is carried over to the photo. A camera that
// cannot take one (or fails) falls back to the video frame, as before. node tests/fixes2443.mjs [base]
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const FAKE = (mode) => {
  const cv = document.createElement('canvas'); cv.width = 1920; cv.height = 1080; const g = cv.getContext('2d');
  // the scene as the sensor sees it (4:3, twice the video's detail); the video shows its middle 16:9 band
  const scene = (ctx, s, oy) => { ctx.setTransform(s, 0, 0, s, 0, oy); ctx.fillStyle = '#3c3a37'; ctx.fillRect(0, -300, 1920, 1680); ctx.fillStyle = '#ebe8e1'; ctx.beginPath(); ctx.moveTo(640, 120); ctx.lineTo(1280, 124); ctx.lineTo(1276, 950); ctx.lineTo(644, 946); ctx.fill(); ctx.fillStyle = '#222'; for (let i = 0; i < 14; i++) ctx.fillRect(700, 200 + i * 52, 500 - (i % 3) * 90, 12); ctx.setTransform(1, 0, 0, 1, 0, 0); };
  const paint = () => scene(g, 1, 0); setInterval(paint, 33); paint();
  window.__shots = 0;
  if (mode === 'photo') window.ImageCapture = class { constructor(t) { this.t = t; } async getPhotoCapabilities() { return { imageWidth: { min: 640, max: 3840 } }; }
    async takePhoto() { window.__shots++; const c = document.createElement('canvas'); c.width = 3840; c.height = 2880; scene(c.getContext('2d'), 2, 360); return new Promise(r => c.toBlob(r, 'image/jpeg', 0.92)); } };
  else if (mode === 'broken') window.ImageCapture = class { async getPhotoCapabilities() { return {}; } async takePhoto() { window.__shots++; throw new DOMException('fail', 'UnknownError'); } };
  else delete window.ImageCapture;
  if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
  navigator.mediaDevices.getUserMedia = async () => cv.captureStream(30);
};
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = []; const got = {};
for (const mode of ['video', 'photo', 'broken']) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(FAKE, mode); await ctx.addInitScript(() => { try { localStorage.setItem('pdfstudio.camReview', '0'); localStorage.setItem('pdfstudio.flash', 'off'); } catch { } });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile');
  await p.click('.tile[data-tile="scan"]'); await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.running, null, { timeout: 8000 });
  await p.click('[data-act="cam-auto"]'); // (by hand)
  await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.shown, null, { timeout: 8000 }).catch(() => { });
  await p.waitForTimeout(500); await p.click('[data-act="cam-shot"]');
  await p.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.count === 1, null, { timeout: 20000 }).catch(() => { });
  const st = await p.evaluate(() => window.__pdfstudio.Scan.Live.liveState());
  await p.click('[data-act="cam-done"]'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 20000 }).catch(() => { });
  got[mode] = await p.evaluate(() => { const { S } = window.__pdfstudio; const e = S.pages[0]; if (!e) return null; const o = e.objs.find(o => o.asset), a = S.assets.get(o.asset); return { w: a.w, h: a.h, shots: window.__shots }; });
  got[mode].still = st?.still; got[mode].q = st?.lastQuad?.map(p => p.map(Math.round)); got[mode].count = st?.count;
  console.log(mode, JSON.stringify(got[mode]));
  await ctx.close();
}
const r = (x) => x && x.w / x.h;
ok(got.video?.count === 1 && got.video.w > 600 && !got.video.still, `no photo from this camera: the page cut from the video (${got.video?.w}×${got.video?.h})`);
ok(got.photo?.still && got.photo.shots === 1, 'a camera that takes photos: one photo taken for the page');
ok(got.photo && got.photo.w > got.video.w * 1.8, `…the page from the photo, about twice the detail (${got.photo?.w}×${got.photo?.h} vs ${got.video?.w}×${got.video?.h})`);
ok(got.photo && Math.abs(r(got.photo) - r(got.video)) < 0.03, `…the same page: its outline carried over from the video to the photo (shape ${r(got.photo)?.toFixed(3)} vs ${r(got.video)?.toFixed(3)})`);
ok(got.broken?.count === 1 && !got.broken.still && got.broken.w > 600, `a camera whose photo fails: the page still captured from the video (${got.broken?.w}×${got.broken?.h})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2443: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
