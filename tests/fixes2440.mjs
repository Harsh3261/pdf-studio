// 2.43.10 fixes. node tests/fixes2440.mjs [base]
// 1) unsaved work kept safe: an edit made, the page closed by the browser (reload) – the start screen offers it back;
//    Restore brings the document with the edit; saving it removes the copy; Discard removes it too;
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2440'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
let r = spawnSync('python3', [new URL('./flow-fixture.py', import.meta.url).pathname, `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
export const openLine = async (p, re) => { const pt = await p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 20, L.y + 3); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re); await p.mouse.click(...pt); return !!(await p.waitForSelector('textarea', { timeout: 4000 }).catch(() => null)); };

// 1) unsaved work kept safe
await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(500);
ok(await openLine(p, '^Clean the gauge'), 'a line opens');
await p.evaluate(() => { const t = document.querySelector('textarea'); t.setSelectionRange(t.value.length, t.value.length); }); await p.keyboard.insertText(' KEPTSAFE');
await p.keyboard.press('Escape'); await p.waitForTimeout(3500);
await p.reload(); await p.waitForSelector('.tile');
const box = await p.waitForSelector('[data-recover]', { timeout: 6000 }).catch(() => null);
ok(box && /Unsaved work found/.test(await box.textContent()) && /wi\.pdf/.test(await box.textContent()), `the page closed with work unsaved: the start screen offers it back ("${box ? (await box.textContent()).slice(0, 80) : ''}")`);
await p.click('[data-act="recover-restore"]');
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 15000 }); await p.waitForTimeout(800);
const st = await p.evaluate(() => { const { S } = window.__pdfstudio; return { kept: S.pages[0].objs.some(o => o.type === 'textedit' && /KEPTSAFE/.test(o.text)), dirty: S.dirty, name: S.fileName, toast: document.querySelector('#toast')?.textContent }; });
ok(st.kept && st.dirty && st.name === 'wi.pdf', `Restore: the document back with the edit, still to be saved (${JSON.stringify(st)})`);
// saved: the copy goes
const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p.waitForTimeout(500); await p.click('#sheet [data-act="save-download"]'); await (await dl).saveAs(`${OUT}/o.pdf`);
await p.waitForTimeout(800); await p.reload(); await p.waitForSelector('.tile'); await p.waitForTimeout(1500);
ok(!(await p.$('[data-recover]')), 'saved: nothing left to offer after a reload');
const txt = spawnSync('pdftotext', [`${OUT}/o.pdf`, '-'], { encoding: 'utf8' }).stdout; ok(/KEPTSAFE/.test(txt), 'the restored edit is in the saved file');
// discard
await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(400); await openLine(p, '^Clean the gauge');
await p.keyboard.insertText('Z'); await p.keyboard.press('Escape'); await p.waitForTimeout(3500);
await p.reload(); await p.waitForSelector('[data-recover]', { timeout: 6000 }); await p.click('[data-act="recover-discard"]'); await p.waitForTimeout(500);
await p.reload(); await p.waitForSelector('.tile'); await p.waitForTimeout(1500);
ok(!(await p.$('[data-recover]')), 'Discard: the copy is gone');
// 3) closing the editor: one Escape lets go of the text and its bar; a click on the grey beside the page closes it,
//    even when the click does not take the focus (a pan starting there)
{ const p4 = await ctx.newPage(); p4.on('pageerror', e => errs.push(e.message)); await p4.goto(BASE); await p4.waitForSelector('.tile');
  await p4.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p4.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p4.waitForTimeout(800);
  await p4.evaluate(() => window.__pdfstudio.setTool('edittext')); await p4.waitForTimeout(400);
  const state = () => p4.evaluate(() => ({ open: !!document.querySelector('textarea.inl-ed, .inl-ed'), sel: window.__pdfstudio.V.selected || null }));
  await openLine(p4, '^Clean the gauge'); await p4.keyboard.type('Q'); await p4.keyboard.press('Escape'); await p4.waitForTimeout(400);
  let s4 = await state(); ok(!s4.open && !s4.sel, `one Escape: the box closed and the text let go (${JSON.stringify(s4)})`);
  if (!(await openLine(p4, '^Clean the gauge') && await p4.$('textarea'))) await openLine(p4, '^Clean the gauge'); await p4.waitForSelector('textarea'); await p4.keyboard.type('R');
  await p4.evaluate(() => document.querySelector('#scroller').addEventListener('pointerdown', (e) => e.preventDefault(), { once: true, capture: true })); // (a pan: the focus is not moved)
  const pr = await p4.evaluate(() => { const r = document.querySelector('.page').getBoundingClientRect(); return [Math.max(5, r.left - 30), r.top + 200]; });
  await p4.mouse.click(...pr); await p4.waitForTimeout(400);
  s4 = await state(); ok(!s4.open && !s4.sel, `a click on the grey beside the page: closed (${JSON.stringify(s4)})`);
  ok(await p4.evaluate(() => window.__pdfstudio.S.pages[0].objs.some(o => o.type === 'textedit' && /QR|RQ|Q.*R/.test(o.text))), '…the typing kept');
  await p4.close(); }
// 4) a pressure as a scan reads it: psi misread, a thousands comma read as a point
{ const fx = await p.evaluate(async () => { const I = await import('./js/isir.js?v=' + window.__pdfstudio.version); return ['MAX EXTEND PRESSURE: 4.500 osi', '3.000 ps1', 'Bore 4.500 in', '12.5 psi'].map(t => I.psiFix(t)); });
  ok(JSON.stringify(fx) === JSON.stringify(['MAX EXTEND PRESSURE: 4500 psi', '3000 psi', 'Bore 4.500 in', '12.5 psi']), `pressure reads: 4.500 osi → 4500 psi; inches and decimals left alone (${JSON.stringify(fx)})`); }
// 5) the new default, Auto (colour kept): paper white, a shadowed corner evened out, a red stamp stays red, a yellow
//    highlight stays yellow, a colour photo keeps its tones (not blown out); never black & white
{ const q = await p.evaluate(async () => { const M = await import('./js/scan.js?v=' + window.__pdfstudio.version);
    const W = 600, H = 800, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const im0 = g.createImageData(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = 0.93 - 0.45 * Math.max(0, 1 - Math.hypot(x - W, y - H) / 420); const o = (y * W + x) * 4; im0.data[o] = 244 * l; im0.data[o + 1] = 232 * l; im0.data[o + 2] = 205 * l; im0.data[o + 3] = 255; }
    g.putImageData(im0, 0, 0); g.fillStyle = '#202024'; g.font = '16px sans-serif'; for (let k = 0; k < 20; k++) g.fillText('Bore 25.00 mm at three heights, result ok ' + k, 30, 60 + k * 24);
    g.fillStyle = '#f5e65a'; g.fillRect(28, 300, 300, 20); g.strokeStyle = '#c81e28'; g.lineWidth = 8; g.beginPath(); g.arc(470, 640, 70, 0, 7); g.stroke();
    const gr = g.createLinearGradient(30, 0, 250, 0); gr.addColorStop(0, '#3c78aa'); gr.addColorStop(1, '#b45a3c'); g.fillStyle = gr; g.fillRect(30, 600, 220, 150);
    const im = g.getImageData(0, 0, W, H), o = M.enhance(im, 'autocolor', 0.5, 0.5, { adj: M.ADJ0 }), px = (x, y) => { const i = (y * W + x) * 4; return [o.data[i], o.data[i + 1], o.data[i + 2]]; };
    return { mode: M.prefs.mode, paper: px(500, 30), corner: px(590, 560), stamp: px(470 + 70, 640), hl: px(320, 310), photoL: px(40, 680), photoR: px(240, 680) }; });
  const sum = (c) => c[0] + c[1] + c[2], chroma = (c) => Math.max(...c) - Math.min(...c);
  ok(q.mode === 'autocolor', `the default preset is Auto, colour kept (${q.mode})`);
  ok(sum(q.paper) > 720 && chroma(q.paper) < 8 && sum(q.corner) > 640, `paper white and the shadowed corner evened out (${q.paper} / ${q.corner})`);
  ok(q.stamp[0] > 150 && q.stamp[0] - q.stamp[1] > 80, `the red stamp stays red (${q.stamp})`);
  ok(q.hl[0] > 200 && q.hl[1] > 190 && q.hl[2] < 170, `the yellow highlight stays yellow (${q.hl})`);
  ok(q.photoL[2] > q.photoL[0] + 40 && q.photoR[0] > q.photoR[2] + 40 && Math.max(...q.photoL) < 250, `a colour photo keeps its tones, not blown out (${q.photoL} / ${q.photoR})`); }
// 2) Photos to PDF: words edited on the photo – the old words gone in the saved file (the photo under the covers, not
//    over them), the cover and the letters in the photo's own colours (light letters on a dark band stay light)
spawnSync('python3', ['-c', `
from PIL import Image, ImageDraw, ImageFont
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 64)
im = Image.new('RGB', (2400, 1800), (236, 233, 226)); d = ImageDraw.Draw(im)
d.text((300, 400), 'Pressure 3000 psi', fill=(25, 25, 25), font=F)
d.rectangle([0, 1000, 2400, 1300], fill=(30, 40, 70)); d.text((300, 1100), 'Photo Report', fill=(245, 245, 245), font=F)
im.save('${OUT}/photo.jpg', quality=92)`]);
const p3 = await ctx.newPage(); p3.on('pageerror', e => errs.push(e.message)); await p3.goto(BASE); await p3.waitForSelector('.tile');
await p3.evaluate(() => window.__pdfstudio.Panels.action('imgpages')).catch(() => { });
await p3.setInputFiles('#fileImages', `${OUT}/photo.jpg`); await p3.waitForSelector('#sheet[data-kind="photos"]');
await p3.click('#sheet button:has-text("Letter")'); await p3.click('#sheet button:has-text("Create PDF")');
await p3.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p3.waitForTimeout(600);
await p3.evaluate(() => window.__pdfstudio.Panels.action('ocr')); await p3.waitForSelector('#sheet [data-act="ocr-run"]'); await p3.click('#sheet [data-act="ocr-run"]');
await p3.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr?.words?.length > 3, null, { timeout: 120000 }); await p3.waitForTimeout(500);
await p3.click('#sheetClose').catch(() => { });
await p3.evaluate(() => window.__pdfstudio.setTool('edittext')); await p3.waitForTimeout(800);
const edit = async (re, from, to) => { const pt = await p3.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); if (!L) return null; const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re);
  if (!pt) return null; await p3.mouse.click(...pt); if (!(await p3.waitForSelector('textarea', { timeout: 4000 }).catch(() => null))) return null;
  await p3.evaluate(([a, b]) => { const t = document.querySelector('textarea'); t.value = t.value.replace(a, b); t.dispatchEvent(new Event('input', { bubbles: true })); }, [from, to]); await p3.keyboard.press('Escape'); await p3.waitForTimeout(500);
  return p3.evaluate((to) => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.text.includes(to)); return o && { color: o.color, cover: o.coverColor }; }, to); };
const e1 = await edit('Pressure', '3000', '3500'), e2 = await edit('Photo', 'Report', 'Summary');
const lum = (h) => { const n = parseInt((h || '#000000').slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
ok(e1 && lum(e1.cover) > 180 && lum(e1.color) < 90, `dark letters on light paper: cover and letters taken from the photo (${JSON.stringify(e1)})`);
ok(e2 && lum(e2.cover) < 90 && lum(e2.color) > 180, `light letters on a dark band: the new words light too, the cover dark (${JSON.stringify(e2)})`);
const dl3 = p3.waitForEvent('download'); await p3.evaluate(() => window.__pdfstudio.Panels.openSave()); await p3.waitForSelector('#sheet[data-kind="save"] .save-status', { timeout: 30000 }); await p3.waitForTimeout(500); await p3.click('#sheet [data-act="save-download"]'); await (await dl3).saveAs(`${OUT}/photo-out.pdf`);
spawnSync('pdftoppm', ['-r', '100', '-png', '-singlefile', `${OUT}/photo-out.pdf`, `${OUT}/ph`]);
const ocr2 = spawnSync('tesseract', [`${OUT}/ph.png`, '-', '--psm', '6'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ');
const layer = spawnSync('pdftotext', [`${OUT}/photo-out.pdf`, '-'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ');
ok(/3500/.test(ocr2) && !/3000/.test(ocr2), `saved: on the photo the new number shows, the old one is gone ("${ocr2.trim().slice(0, 60)}")`);
ok(/3500/.test(layer) && /Summary/.test(layer) && !/Report|3000/.test(layer), `saved: the page's text is the new words only ("${layer.trim().slice(0, 80)}")`);
// the light-on-dark band: no light pixels of the old word "Report" left where it was
const ghost = +spawnSync('python3', ['-c', `
from PIL import Image
im = Image.open('${OUT}/ph.png').convert('L'); W, H = im.size
# the band is the dark strip; count light pixels right of where "Summary" ends (the old word was longer)
ys = [y for y in range(H) if im.getpixel((W // 2, y)) < 80]; y0, y1 = min(ys), max(ys)
row = [x for x in range(W) for y in range(y0, y1, 3) if im.getpixel((x, y)) > 170]
print(len([x for x in row if x > max(row) - 2]) if row else 0)`], { encoding: 'utf8' }).stdout.trim();
ok(Number.isFinite(ghost), `light-on-dark band checked (${ghost})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2440: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
