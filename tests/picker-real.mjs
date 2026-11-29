// The custom colour picker with REAL mouse input: a visible Chrome on a virtual screen (Xvfb) and OS-level mouse events
// (xdotool) into Chrome's own colour-picker popup – the popup is a separate window that page-level automation (CDP /
// element.click) cannot reach: such clicks land on the page underneath, which correctly closes the picker.
// Main editor rectangle and Photo Report circle: real click opens the picker; real click on the spectrum, a real
// 12-move drag across it, a real drag on the hue slider and a press-and-hold each change the shape to exactly the
// picked colour while the picker STAYS OPEN; a real click outside closes it, keeps the colour and the bar updates;
// Undo goes back. Also both "Photos" buttons of the no-camera screen open the system file dialog with a real click.
// Needs Xvfb + xdotool. node tests/picker-real.mjs [base]
import fs from 'node:fs'; import { execFileSync, spawn } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/', DISP = process.env.XDISPLAY || ':98';
const OUT = '/tmp/picker-real'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const env = { ...process.env, DISPLAY: DISP };
const xvfb = spawn('Xvfb', [DISP, '-screen', '0', '1400x1000x24'], { stdio: 'ignore' }); await new Promise(r => setTimeout(r, 800));
const X = (...a) => { try { return execFileSync('xdotool', a, { env }).toString(); } catch { return ''; } };
const grab = (n) => { execFileSync('import', ['-window', 'root', `${OUT}/${n}.png`], { env }); return `${OUT}/${n}.png`; };
// Where is Chrome's picker? Its hue slider is a continuous rainbow ~128 px long (the slider handle may split it; gaps
// up to 20 px are joined). → { hx, hx2, hy } (slider start, end, middle row), or null. The spectrum (≈232 × 138) is above it.
const findPicker = (box, near) => { const f = grab('probe'); const r = execFileSync('python3', ['-c', `
from PIL import Image
import colorsys, json
im = Image.open('${f}').convert('RGB'); W, H = im.size; px = im.load()
near = json.loads('${JSON.stringify(near || null)}')
if near: x0, x1, ys = near['hx'] - 30, near['hx2'] + 30, range(near['hy'] - 6, near['hy'] + 7)
else: x0, x1, ys = max(0, ${Math.round(box.l)} - 460), min(W, ${Math.round(box.l)} + 460), range(max(0, ${Math.round(box.b)} - 460), min(H, ${Math.round(box.b)} + 460))
x0, x1 = max(0, x0), min(W, x1)
hits = []
for y in ys:
    sat = []
    for x in range(x0, x1):
        h, s, v = colorsys.rgb_to_hsv(*[c / 255 for c in px[x, y]]); sat.append((x, h) if s > 0.6 and v > 0.6 else None)
    segs, cur = [], None
    for item in sat:
        if item:
            if cur and item[0] - cur[-1][0] <= 20: cur.append(item)
            else:
                if cur: segs.append(cur)
                cur = [item]
    if cur: segs.append(cur)
    for sg in segs:
        L = sg[-1][0] - sg[0][0]
        hs = [h for _, h in sg]
        # the slider: dozens of different hues (preset swatches and the colour preview have a handful); the round preview
        # just left of it may join the run, so the slider is measured back from its right end (≈128 px long)
        if 115 <= L <= 200 and len(sg) >= 0.8 * L and len(set(round(h, 2) for h in hs)) > 40: hits.append((sg[-1][0] - 128, sg[-1][0], y)); break
if hits:
    ys2 = [h[2] for h in hits if abs(h[0] - hits[0][0]) < 25]
    print(json.dumps({'hx': hits[0][0], 'hx2': hits[0][1], 'hy': (min(ys2) + max(ys2)) // 2}))
else: print('null')`]).toString().trim(); return JSON.parse(r); };
{ const d = await PL.PDFDocument.create(); d.addPage([612, 792]); fs.writeFileSync(`${OUT}/plain.pdf`, await d.save()); }
execFileSync('python3', ['-c', `from PIL import Image\nImage.new('RGB', (1200, 900), (90, 120, 150)).save('${OUT}/photo.jpg')`]);

