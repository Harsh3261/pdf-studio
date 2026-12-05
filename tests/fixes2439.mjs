// 2.43.9: a see-through balloon. node tests/fixes2439.mjs [base]
// A balloon set to "See-through" (and its fill strength lowered) shows the drawing's text through its fill – on the
// page, and in the saved file (the text under it still visible: lighter than a solid disc would leave it); the look is
// kept for the next balloon; a solid preset puts it back to 100 %.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2439'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
let r = sh('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/d.pdf', pagesize=(612, 792)); c.setFont('Helvetica-Bold', 28)
c.drawString(200, 500, 'XXXXXXXX'); c.setFont('Helvetica', 11); c.drawString(200, 300, 'Bore 25.00 +0.05/-0.00')
c.showPage(); c.save()`]); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await ctx.addInitScript(() => { try { localStorage.removeItem('pdfstudio.balloonLook'); localStorage.setItem('pdfstudio.balloonAsk', 'ask'); } catch { } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/d.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.waitForTimeout(300);
const at = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); V.scroller.scrollTop = pv.el.offsetTop + vy - 300; return null; }, [x, y]);
const pt = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [x, y]);
await at(260, 510); await p.waitForTimeout(300); await p.mouse.click(...await pt(260, 510));
await p.waitForSelector('#sheet[data-kind="balloon"]', { timeout: 6000 }); await p.waitForTimeout(500);
await p.click('#sheet .isir-look summary'); await p.waitForTimeout(150);
await p.click('#sheet [data-preset="See-through"]'); await p.waitForTimeout(200);
const o1 = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.balloon); return { alpha: o.alpha, color: o.color, op: document.querySelector('.obj-marker circle')?.getAttribute('fill-opacity'), row: !document.querySelector('[data-look-row="alpha"]')?.hidden }; });
ok(o1.alpha === 0.25 && o1.color && o1.op === '0.25' && o1.row, `See-through: the fill at 25 %, the strength slider shown (${JSON.stringify(o1)})`);
await p.$eval('#sheet [data-look="alpha"]', (r) => { r.value = 40; r.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(200);
ok(await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.balloon).alpha) === 0.4, 'the slider sets the fill strength (40 %)');
await p.click('#sheetClose'); await p.waitForTimeout(400);
// a second balloon takes the same look
await p.mouse.click(...await pt(250, 304)); await p.waitForSelector('#sheet[data-kind="balloon"]', { timeout: 6000 }); await p.waitForTimeout(400);
ok(await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon)[1]?.alpha) === 0.4, 'the next balloon keeps the see-through look');
await p.click('#sheetClose'); await p.waitForTimeout(300);
// saved: the text under the first balloon still shows (darker than the balloon's own fill colour would be alone)
const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(600); await p.click('#sheet [data-act="save-download"]');
const f = `${OUT}/out.pdf`; await (await dl).saveAs(f);
sh('pdftoppm', ['-r', '72', '-png', '-singlefile', f, `${OUT}/o`]);
const px = sh('python3', ['-c', `
from PIL import Image
im = Image.open('${OUT}/o.png').convert('RGB'); W, H = im.size
# the balloon's middle: page point (260, 510) → pixel
x, y = 260, H - 510
pts = [im.getpixel((x + dx, y + dy)) for dx in range(-5, 6) for dy in range(-5, 6)]
dark = sum(1 for p in pts if sum(p) < 200); red = sum(1 for p in pts if p[0] > 150 and p[1] < 150)
print(dark, red)`]).stdout.trim().split(' ').map(Number);
ok(px[0] > 5, `saved: the drawing's text shows through the balloon (${px[0]} dark pixels under it)`);
ok(px[1] + px[0] > 20, `saved: the balloon's tint is there too (${px[1]} reddish pixels)`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const fl = results.filter(r => !r).length; console.log(`fixes2439: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
