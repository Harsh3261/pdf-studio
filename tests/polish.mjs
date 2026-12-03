// Polish checks: zoom menu (fit / sizes / type an exact %), Photo Report "Box", contrasting edge on markup drawn on photo
// pages (automatic there, off on ordinary pages, Edge on/off for any shape, edge colour follows the shape colour, edge in
// the saved PDF), drawing previews that look like the finished mark, no "Step x of y" labels anywhere.
// Desktop + phone touch. node tests/polish.mjs [base]
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/polish'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
{ const d = await PL.PDFDocument.create(); d.addPage([612, 792]); d.addPage([612, 792]); fs.writeFileSync(`${OUT}/plain.pdf`, await d.save()); }
execFileSync('python3', ['-c', `from PIL import Image, ImageDraw
im = Image.new('RGB', (1600, 1200), (200, 40, 45)); d = ImageDraw.Draw(im); d.rectangle([500, 400, 1100, 800], fill=(170, 30, 35)); im.save('${OUT}/red.jpg', quality=90)`]);

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = undefined; }); // no camera prompts in this test
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  const tap = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); };
  const modalPick = async (re) => { try { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 2000 }); } catch { return; } for (const bt of await p.$$('#modalActions button')) if (re.test(await bt.textContent())) { await bt.click(); return; } };
  const span = async (i, fa, fc) => { await p.evaluate(([i, fy]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); V.scroller.scrollTop = pv.el.offsetTop + pv.el.offsetHeight * fy - V.scroller.clientHeight / 2; }, [i, (fa[1] + fc[1]) / 2]); await p.waitForTimeout(150); return p.evaluate(([i, fa, fc]) => { const { S, V } = window.__pdfstudio; const r = V.views.get(S.pages[i].key).el.getBoundingClientRect(); return [fa, fc].map(([fx, fy]) => [r.left + r.width * fx, r.top + r.height * fy]); }, [i, fa, fc]); };
  const drag = async (a, c, mid) => {
    if (mobile) { const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [a]); for (let k = 1; k <= 10; k++) { await t('touchMove', [[a[0] + (c[0] - a[0]) * k / 10, a[1] + (c[1] - a[1]) * k / 10]]); await p.waitForTimeout(16); if (k === 6 && mid) await mid(); } await t('touchEnd', []); }
    else { await p.mouse.move(...a); await p.mouse.down(); for (let k = 1; k <= 10; k++) { await p.mouse.move(a[0] + (c[0] - a[0]) * k / 10, a[1] + (c[1] - a[1]) * k / 10); if (k === 6 && mid) await mid(); } await p.mouse.up(); }
    await p.waitForTimeout(300);
  };
  const lastObj = (i, type) => p.evaluate(([i, type]) => { const o = window.__pdfstudio.S.pages[i].objs.filter(o => o.type === type).at(-1); return o ? { color: o.color, edge: o.edge ?? null, sub: o.sub, id: o.id } : null; }, [i, type]);
  // strokes in the page's overlay mid-drag (the page has no other marks yet, so they are the preview's)
  const previewStroke = (i) => p.evaluate((i) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); return [...new Set([...pv.g.querySelectorAll('path')].map(x => x.getAttribute('stroke')).filter(Boolean))]; }, i);

  // ---------- no "Step x of y" anywhere ----------
  const stepHits = [];
  const tiles = await p.$$eval('.tile', ts => ts.map(t => t.dataset.tile));
  for (const t of tiles) {
    if (t === 'scan') continue; // opens the phone camera / file picker
    const fc = p.waitForEvent('filechooser', { timeout: 1200 }).catch(() => null);
    await p.click(`.tile[data-tile="${t}"]`).catch(() => { }); await fc; await p.waitForTimeout(350);
    const txt = await p.evaluate(() => document.body.innerText); if (/Step\s*\d+\s*(of|\/)\s*\d+/i.test(txt)) stepHits.push(t);
    await p.evaluate(() => { document.querySelector('#sheetClose')?.click(); window.__pdfstudio.S.dirty = false; if (window.__pdfstudio.S.pages.length || window.__pdfstudio.S.report) document.querySelector('#btnHome')?.click(); });
    await modalPick(/Close|Discard|Leave|Cancel/); await p.waitForTimeout(250);
    if (!(await p.isVisible('.tile'))) { await p.goto(BASE); await p.waitForSelector('.tile'); }
  }
  ok(!stepHits.length, `${tag} no "Step x of y" label on any start screen (${tiles.length} tiles opened)${stepHits.length ? ': ' + stepHits.join(', ') : ''}`);

  // ---------- zoom menu ----------
  await p.setInputFiles('#fileOpen', `${OUT}/plain.pdf`); await modalPick(/Open as new/);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(500);
  await tap('#zVal'); await p.waitForSelector('#zmenu');
  const menu = await p.evaluate(() => { const m = document.querySelector('#zmenu'), r = m.getBoundingClientRect(); return { items: [...m.querySelectorAll('button')].map(b => b.textContent), fits: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, exp: document.querySelector('#zVal').getAttribute('aria-expanded') }; });
  ok(menu.items.join(',') === 'Fit width,Fit page,50%,75%,100%,150%,200%,400%,Go' && menu.fits && menu.exp === 'true', `${tag} tapping the % opens the zoom menu (${menu.items.join(' · ')}), fully on screen`);
  await tap('#zmenu [data-z="200"]'); await p.waitForTimeout(500);
  ok(await p.textContent('#zVal') === '200%' && !(await p.$('#zmenu')), `${tag} 200% → exactly ${await p.textContent('#zVal')}, menu closed`);
  await tap('#zVal'); await p.fill('#zmenu input', '137'); await p.press('#zmenu input', 'Enter'); await p.waitForTimeout(500);
  ok(await p.textContent('#zVal') === '137%', `${tag} typed 137 + Enter → ${await p.textContent('#zVal')}`);
  await tap('#zVal'); await p.fill('#zmenu input', '5'); await tap('#zmenu [data-z="go"]'); await p.waitForTimeout(250);
  const bad = await p.evaluate(() => ({ menu: !!document.querySelector('#zmenu'), toast: document.querySelector('#toast').textContent, z: document.querySelector('#zVal').textContent }));
  ok(bad.menu && /between 10% and 800%/.test(bad.toast) && bad.z === '137%', `${tag} 5% refused with "${bad.toast}", zoom unchanged`);
  await tap('#zmenu [data-z="page"]'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => window.__pdfstudio.V.fit === 'page'), `${tag} Fit page from the menu (${await p.textContent('#zVal')})`);
  await tap('#zVal'); if (!mobile) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); ok(!(await p.$('#zmenu')), `${tag} Escape closes the menu`); } else { const pt = await p.evaluate(() => { const r = document.querySelector('#pages').getBoundingClientRect(); return [r.left + 40, r.top + 60]; }); await p.touchscreen.tap(...pt); await p.waitForTimeout(150); ok(!(await p.$('#zmenu')), `${tag} tapping outside closes the menu`); }
  await tap('#zVal'); await tap('#zmenu [data-z="width"]'); await p.waitForTimeout(400);

  // ---------- ordinary page: no edge; Edge on/off; edge follows colour ----------
  await p.evaluate(() => { window.__pdfstudio.setTab('comment', true); window.__pdfstudio.setTool('rect'); }); await p.waitForTimeout(200);
  { const [a, c] = await span(0, [0.3, 0.3], [0.6, 0.5]); await drag(a, c); }
  const plain = await lastObj(0, 'shape');
  ok(plain && !plain.edge, `${tag} rectangle on an ordinary page: no edge (${plain?.color})`);
  const edgeBtn = '#propbar button:has-text("Edge:")';
  ok(await p.textContent(edgeBtn) === 'Edge: off', `${tag} its bar offers "${await p.textContent(edgeBtn)}"`);
  await tap(edgeBtn); await p.waitForTimeout(200);
  const on = await lastObj(0, 'shape');
  ok(on.edge === '#1a1a1a' && await p.textContent(edgeBtn) === 'Edge: on' && await p.getAttribute(edgeBtn, 'aria-pressed') === 'true', `${tag} Edge: on → dark edge ${on.edge} round the ${on.color} line`);
  await tap('#propbar .sw[data-c="#111111"], #propbar .sw[data-c="#000000"]').catch(async () => { await p.evaluate(() => { const ci = document.querySelector('#propbar input[type=color]'); ci.value = '#111111'; ci.dispatchEvent(new Event('input', { bubbles: true })); ci.dispatchEvent(new Event('change', { bubbles: true })); }); });
  await p.waitForTimeout(200);
  const dark = await lastObj(0, 'shape');
  ok(dark.edge === '#ffffff', `${tag} colour changed to ${dark.color} → edge turns white (${dark.edge}) so it still shows`);
  await tap(edgeBtn); await p.waitForTimeout(200);
  ok(!(await lastObj(0, 'shape')).edge, `${tag} Edge: off removes it`);

  // ---------- photo page: edge by default, in the saved PDF ----------
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; document.querySelector('#btnHome').click(); }); await modalPick(/Close|Discard|Leave/); await p.waitForTimeout(300);
  await p.setInputFiles('#fileImages', [`${OUT}/red.jpg`]); await p.waitForSelector('#sheet .btn.primary:has-text("Create PDF")'); await tap('#sheet .btn.primary:has-text("Create PDF")');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500);
  await p.evaluate(() => { window.__pdfstudio.setTab('comment', true); window.__pdfstudio.setTool('ellipse'); }); await p.waitForTimeout(200);
  let midStroke = [];
  { const [a, c] = await span(0, [0.3, 0.35], [0.7, 0.65]); await drag(a, c, async () => { midStroke = await previewStroke(0); }); }
  const ph = await lastObj(0, 'shape');
  ok(ph && ph.edge === '#1a1a1a', `${tag} circle drawn on a photo page gets a dark edge by itself (${ph?.color} on ${ph?.edge})`);
  ok(midStroke.includes('#1a1a1a') && midStroke.includes(ph?.color), `${tag} while dragging, the preview already shows the colour and its edge (${midStroke.join(', ')})`);
  await p.evaluate(() => { window.__pdfstudio.setTool('arrow'); }); await p.waitForTimeout(150);
  { const [a, c] = await span(0, [0.2, 0.8], [0.45, 0.7]); await drag(a, c); }
  const ar = await lastObj(0, 'line');
  ok(ar && ar.edge === '#1a1a1a', `${tag} arrow on the photo page: edge too`);
  await tap('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const out = `${OUT}/edge-${mobile ? 'phone' : 'desk'}.pdf`; await dl.saveAs(out); await p.click('#sheetClose').catch(() => { });
  execFileSync('pdftoppm', ['-r', '150', '-png', '-singlefile', out, `${OUT}/edge`]);
  const px = JSON.parse(execFileSync('python3', ['-c', `
import json
from PIL import Image
im = Image.open('${OUT}/edge.png').convert('RGB'); w, h = im.size; p = im.load()
dark = sum(1 for y in range(h) for x in range(w) if max(p[x, y]) < 60)
print(json.dumps({'dark': dark, 'size': [w, h]}))`]).toString());
  ok(px.dark > 1500, `${tag} saved PDF: the edge is printed – ${px.dark} near-black pixels round the marks on the all-red photo at 150 dpi (the photo itself has none)`);

  // ---------- Photo Report: Box ----------
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; document.querySelector('#btnHome').click(); }); await modalPick(/Close|Discard|Leave/); await p.waitForTimeout(300);
  await tap('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Boxes');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), tap('#sheet [data-act="first-photo"]')]); await fc.setFiles([`${OUT}/red.jpg`]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(600);
  const bar = await p.evaluate(() => [...document.querySelectorAll('#reportbar button')].map(b => b.textContent.trim()).filter(Boolean));
  const hasBox = bar.some(t => /^Box$/.test(t));
  ok(hasBox, `${tag} Photo Report bar: ${bar.join(' · ')}`);
  const lay = await p.evaluate(() => [...document.querySelectorAll('#reportbar button')].map(x => { const r = x.getBoundingClientRect(); return [x.textContent.trim(), Math.round(r.left), Math.round(r.right), Math.round(r.width), r.right <= innerWidth + 0.5 && r.left >= -0.5 && r.width >= 36]; }));
  ok(lay.every(x => x[4]), `${tag} every Photo Report button fits on screen and is at least 36 px wide${lay.every(x => x[4]) ? '' : ' ' + JSON.stringify(lay)}`);
  await p.evaluate(() => window.__pdfstudio.setTool('rect')); await p.waitForTimeout(200);
  midStroke = [];
  { const [a, c] = await span(1, [0.3, 0.3], [0.6, 0.55]); await drag(a, c, async () => { midStroke = await previewStroke(1); }); }
  const rb = await lastObj(1, 'shape');
  ok(rb && rb.sub === 'rect' && rb.color === '#ffd400' && rb.edge === '#1a1a1a', `${tag} Box drawn in the report: yellow with the dark edge (${rb?.color} / ${rb?.edge})`);
  ok(midStroke.includes('#ffd400') && midStroke.includes('#1a1a1a'), `${tag} report preview while dragging is yellow with its edge (was the editor's red before) – ${midStroke.join(', ')}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\npolish: ${results.filter(Boolean).length}/${results.length} passed`);
