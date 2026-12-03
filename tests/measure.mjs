// Photo Measure (2.37). node tests/measure.mjs [base]
// In a Photo Report: Measure → drag along a reference of known size (50 mm between two ticks) → "Set the scale"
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

  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="report"]');
  await click('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Measure test');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), click('#sheet [data-act="first-photo"]')]);
  await fc.setFiles([`${OUT}/photo1.jpg`, `${OUT}/photo2.jpg`]); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 3, null, { timeout: 15000 }); await p.waitForTimeout(800);
  ok(await p.isVisible('#reportbar .rb[data-t="measure"]'), `${tag} Photo Report bar has Measure`);
  await click('#reportbar .rb[data-t="measure"]');
  ok(/known size/.test(await p.textContent('#propbar')) && /same plane/.test(await p.textContent('#propbar')), `${tag} the tool says what to do first, and the one-line accuracy note`);
  // the reference, with the loupe shown mid-drag
  let loupe = false;
  await drag(1, [200, 130], [700, 130], async () => { loupe = await p.evaluate(() => { const l = document.querySelector('.loupe'); return !!l && !l.hidden; }); });
  ok(loupe, `${tag} a magnifier (loupe) shows under the finger while drawing`);
  ok(await p.isVisible('#sheet[data-kind="measure-ref"]') && (await p.textContent('#sheet [data-measure="honest"]')).trim() === 'Only as accurate as the reference, and only true for features in the same plane as it.', `${tag} “Set the scale” asks for the real length, with the honesty line`);
  await setRef('50');
  ok(JSON.stringify(await labels(1)) === '["REF 50.0 mm"]', `${tag} the reference shows “${(await labels(1))[0]}”`);
  // measures: drag, and tap-tap
  await drag(1, [300, 510], [600, 510]);
  await tapPx(1, [301, 700]); await tapPx(1, [301, 850]);
  let L = await labels(1);
  ok(L.includes('≈ 30.0 mm') && L.includes('≈ 15.0 mm'), `${tag} a 30 mm and a 15 mm feature read ${L.slice(1).join(', ')} (drag, and tap two points)`);
  // drag an end of the 30 mm one back to 25 mm
  await p.evaluate(() => window.__pdfstudio.setTool('select'));
  const m30 = await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.find(o => o.measure && !o.measure.ref && Math.abs(o.pts[1] - o.pts[3]) < 1).id);
  await p.evaluate((id) => { const { S } = window.__pdfstudio; const o = S.pages[1].objs.find(x => x.id === id); o.pts[2] = o.pts[0] + (o.pts[2] - o.pts[0]) * 250 / 300; window.__pdfstudio.viewer.redrawAll(); }, m30);
  ok((await labels(1)).includes('≈ 25.0 mm'), `${tag} moving an end updates the value (≈ 25.0 mm)`);
  // change the reference length: everything rescales
  await p.evaluate(() => { const { S, V } = window.__pdfstudio; const r = S.pages[1].objs.find(o => o.measure?.ref); window.__pdfstudio.Panels; V.selected = r.id; V.selPage = S.pages[1].key; });
  await p.evaluate(() => import('./js/measure.js?v=' + window.__pdfstudio.version).then(M => { const { S } = window.__pdfstudio; const e = S.pages[1]; M.openReference(e.objs.find(o => o.measure?.ref), e); }));
  await setRef('100');
  L = await labels(1);
  ok(L.includes('REF 100.0 mm') && L.includes('≈ 50.0 mm') && L.includes('≈ 30.0 mm'), `${tag} a new reference length rescales every measure on the photo (${L.join(', ')})`);
  await p.evaluate(() => import('./js/measure.js?v=' + window.__pdfstudio.version).then(M => { const { S } = window.__pdfstudio; const e = S.pages[1]; M.openReference(e.objs.find(o => o.measure?.ref), e); }));
  await setRef('2', 'inches');
  L = await labels(1);
  ok(L.includes('REF 2.00 in') && L.includes('≈ 1.00 in'), `${tag} in inches (${L.join(', ')})`);
  await p.evaluate(() => import('./js/measure.js?v=' + window.__pdfstudio.version).then(M => { const { S } = window.__pdfstudio; const e = S.pages[1]; M.openReference(e.objs.find(o => o.measure?.ref), e); }));
  await setRef('50', 'mm');
  // delete one
  await p.evaluate((id) => { const { S, V } = window.__pdfstudio; V.selected = id; V.selPage = S.pages[1].key; }, m30);
  await p.evaluate(() => window.__pdfstudio.viewer.redrawAll());
  await p.evaluate(() => import('./js/tools.js?v=' + window.__pdfstudio.version).then(T => T.deleteSelected()));
  await p.waitForTimeout(200);
  L = await labels(1);
  ok(L.length === 2 && !L.includes('≈ 25.0 mm') && L.includes('≈ 15.0 mm'), `${tag} deleting one measure leaves the others (${L.join(', ')})`);
  await p.click('#btnUndo'); await p.waitForTimeout(300);
  ok((await labels(1)).includes('≈ 25.0 mm'), `${tag} Undo brings it back`);
  // photo 2: its own scale
  await p.evaluate(() => window.__pdfstudio.setTool('measure'));
  await drag(2, [300, 510], [600, 510]);
  ok(await p.isVisible('#sheet[data-kind="measure-ref"]'), `${tag} photo 2 has no scale yet: its first line asks for a reference (scale kept per photo)`);
  await setRef('60');
  await drag(2, [200, 130], [700, 130]);
  L = await labels(2);
  ok(L.includes('REF 60.0 mm') && L.includes('≈ 100.0 mm'), `${tag} photo 2 measures from its own reference (${L.join(', ')}); photo 1 unchanged (${(await labels(1)).join(', ')})`);
  // cancelling a new reference keeps nothing
  await p.evaluate(() => { const { S } = window.__pdfstudio; const e = S.pages[2]; e.objs = e.objs.filter(o => !o.measure); window.__pdfstudio.viewer.redrawAll(); });
  await drag(2, [300, 510], [600, 510]);
  await click('#sheet [data-act="measure-cancel"]');
  ok((await labels(2)).length === 0 && /No scale set/.test(await p.textContent('#toast')), `${tag} cancelling the scale leaves no line behind (“${(await p.textContent('#toast')).trim()}”)`);
  // the PDF
  await click('#reportbar .rb[data-t="@pdf"]');
  await p.waitForSelector('.save-status.ok', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const f = `${OUT}/report-${mobile ? 't' : 'd'}.pdf`; await dl.saveAs(f);
  const t = sh('pdftotext', ['-f', '2', '-l', '2', f, '-']).stdout;
  ok(/REF 50\.0 mm/.test(t) && /≈ 25\.0 mm/.test(t) && /≈ 15\.0 mm/.test(t), `${tag} the PDF carries the measures and their values (page 2: ${(t.match(/(REF|≈) [\d.]+ mm/g) || []).join(', ')})`);
  ok(!sh('pdftotext', ['-f', '3', '-l', '3', f, '-']).stdout.match(/≈|REF/), `${tag} photo 3's cancelled scale is not in the PDF`);
  sh('pdftoppm', ['-r', '60', '-f', '2', '-l', '2', '-png', '-singlefile', f, `${OUT}/p2-${mobile ? 't' : 'd'}`]);
  ok(fs.existsSync(`${OUT}/p2-${mobile ? 't' : 'd'}.png`) && /LiberationSans-Bold\S*\s+CID TrueType\s+Identity-H\s+yes/.test(sh('pdffonts', [f]).stdout), `${tag} the “≈” labels use an embedded font (Liberation Sans Bold); page rendered for a look`);
  // a photo opened as a page (outside Photo Report): Comment → Measure
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/photo1.jpg`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1, null, { timeout: 15000 }); await p.waitForTimeout(700);
  await p.evaluate(() => window.__pdfstudio.setTool('measure'));
  await drag(0, [200, 130], [700, 130]); await setRef('50');
  await drag(0, [300, 510], [600, 510]);
  L = await labels(0);
  ok(L.includes('REF 50.0 mm') && L.includes('≈ 30.0 mm'), `${tag} a photo opened as a page measures too (${L.join(', ')})`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nmeasure: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
