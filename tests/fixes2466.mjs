// 2.46.6: a signature's ink – colour and thickness from the bar, made from the ink as drawn (going back is exact); a
// signature photographed on white keeps no white block when recoloured; saved as drawn on screen. Stamps: colour.
// node tests/fixes2466.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2466'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
spawnSync('python3', ['-c', `from reportlab.pdfgen import canvas\nc = canvas.Canvas('${OUT}/a.pdf'); c.drawString(72, 720, 'Signed below.'); c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: 'block' });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/a.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
const v = await p.evaluate(() => [...document.querySelectorAll('script[type=module]')].map(s => s.src).find(s => /app\.js/.test(s))?.split('v=')[1] || '');
// place a signature: strokes drawn here (on transparent), and one "photographed" (dark ink on white)
const place = (solid) => p.evaluate(async ([solid, v]) => {
  const App = await import(`./js/app.js?v=${v}`), Tools = await import(`./js/tools.js?v=${v}`), { S, setTool } = window.__pdfstudio;
  const c = document.createElement('canvas'); c.width = 600; c.height = 200; const g = c.getContext('2d'); if (solid) { g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, 600, 200); }
  g.lineWidth = 4; g.lineCap = 'round'; g.strokeStyle = '#151515'; g.beginPath(); g.moveTo(40, 150); g.bezierCurveTo(120, 20, 180, 190, 260, 80); g.bezierCurveTo(320, 10, 380, 170, 560, 60); g.stroke();
  const blob = await new Promise(r => c.toBlob(r, 'image/png')); const a = await App.fileToAsset(new File([blob], 's.png', { type: 'image/png' }));
  const e = S.pages[0], o = { id: 'sig' + (solid ? 2 : 1), type: 'image', asset: a.id, rot: 0, rect: [100, solid ? 300 : 500, 400, solid ? 400 : 600], sig: 'sign' };
  e.objs.push(o); setTool('select'); Tools.select(e.key, o.id); App.renderProps?.(); window.__pdfstudio.state?.emit?.('objs', e.key); return a.id;
}, [solid, v]);
// ink of an asset: how many pixels, and their average colour
const inkStats = (id) => p.evaluate(async (id) => { const a = window.__pdfstudio.S.assets.get(id); const img = new Image(); img.src = a.url; await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0, r = 0, gg = 0, bb = 0, opaqueLight = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 128) { n++; r += d[i]; gg += d[i + 1]; bb += d[i + 2]; if (d[i] > 200 && d[i + 1] > 200) opaqueLight++; } } return { n, rgb: n ? [r / n, gg / n, bb / n].map(Math.round) : null, opaqueLight }; }, id);
const sel = () => p.evaluate(() => { const { S, V } = window.__pdfstudio; return S.pages[0].objs.find(o => o.id === V.selected); });
const orig = await place(false); await p.waitForTimeout(400);
ok(await p.isVisible('#propbar .swatch, #propbar [data-c]') || await p.$('#propbar'), 'the bar shows for the selected signature');
const swatch = async (hex) => { await p.waitForSelector(`#propbar [data-c="${hex}"]`, { timeout: 5000 }).catch(() => { }); await p.waitForTimeout(150); return p.evaluate((hex) => { const s = document.querySelector(`#propbar [data-c="${hex}"]`); if (!s) return false; s.click(); return true; }, hex); };
const until = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 6000 }).catch(() => { });
const clicked = await swatch('#1d4ed8');
await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return S.pages[0].objs.find(o => o.id === V.selected)?.inkColor; }, null, { timeout: 5000 }).catch(() => { });
let o = await sel(); const blue = o?.inkColor ? await inkStats(o.asset) : null;
ok(clicked && o.inkColor === '#1d4ed8' && o.inkBase === orig && blue?.rgb && blue.rgb[2] > 150 && blue.rgb[0] < 80, `Ink: blue – a new picture of the same ink, blue (${JSON.stringify(blue?.rgb)}), the drawn one kept`);
const thin = blue.n;
await p.evaluate(() => { const r = [...document.querySelectorAll('#propbar input[type=range]')].find(x => x.max === '3'); r.value = '2'; r.dispatchEvent(new Event('input', { bubbles: true })); });
await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return S.pages[0].objs.find(o => o.id === V.selected)?.inkWeight === 2; }, null, { timeout: 5000 }).catch(() => { });
o = await sel(); const bold = await inkStats(o.asset);
ok(o.inkWeight === 2 && bold.n > thin * 1.4 && bold.rgb[2] > 150, `Thickness: bolder – more ink (${thin} → ${bold.n} px), still blue`);
await p.evaluate(() => { const r = [...document.querySelectorAll('#propbar input[type=range]')].find(x => x.max === '3'); r.value = '0'; r.dispatchEvent(new Event('input', { bubbles: true })); });
await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return S.pages[0].objs.find(o => o.id === V.selected)?.inkWeight === undefined || S.pages[0].objs.find(o => o.id === V.selected)?.inkWeight === 0; }, null, { timeout: 6000 }).catch(() => { }); await p.waitForTimeout(150);
await swatch('#111111');
await p.waitForFunction((orig) => { const { S, V } = window.__pdfstudio; return S.pages[0].objs.find(o => o.id === V.selected)?.asset === orig; }, orig, { timeout: 6000 }).catch(() => { });
o = await sel();
ok(o.asset === orig && !o.inkBase && !o.inkColor && !o.inkWeight, 'back to black, as drawn: the original picture again (nothing lost)');
// photographed on paper: recoloured, its paper does not come along as a block
const photo = await place(true); await p.waitForTimeout(400); await swatch('#1d4ed8'); await until(() => { const { S, V } = window.__pdfstudio; return S.pages[0].objs.find(o => o.id === V.selected)?.inkColor; });
o = await sel(); const ph = await inkStats(o.asset), ph0 = await inkStats(photo);
ok(o.inkColor === '#1d4ed8' && ph0.n > 100000 && ph.n < ph0.n / 10 && ph.opaqueLight === 0, `photographed on paper: recoloured ink only (${ph0.n} opaque px → ${ph.n}), no light block`);
// a stamp: colour from the bar
const st = await p.evaluate(async (v) => { const App = await import(`./js/app.js?v=${v}`), Tools = await import(`./js/tools.js?v=${v}`), { S } = window.__pdfstudio; const e = S.pages[0], o = { id: 'st1', type: 'stamp', rect: [300, 650, 450, 690], rot: 0, label: 'APPROVED', color: '#c0392b', opacity: 1 }; e.objs.push(o); Tools.select(e.key, o.id); App.renderProps?.(); return true; }, v);
await p.waitForTimeout(300); await swatch('#0b6b3a'); await p.waitForTimeout(300);
ok((await sel())?.color === '#0b6b3a', 'a stamp: its colour from the bar');
// saved: the signature as restyled
await p.evaluate(async (v) => { const Tools = await import(`./js/tools.js?v=${v}`); Tools.select(window.__pdfstudio.S.pages[0].key, 'sig1'); }, v);
await swatch('#1d4ed8'); await p.waitForTimeout(800);
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
spawnSync('pdftoppm', ['-r', '60', '-png', '-singlefile', `${OUT}/out.pdf`, `${OUT}/out`]);
const px = spawnSync('python3', ['-c', `from PIL import Image\nim = Image.open('${OUT}/out.png').convert('RGB'); W, H = im.size; k = W / 612\nn = sum(1 for x in range(int(100*k), int(400*k)) for y in range(int((792-600)*k), int((792-500)*k)) if (lambda c: c[2] > 150 and c[0] < 110)(im.getpixel((x, y))))\nprint(n)`], { encoding: 'utf8' }).stdout.trim();
ok(+px > 30, `saved: the signature is blue in the file (${px} blue pixels)`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2466: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
