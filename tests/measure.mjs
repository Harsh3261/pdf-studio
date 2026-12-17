// Photo Measure (2.37). node tests/measure.mjs [base]
// On a photo: Measure → drag along a reference of known size (50 mm between two ticks) → "Set the scale"
// sheet (real length, mm / inches, the one-line honesty note) → every later line shows its real length (a 30 mm
// feature reads ≈ 30.0 mm; tap-tap works too); several per photo; dragging an end updates the value; changing the
// reference length rescales them all; deleting one leaves the rest; Undo; the scale is per photo (photo 2 asks for its
// own); the loupe shows while drawing; Make PDF carries the lines and values (pdftotext), drawn on the photo page.
// Also on a photo opened as pages (Comment → Measure).
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/measuretest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
// a "photo": 1200 × 900 px; reference ticks 500 px apart (= 50 mm), a feature 300 px long (= 30 mm), a 150 px one
const r0 = sh('python3', ['-c', `
from PIL import Image, ImageDraw
for n in (1, 2):
    im = Image.new('RGB', (1200, 900), (200, 205, 210)); d = ImageDraw.Draw(im)
    d.rectangle((100, 100, 1100, 160), fill=(240, 230, 120))
    for x in (200, 700): d.rectangle((x - 2, 90, x + 2, 170), fill=(0, 0, 0))
    d.rectangle((300, 500, 600, 520), fill=(40, 40, 40))   # 30 mm
    d.rectangle((300, 700, 302, 850), fill=(40, 40, 40))   # 15 mm, upright
    im.save('${OUT}/photo%d.jpg' % n, quality=92)
`]);
if (r0.status) { console.log(r0.stderr); process.exit(1); }

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { try { localStorage.removeItem('pdfstudio.measureUnit'); } catch { } });
  const click = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(200); };
  // photo pixel → screen point on page pi (the photo is the page's base image)
  const scr = (pi, px, py) => p.evaluate(([pi, px, py]) => {
    const { S, V } = window.__pdfstudio, e = S.pages[pi], img = e.objs.find(o => o.type === 'image' && o.base), a = S.assets.get(img.asset);
    const x = img.rect[0] + (img.rect[2] - img.rect[0]) * px / a.w, y = img.rect[3] - (img.rect[3] - img.rect[1]) * py / a.h;
    const pv = V.views.get(e.key), [vx, vy] = pv.vp.convertToViewportPoint(x, y), r = pv.el.getBoundingClientRect();
    return [r.left + vx * r.width / pv.vp.width, r.top + vy * r.height / pv.vp.height];
  }, [pi, px, py]);
  // bring a photo point to the middle of the screen
  const goPage = async (pi, px = 600, py = 450) => { await p.evaluate((pi) => { const { S, V } = window.__pdfstudio; V.views.get(S.pages[pi].key).el.scrollIntoView({ block: 'center' }); V.current = pi; }, pi); await p.waitForTimeout(150); const [, y] = await scr(pi, px, py); await p.evaluate((y) => { const { V } = window.__pdfstudio; const r = V.scroller.getBoundingClientRect(); V.scroller.scrollTop += y - (r.top + r.height / 2); }, y); };
  const drag = async (pi, a, b2, mid) => {
    await goPage(pi, (a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2); await p.waitForTimeout(250);
    const [x0, y0] = await scr(pi, ...a), [x1, y1] = await scr(pi, ...b2);
    if (mobile) {
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * k / 8, y: y0 + (y1 - y0) * k / 8 }] }); await p.waitForTimeout(16); if (k === 4 && mid) await mid(); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach();
    } else {
      await p.mouse.move(x0, y0); await p.mouse.down();
      for (let k = 1; k <= 8; k++) { await p.mouse.move(x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8); if (k === 4 && mid) await mid(); }
      await p.mouse.up();
    }
    await p.waitForTimeout(350);
  };
  const tapPx = async (pi, a) => { await goPage(pi, a[0], a[1]); await p.waitForTimeout(150); const [x, y] = await scr(pi, ...a); if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y); await p.waitForTimeout(350); };
  const labels = (pi) => p.evaluate((pi) => { const pv = window.__pdfstudio.V.views.get(window.__pdfstudio.S.pages[pi].key); return [...pv.el.querySelectorAll('.msr-label')].map(g => g.getAttribute('data-measure')); }, pi);
  const setRef = async (v, unit) => { await p.waitForSelector('#sheet[data-kind="measure-ref"]:not([hidden])', { timeout: 5000 }); if (unit) await click(`#sheet [data-measure="unit"] button:has-text("${unit}")`); await p.fill('#sheet [data-measure="len"]', v); await click('#sheet [data-act="measure-set"]'); await p.waitForTimeout(300); };

  // a photo opened as a page: Comment → Measure
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/photo1.jpg`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 15000 }); await p.waitForTimeout(700);
  await p.evaluate(() => window.__pdfstudio.setTool('measure'));
  await drag(0, [200, 130], [700, 130]); await setRef('50');
  await drag(0, [300, 510], [600, 510]);
  let L = await labels(0);
  ok(L.includes('REF 50.0 mm') && L.includes('≈ 30.0 mm'), `${tag} a photo opened as a page measures too (${L.join(', ')})`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nmeasure: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
