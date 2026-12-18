// A white page on a white desk (3.1.4): found by its faint outline – and nothing is "found" where there is no page.
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || process.env.BASE || 'http://localhost:8080/';
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile');
const r = await p.evaluate(async () => {
  const D = window.__pdfstudio.Scan.detectQuad, RQ = window.__pdfstudio.Scan.refineQuad, out = { hit: 0, near: 0, n: 0, errs: [], full: [], ms: 0, miss: [], fp: [], none: 0 };
  let seed = 11; const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
  const picture = (kind) => { // 1200 × 1600, as a phone sees it
    const W = 1200, H = 1600, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), L = rnd(224, 242), tilt = rnd(-9, 9);
    const gr = g.createLinearGradient(0, 0, W * rnd(0.3, 1), H); gr.addColorStop(0, `rgb(${L + tilt},${L + tilt},${L + tilt - 2})`); gr.addColorStop(1, `rgb(${L - tilt},${L - tilt},${L - tilt - 2})`); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    let q = null;
    if (kind === 'tiles') { g.strokeStyle = `rgba(90,90,90,.25)`; g.lineWidth = 3; for (let x = rnd(0, 200); x < W; x += 330) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 14, H); g.stroke(); } for (let y = rnd(0, 200); y < H; y += 330) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y - 10); g.stroke(); } }
    if (kind === 'planks') for (let x = 0; x < W; x += 180) { g.fillStyle = `rgba(120,110,95,${rnd(0.02, 0.1)})`; g.fillRect(x, 0, 178, H); }
    if (kind === 'closeup') { g.fillStyle = '#333'; g.font = '34px sans-serif'; for (let y = 60; y < H; y += 64) g.fillText('a page so close that no edge of it is in the picture at all here', 20 - rnd(0, 60), y); }
    if (kind === 'page') {
      const w = rnd(620, 900), h = w * rnd(1.28, 1.42), a = rnd(-0.14, 0.14), cx = W / 2 + rnd(-60, 60), cy = H / 2 + rnd(-50, 50), k = rnd(0.9, 1);
      q = [[-w / 2 * k, -h / 2], [w / 2 * k, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]);
      const path = (dx, dy) => { g.beginPath(); q.forEach(([x, y], i) => i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy)); g.closePath(); };
      g.save(); g.shadowColor = `rgba(60,60,60,${rnd(0.18, 0.4)})`; g.shadowBlur = rnd(5, 16); g.shadowOffsetX = rnd(-4, 4); g.shadowOffsetY = rnd(1, 5); const P = Math.min(253, L + rnd(1, 9)); g.fillStyle = `rgb(${P},${P},${P - 1})`; path(0, 0); g.fill(); g.restore();
      g.save(); g.translate(cx, cy); g.rotate(a); g.fillStyle = '#2a2a2a'; g.font = `${Math.round(w / 34)}px sans-serif`; const rows = rnd(8, 26) | 0; for (let i = 0; i < rows; i++) g.fillText('Inspection report line with some words in it ' + (i * 37 % 91), -w * 0.4, -h * 0.4 + i * h * 0.031); if (rnd() > 0.6) { g.strokeStyle = '#555'; g.lineWidth = 2; g.strokeRect(-w * 0.38, h * 0.1, w * 0.74, h * 0.28); } g.restore();
    }
    const d = g.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) { const z = (rnd() + rnd() - 1) * 7; d.data[i] += z; d.data[i + 1] += z; d.data[i + 2] += z; } g.putImageData(d, 0, 0);
    const s = (m) => { const kk = m / H, t = document.createElement('canvas'); t.width = Math.round(W * kk); t.height = m; const x = t.getContext('2d'); x.drawImage(c, 0, 0, t.width, m); return x.getImageData(0, 0, t.width, m); };
    return { small: s(400), mid: s(1400), q, H };
  };
  const off = (a, b, k) => Math.max(...a.map(([x, y], i) => Math.hypot(x / k - b[i][0], y / k - b[i][1])));
  for (let i = 0; i < 40; i++) { const x = picture('page'), t = performance.now(), q = D(x.small); out.ms += performance.now() - t; out.n++; if (!q) { out.miss.push(i); continue; } const e = off(q, x.q, 400 / x.H); out.errs.push(Math.round(e)); if (e < 45) { out.hit++; const f = RQ(x.mid, q.map(([u, v]) => [u * 3.5, v * 3.5])); out.full.push(Math.round(off(f, x.q, 1400 / x.H))); } else out.miss.push(i + ':' + Math.round(e)); }
  for (const kind of ['desk', 'tiles', 'planks', 'closeup']) for (let i = 0; i < 10; i++) { const x = picture(kind); out.none++; const q = D(x.small); if (q) out.fp.push(kind); }
  out.ms = Math.round(out.ms / out.n); return out;
});
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
ok(r.hit >= r.n * 0.9, `white pages on a white desk: ${r.hit} of ${r.n} found${r.miss.length ? ` (not: ${r.miss.join(', ')})` : ''}`);
ok(r.full.length && med(r.full) <= 8 && Math.max(...r.full) <= 40, `…with the corners where they are: usually within ${med(r.full)} px of 1600, at worst ${Math.max(0, ...r.full)} px`);
ok(r.fp.length <= r.none * 0.05, `no page where there is none – bare desk, tiles, planks, text close up: ${r.fp.length} wrong of ${r.none}${r.fp.length ? ' (' + r.fp.join(', ') + ')' : ''}`);
{ // live: the outline stays on the page and the camera takes it by itself
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), q = await c.newPage(); q.on('pageerror', e => errs.push(e.message));
  await q.addInitScript(() => { const cv = document.createElement('canvas'); cv.width = 1440; cv.height = 1920; const g = cv.getContext('2d'); const paint = () => { g.fillStyle = '#ebebe9'; g.fillRect(0, 0, 1440, 1920); if (!window.__page) return; g.save(); g.translate(720, 960); g.rotate(0.06); g.shadowColor = 'rgba(60,60,60,.32)'; g.shadowBlur = 12; g.shadowOffsetY = 3; g.fillStyle = '#f2f2f0'; g.fillRect(-500, -660, 1000, 1320); g.shadowColor = 'transparent'; g.fillStyle = '#2a2a2a'; g.font = '30px sans-serif'; for (let i = 0; i < 18; i++) g.fillText('Inspection report line number ' + i + ' with some words', -420, -540 + i * 60); g.restore(); }; setInterval(paint, 40); paint(); delete window.ImageCapture; if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true }); navigator.mediaDevices.getUserMedia = async () => cv.captureStream(25); });
  await q.goto(BASE); await q.waitForSelector('.tile'); await q.click('.tile[data-tile="scan"]'); await q.waitForFunction(() => window.__pdfstudio.Scan.Live.liveState()?.running, null, { timeout: 9000 }); await q.waitForTimeout(2500);
  ok(await q.evaluate(() => !window.__pdfstudio.Scan.Live.liveState().shown && !document.querySelector('.cam-review')), 'live camera: a bare white desk shows no outline'); await q.evaluate(() => { window.__page = true; }); const t0 = Date.now();
  const got = await q.waitForSelector('.cam-review canvas', { timeout: 12000 }).then(() => true, () => false), R = await q.evaluate(() => { const k = document.querySelector('.cam-review canvas'); return k ? k.width / k.height : 0; });
  ok(got && Math.abs(R - 1000 / 1320) < 0.04, `live camera: the white page is found and taken by itself in ${((Date.now() - t0) / 1000).toFixed(1)} s, cut to its shape (${R.toFixed(2)}, it is ${(1000 / 1320).toFixed(2)})`); await c.close();
}
ok(r.ms < 120, `a look takes ${r.ms} ms here`); ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close(); console.log(`\nwhitepage: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