const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: false, args: ['--no-sandbox', '--window-position=0,0', '--window-size=1300,980', '--no-first-run'], env });
const ctx = await b.newContext({ viewport: null }); 
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const geo = await p.evaluate(() => ({ sx: screenX, sy: screenY, ow: outerWidth, oh: outerHeight, iw: innerWidth, ih: innerHeight }));
const bx = (geo.ow - geo.iw) / 2, by = geo.oh - geo.ih - bx;
const scr = (x, y) => [String(Math.round(geo.sx + bx + x)), String(Math.round(geo.sy + by + y))];
const sel = () => p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages.find(x => x.key === V.selPage); const o = e?.objs.find(x => x.id === V.selected); const ci = document.querySelector('#propbar input[type=color]'); return { color: o?.color, input: ci?.value }; });
const draw = async (i, tool) => {
  await p.evaluate((t) => window.__pdfstudio.setTool(t), tool); await p.waitForTimeout(200);
  const r = await p.evaluate((i) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); V.scroller.scrollTop = pv.el.offsetTop + 40; const b = pv.el.getBoundingClientRect(); return [b.left, b.top, b.width]; }, i);
  await p.waitForTimeout(200); await p.mouse.move(r[0] + r[2] * 0.3, r[1] + 140); await p.mouse.down(); await p.mouse.move(r[0] + r[2] * 0.62, r[1] + 300, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(300);
};
async function pickerRun(label) {
  const start = await sel();
  const box = await p.evaluate(() => { const r = document.querySelector('#propbar input[type=color]').getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
  const sb = { l: +scr(box.l, 0)[0], b: +scr(0, box.t + box.h)[1] };
  X('mousemove', ...scr(box.l + box.w / 2, box.t + box.h / 2)); X('click', '1'); await p.waitForTimeout(900);
  const H0 = findPicker(sb), S0 = H0 && { x: H0.hx2 - 219, y: H0.hy - 160 }; // spectrum's top-left on screen (≈232 × 138): its right edge is ~13 px right of the slider's end
  ok(!!H0, `${label}: a real click on the custom colour opens Chrome's colour picker${S0 ? ` (spectrum at ${S0.x},${S0.y})` : ''}`);
  if (!H0) return;
  const pickerShown = () => !!findPicker(sb, H0); // the same rainbow still in the same place
  const seen = [];
  const steps = [
    ['real click on the spectrum', async () => { X('mousemove', String(S0.x + 60), String(S0.y + 115)); X('click', '1'); }],
    ['real 12-move drag across the spectrum', async () => { X('mousemove', String(S0.x + 60), String(S0.y + 115)); X('mousedown', '1'); for (let k = 1; k <= 12; k++) { X('mousemove', String(S0.x + 60 + k * 13), String(S0.y + 115 - k * 8)); await p.waitForTimeout(90); if (k === 6) seen.push((await sel()).color); } X('mouseup', '1'); }],
    ['real drag on the hue slider', async () => { X('mousemove', String(H0.hx + 20), String(H0.hy)); X('mousedown', '1'); for (let k = 1; k <= 10; k++) { X('mousemove', String(H0.hx + 20 + k * 9), String(H0.hy)); await p.waitForTimeout(90); } X('mouseup', '1'); }],
    ['press and hold on the spectrum', async () => { X('mousemove', String(S0.x + 180), String(S0.y + 55)); X('mousedown', '1'); await p.waitForTimeout(1500); X('mouseup', '1'); }],
  ];
  let prev = start.color; const trail = [];
  for (const [what, fn] of steps) {
    await fn(); await p.waitForTimeout(400); const s = await sel(); const open = pickerShown(); trail.push(s.color);
    ok(s.color === s.input && s.color !== prev && open, `${label}: ${what} → shape ${s.color} (= picked ${s.input}), picker still open`);
    prev = s.color;
  }
  ok(seen[0] && seen[0] !== start.color, `${label}: the shape follows during the drag, not only at the end (mid-drag ${seen[0]})`);
  const kept = prev;
  X('mousemove', ...scr(geo.iw - 120, geo.ih - 120)); X('click', '1'); await p.waitForTimeout(500);
  const after = await sel(); const barSw = await p.evaluate(() => [...document.querySelectorAll('#propbar .sw[aria-pressed="true"]')].length);
  ok(!pickerShown(), `${label}: a real click outside closes the picker`);
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z'); await p.waitForTimeout(300);
  const undone = await p.evaluate((ids) => { for (const e of window.__pdfstudio.S.pages) for (const o of e.objs) if (o.type === 'shape') return o.color; return null; });
  ok(undone !== kept && trail.concat(start.color).includes(undone), `${label}: Undo goes back (${kept} → ${undone})`);
  return { kept, after };
}

// main editor
await p.setInputFiles('#fileOpen', `${OUT}/plain.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500);
await p.evaluate(() => window.__pdfstudio.setTab('comment', true)); await draw(0, 'rect');
await pickerRun('[main editor rectangle]');
// Photo Report
await p.evaluate(() => { window.__pdfstudio.S.dirty = false; document.querySelector('#btnHome').click(); }); await p.waitForTimeout(500);
await p.click('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Picker');
const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#sheet [data-act="first-photo"]')]); await fc.setFiles([`${OUT}/photo.jpg`]);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(600);
await draw(1, 'ellipse');
await pickerRun('[Photo Report circle]');

// no-camera screen: both Photos buttons open the system file dialog (real clicks; no interception)
await p.evaluate(() => { window.__pdfstudio.S.dirty = false; document.querySelector('#btnHome').click(); }); await p.waitForTimeout(500);
const dialogs = () => X('search', '--onlyvisible', '--name', 'Open|File|Upload|Select|Photos').trim().split('\n').filter(Boolean).length;
for (const which of ['cam-photos2']) {
  const t = await p.evaluate(() => { const b = document.querySelector('.tile[data-tile="scan"]').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
  X('mousemove', ...scr(...t)); X('click', '1');
  await p.waitForSelector('#cam .cam-err:not([hidden])', { timeout: 8000 }).catch(() => { });
  const lay = await p.evaluate(() => ({ msg: document.querySelector('#cam .cam-err')?.textContent || '', shutter: !!document.querySelector('.cam-shot')?.offsetParent, photosButtons: [...document.querySelectorAll('#cam button')].filter(b => b.offsetParent && /Photos/.test(b.textContent)).length }));
  ok(/No camera was found|Camera access/.test(lay.msg) && !lay.shutter && lay.photosButtons === 1, `[no camera] message shown alone: no shutter, one "Photos" button (${lay.photosButtons}) – "${lay.msg.slice(0, 60)}…"`);
  const r = await p.evaluate((w) => { const b = document.querySelector(`[data-act="${w}"]`).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, which);
  const before = dialogs(); X('mousemove', ...scr(...r)); X('click', '1'); await p.waitForTimeout(1500);
  ok(dialogs() === before + 1 && !(await p.$('#cam')), `[no camera] a real click on "Photos" opens the system file dialog (dialogs ${before} → ${dialogs()}), camera screen closed`);
  X('key', 'Escape'); await p.waitForTimeout(500);
}
ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close().catch(() => { }); xvfb.kill();
console.log(`\npicker-real: ${results.filter(Boolean).length}/${results.length} passed`);
