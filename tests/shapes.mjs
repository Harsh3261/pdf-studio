// Shapes are outlines: circles and rectangles never start filled — in the main editor and in Photo Report — even if an
// older version had stored a fill; the photo shows through the middle (screen pixels) and the saved annotations carry no
// interior colour. A fill picked for the tool lasts the session only (never saved). Desktop + phone touch.
import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const PH = process.env.PHOTO1 || 'icons/icon-512.png';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  // an older version stored a white fill for shapes
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pdfstudio.props', JSON.stringify({ shape: { color: '#e5383b', fill: '#ffffff', width: 2, opacity: 1 } })); sessionStorage.setItem('seeded', '1'); } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  await p.goto(BASE); await p.waitForSelector('.tile');
  const at = (pi, fx, fy) => p.evaluate(([pi, fx, fy]) => { const { S, V } = window.__pdfstudio; const e = S.pages[pi], pv = V.views.get(e.key); const im = e.objs.find(o => o.base) || { rect: [0, 0, e.blank.w, e.blank.h] }; const r0 = im.rect; const [vx, vy] = pv.vp.convertToViewportPoint(r0[0] + (r0[2] - r0[0]) * fx, r0[3] - (r0[3] - r0[1]) * fy); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [pi, fx, fy]);
  const scrollTo = (pi) => p.evaluate((pi) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); V.scroller.scrollTop = pv.el.offsetTop + pv.el.offsetHeight * 0.3 - V.scroller.clientHeight / 2; }, pi);
  const drag = async (a, c) => {
    if (mobile) { const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [a]); for (let i = 1; i <= 10; i++) await t('touchMove', [[a[0] + (c[0] - a[0]) * i / 10, a[1] + (c[1] - a[1]) * i / 10]]); await t('touchEnd', []); }
    else { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...c, { steps: 10 }); await p.mouse.up(); }
    await p.waitForTimeout(300);
  };
  const px = async (x, y) => { const buf = await p.screenshot({ clip: { x: x - 1, y: y - 1, width: 3, height: 3 } }); return buf; };
  const drawAndCheck = async (pi, tool, label) => {
    await p.evaluate((t) => window.__pdfstudio.setTool(t), tool); await p.waitForTimeout(150);
    await scrollTo(pi); await p.waitForTimeout(250);
    const a = await at(pi, 0.3, 0.3), c = await at(pi, 0.7, 0.7), mid = await at(pi, 0.5, 0.5);
    const before = await px(...mid);
    await drag(a, c);
    const o = await p.evaluate(([pi, t]) => { const e = window.__pdfstudio.S.pages[pi]; const s = e.objs.filter(x => x.type === 'shape' && x.sub === t).pop(); const el = s && document.querySelector(`.ovl [data-id="${s.id}"] path:not(.hit)`); return s && { fill: s.fill, svgFill: [...document.querySelectorAll(`.ovl [data-id="${s.id}"] path:not(.hit)`)].map(x => x.getAttribute('fill')), id: s.id }; }, [pi, tool]);
    await p.evaluate(() => window.__pdfstudio.setTool('select')); await p.evaluate(() => { const { V } = window.__pdfstudio; V.selected = null; }); await p.waitForTimeout(200);
    const after = await px(...mid);
    ok(o && o.fill == null && o.svgFill.every(f => f === 'none') && Buffer.compare(before, after) === 0, `${tag} ${label}: outline only – fill ${o?.fill ?? 'none'}, the photo shows through the middle unchanged`);
    return o?.id;
  };
  // ---- main editor: Photos to PDF ----
  await p.setInputFiles('#fileImages', PH);
  await p.waitForSelector('#sheet .btn.primary:has-text("Create PDF")'); await p.click('#sheet .btn.primary:has-text("Create PDF")');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
  ok(await p.evaluate(() => window.__pdfstudio.S.pages.length === 1), `${tag} Photos to PDF page (stored old fill: white)`);
  await drawAndCheck(0, 'ellipse', 'main editor circle');
  await drawAndCheck(0, 'rect', 'main editor rectangle');
  // a fill picked for the tool applies to the next shape, this session only
  await p.evaluate(() => window.__pdfstudio.setTool('ellipse')); await p.waitForTimeout(200);
  const fillSw = await p.$('#propbar .sw[data-c="#ffffff"]');
  if (fillSw) { await fillSw.click(); await p.waitForTimeout(150); }
  await scrollTo(0); const a2 = await at(0, 0.1, 0.1), c2 = await at(0, 0.25, 0.25); await drag(a2, c2);
  const filled = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(x => x.type === 'shape').pop().fill);
  const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('pdfstudio.props') || '{}').shape?.fill ?? null);
  ok(!!fillSw && filled === '#ffffff' && stored === null, `${tag} fill only when chosen (next circle filled ${filled}); never stored (saved setting: ${stored})`);
  await p.evaluate(() => window.__pdfstudio.setTool('select'));
  // saved PDF: the unfilled circle/rectangle carry no interior colour
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const out = `/tmp/shapes-${mobile ? 'touch' : 'desk'}.pdf`; await dl.saveAs(out);
  const ann = execFileSync('python3', ['-c', `
import sys
from pypdf import PdfReader
for a in PdfReader(sys.argv[1]).pages[0].get('/Annots', []):
    a = a.get_object()
    if a.get('/Subtype') in ('/Circle', '/Square'): print(a['/Subtype'], 'IC' if '/IC' in a else 'noIC')`, out]).toString().trim().split('\n');
  ok(ann.filter(l => /noIC/.test(l)).length === 2 && ann.filter(l => /\bIC$/.test(l)).length === 1, `${tag} saved annotations: ${ann.join(', ')}`);
  // ---- Photo Report ----
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.reload(); await p.waitForSelector('.tile');
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('pdfstudio.props') || '{}').shape?.fill ?? null) === null, `${tag} after a restart the tool starts without fill`);
  await p.click('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Shapes');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#sheet [data-act="first-photo"]')]); await fc.setFiles([PH]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(600);
  await drawAndCheck(1, 'ellipse', 'Photo Report circle (yellow, dark edge)');
  const rep = await p.evaluate(() => { const s = window.__pdfstudio.S.pages[1].objs.find(x => x.type === 'shape'); return [s.color, s.edge]; });
  ok(rep[0] === '#ffd400' && rep[1] === '#1a1a1a', `${tag} report circle keeps the yellow outline + thin dark edge (${rep.join(' / ')})`);
  await drawAndCheck(1, 'rect', 'Photo Report rectangle');
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nshapes: ${results.filter(Boolean).length}/${results.length} passed`);
