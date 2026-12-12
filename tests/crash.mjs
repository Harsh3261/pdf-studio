// Crash checks (iPhone "the page crashed" class). Desktop + phone touch with an iPhone browser id.
// 1. Colour picker: a Spectrum drag sends a flood of colours; the colour input must stay in the page the whole time
//    (iPhone Safari crashes when the input its open picker belongs to is removed), the colour must follow, one undo
//    step must undo the whole drag, and a rebuild asked for meanwhile must wait until the picker is closed.
//    Main editor rectangle and Photo Report circle.
// 2. Sliders (Width): dragged with the real mouse / finger, the slider is never rebuilt mid-drag and reaches the end.
// 3. Canvas memory: after zooming in and out, every page canvas that left the page was shrunk to 0×0 (iPhone only
//    gives canvas memory back then), and on-screen page canvases stay within the per-page budget.
// 4. Huge page (A1 drawing): redaction and export-to-image stay within iPhone's 16.7-million-pixel canvas limit
//    (beyond it Safari silently draws nothing – the saved page would be blank) and the result is not blank.
// 5. Safety net: an error nothing caught shows a message instead of failing silently.
// node tests/crash.mjs [base]
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const PH = process.env.PHOTO1 || 'icons/icon-512.png';
const OUT = '/tmp/crash'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function fixtures() {
  const d = await PL.PDFDocument.create(), f = await d.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i++) { const pg = d.addPage([612, 792]); pg.drawText(`Letter page ${i}`, { x: 72, y: 700, size: 18, font: f }); }
  fs.writeFileSync(`${OUT}/letter.pdf`, await d.save());
  const a = await PL.PDFDocument.create(), fa = await a.embedFont(PL.StandardFonts.HelveticaBold);
  const pg = a.addPage([1684, 2384]); // A1 drawing sheet
  pg.drawRectangle({ x: 40, y: 40, width: 1604, height: 2304, borderWidth: 6, borderColor: PL.rgb(0, 0, 0) });
  pg.drawText('KEEP THIS TITLE BLOCK', { x: 120, y: 2180, size: 90, font: fa });
  pg.drawText('SECRET-9', { x: 120, y: 1200, size: 90, font: fa });
  fs.writeFileSync(`${OUT}/a1.pdf`, await a.save());
  execFileSync('python3', ['-c', `from PIL import Image, ImageDraw
im = Image.new('RGB', (1600, 1200), (40, 110, 170)); d = ImageDraw.Draw(im); d.rectangle([300, 300, 1300, 900], fill=(230, 200, 60)); im.save('${OUT}/photo2.png')`]);
}

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: IPHONE } : {}) });
  // keep every canvas the app makes (strong refs: the check is whether the APP shrank it, not whether GC got to it)
  await ctx.addInitScript(() => { const all = []; window.__canvases = all; const ce = Document.prototype.createElement; Document.prototype.createElement = function (t, o) { const e = ce.call(this, t, o); if (String(t).toLowerCase() === 'canvas') all.push(e); return e; }; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => { if (!/probe-oops/.test(e.message)) { errs.push(e.message); if (process.env.DEBUG) console.log('STACK', e.stack.split('\n').slice(0, 5).join(' | ')); } });
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  await p.goto(BASE); await p.waitForSelector('.tile');
  const tap = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); };
  const modalPick = async (re) => { try { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 2500 }); } catch { return; } for (const bt of await p.$$('#modalActions button')) if (re.test(await bt.textContent())) { await bt.click(); return; } };
  const tool = async (tab, t) => { await p.evaluate(([tab, t]) => { window.__pdfstudio.setTab(tab, true); window.__pdfstudio.setTool(t); }, [tab, t]); await p.waitForTimeout(200); };
  // page point (fractions of the page) -> screen point, page scrolled into view
  const pt = async (i, fx, fy) => p.evaluate(([i, fx, fy]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); V.scroller.scrollTop = pv.el.offsetTop + pv.el.offsetHeight * fy - V.scroller.clientHeight / 2; const r = pv.el.getBoundingClientRect(); return [r.left + r.width * fx, r.top + r.height * fy]; }, [i, fx, fy]);
  const drag = async (a, c, steps = 12) => {
    if (mobile) { const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) }); await t('touchStart', [a]); for (let k = 1; k <= steps; k++) { await t('touchMove', [[a[0] + (c[0] - a[0]) * k / steps, a[1] + (c[1] - a[1]) * k / steps]]); await p.waitForTimeout(16); } await t('touchEnd', []); }
    else { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...c, { steps }); await p.mouse.up(); }
    await p.waitForTimeout(350);
  };
  // both ends of a drag measured after ONE scroll (a second scroll would move the first point)
  const span = async (i, fa, fc) => { const fy = (fa[1] + fc[1]) / 2; await pt(i, 0.5, fy); return p.evaluate(([i, fa, fc]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); const r = pv.el.getBoundingClientRect(); return [fa, fc].map(([fx, fy]) => [r.left + r.width * fx, r.top + r.height * fy]); }, [i, fa, fc]); };
  const drawOn = async (i, t, tab = 'comment') => { await tool(tab, t); const [a, c] = await span(i, [0.3, 0.35], [0.65, 0.6]); await drag(a, c); };
  const selObj = () => p.evaluate(() => { const { S, V } = window.__pdfstudio; const e = S.pages.find(x => x.key === V.selPage); const o = e && e.objs.find(x => x.id === V.selected); return o ? { type: o.type, sub: o.sub, color: o.color, width: o.width } : null; });

  // ---------- 1. colour picker flood ----------
  const spectrum = async (label) => {
    const sel0 = await selObj();
    const r = await p.evaluate(async () => {
      const bar = document.querySelector('#propbar'), ci = bar.querySelector('input[type=color]');
      if (!ci) return { none: true };
      let removedWhileOpen = 0; const mo = new MutationObserver(ms => { for (const m of ms) removedWhileOpen += m.removedNodes.length; }); mo.observe(bar, { childList: true, subtree: true });
      ci.focus(); ci.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      let detached = 0, last = ''; const t0 = performance.now(); let frames = 0; let going = true; (function f() { if (!going) return; frames++; requestAnimationFrame(f); })();
      for (let i = 0; i < 90; i++) {
        ci.value = '#' + ((0x123456 + i * 0x02a1c3) & 0xffffff).toString(16).padStart(6, '0'); last = ci.value;
        ci.dispatchEvent(new Event('input', { bubbles: true }));
        if (!ci.isConnected) detached++;
        if (i === 45) window.__pdfstudio.state.emit('objs', window.__pdfstudio.V.selPage); // something else asks for a bar rebuild mid-drag
        await new Promise(res => setTimeout(res, 6));
      }
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      const connectedBeforeClose = ci.isConnected, removed = removedWhileOpen;
      ci.dispatchEvent(new Event('change', { bubbles: true })); ci.blur();
      await new Promise(res => setTimeout(res, 120)); going = false; mo.disconnect();
      const { S, V } = window.__pdfstudio; const e = S.pages.find(x => x.key === V.selPage); const o = e.objs.find(x => x.id === V.selected);
      return { detached, removed, connectedBeforeClose, last, color: o?.color, rebuiltAfter: !ci.isConnected && !!document.querySelector('#propbar input[type=color]'), ms: Math.round(performance.now() - t0), frames };
    });
    if (r.none) { ok(false, `${tag} ${label}: no colour picker in the bar`); return; }
    ok(r.detached === 0 && r.removed === 0 && r.connectedBeforeClose, `${tag} ${label}: 90 Spectrum colours in ${r.ms} ms – colour input stayed in the page throughout (removed nodes while open: ${r.removed}, detached ${r.detached}×), a rebuild asked for mid-drag waited`);
    ok(r.color === r.last, `${tag} ${label}: item follows the picker (${r.color}, last sent ${r.last})`);
    ok(r.rebuiltAfter, `${tag} ${label}: once the picker closed, the waiting bar update ran`);
    await (mobile ? p.evaluate(() => document.querySelector('#btnUndo').click()) : p.click('#btnUndo')); await p.waitForTimeout(300);
    const back = await p.evaluate((id) => { for (const e of window.__pdfstudio.S.pages) { const o = e.objs.find(x => x.type === 'shape' && x.id === id); if (o) return o.color; } return null; }, await p.evaluate(() => window.__pdfstudio.V.selected));
    const anyBack = back ?? (await p.evaluate((c) => window.__pdfstudio.S.pages.some(e => e.objs.some(o => o.type === 'shape' && o.color === c)), sel0.color) ? sel0.color : null);
    ok(anyBack === sel0.color, `${tag} ${label}: one Undo takes the whole drag back (${sel0.color})`);
    await (mobile ? p.evaluate(() => document.querySelector('#btnRedo').click()) : p.click('#btnRedo')); await p.waitForTimeout(300);
  };

  // ---------- 2. Width slider ----------
  const slider = async (label) => {
    // reselect the last shape
    await p.evaluate(() => { const { S } = window.__pdfstudio; for (let i = S.pages.length - 1; i >= 0; i--) { const o = S.pages[i].objs.filter(x => x.type === 'shape').pop(); if (o) { window.__sel = [S.pages[i].key, o.id]; return; } } });
    await tool('comment', 'select').catch(() => { });
    const box = await p.evaluate(async () => {
      const { V } = window.__pdfstudio; if (!V.selected) { const [k, id] = window.__sel; V.selPage = k; V.selected = id; window.__pdfstudio.state.emit('objs', k); }
      await new Promise(r => setTimeout(r, 200));
      const r = document.querySelector('#propbar input[type=range][aria-label="Width"]'); if (!r) return null;
      r.scrollIntoView({ block: 'nearest', inline: 'center' }); await new Promise(res => setTimeout(res, 150));
      window.__rng = r; window.__rem = 0; window.__mo = new MutationObserver(ms => { for (const m of ms) for (const n of m.removedNodes) if (n.nodeType === 1) window.__rem++; }); // elements only: the value label's text changes on purpose window.__mo.observe(document.querySelector('#propbar'), { childList: true, subtree: true });
      const b = r.getBoundingClientRect(); return [b.left, b.top, b.width, b.height, +r.value];
    });
    if (!box) { ok(false, `${tag} ${label}: no Width slider`); return; }
    const [x, y, w, h, v0] = box, cy = y + h / 2, x0 = x + w * ((v0 - 0.5) / 11.5), x1 = x + w + 30;
    await drag([x0, cy], [x1, cy], 24);
    const r = await p.evaluate(() => { window.__mo.disconnect(); const { S, V } = window.__pdfstudio; const e = S.pages.find(x => x.key === V.selPage); const o = e && e.objs.find(x => x.id === V.selected); return { same: window.__rng.isConnected, rem: window.__rem, width: o?.width, label: window.__rng.parentNode?.querySelector('.info')?.textContent }; });
    ok(r.same && r.rem === 0 && r.width === 12 && r.label === '12pt', `${tag} ${label}: Width dragged to the end with ${mobile ? 'a finger' : 'the mouse'} – width ${r.width} (${r.label}), slider never rebuilt (${r.rem} nodes removed)`);
  };

  // main editor: a rectangle on a Letter PDF
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.setInputFiles('#fileOpen', `${OUT}/letter.pdf`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(800);
  await drawOn(0, 'rect');
  const s0 = await selObj();
  ok(s0 && s0.type === 'shape', `${tag} rectangle drawn and selected (${s0?.color})`);
  await spectrum('main editor rectangle');
  await slider('main editor rectangle');

  // ---------- 3. canvas memory ----------
  const zooms = [2, 3, 1.5, 4, 1];
  for (const z of zooms) { await p.evaluate((z) => window.__pdfstudio.viewer.setZoom(z), z); await p.waitForTimeout(700); }
  await p.waitForTimeout(800);
  const mem = await p.evaluate(() => {
    const live = window.__canvases.filter(c => c.isConnected), gone = window.__canvases.filter(c => !c.isConnected);
    const px = (a) => a.reduce((s, c) => s + c.width * c.height, 0);
    const pages = [...document.querySelectorAll('canvas.pcanvas')].map(c => c.width * c.height);
    return { made: window.__canvases.length, goneSized: gone.filter(c => c.width * c.height > 50000).length, goneMP: px(gone) / 1e6, liveMP: px(live) / 1e6, maxPageMP: Math.max(...pages) / 1e6 };
  });
  ok(mem.goneSized === 0 && mem.goneMP < 0.5, `${tag} after zooming ${zooms.join('→')}: every page canvas that left the page was shrunk to 0×0 (${mem.made} canvases made; still holding memory: ${mem.goneSized}, ${mem.goneMP.toFixed(2)} MP)`);
  ok(mem.maxPageMP <= (mobile ? 8.01 : 14.01), `${tag} on-screen page canvases within budget (largest ${mem.maxPageMP.toFixed(1)} MP, limit ${mobile ? 8 : 14} MP); all on screen ${mem.liveMP.toFixed(1)} MP`);

  // ---------- 4. huge page: redaction + export to image ----------
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.setInputFiles('#fileOpen', `${OUT}/a1.pdf`); await modalPick(/Open as new/);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1 && Math.round(window.__pdfstudio.S.pages[0].blank?.w || 0) !== 612, null, { timeout: 20000 }).catch(() => { });
  await p.waitForTimeout(800);
  const limit = mobile ? 16777216 : 40e6;
  const img = await p.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const [png] = await window.__pdfstudio.save.renderImages(bytes, [0], 600, 'image/png');
    const dv = new DataView(png.buffer, png.byteOffset); return [dv.getUint32(16), dv.getUint32(20)];
  }, fs.readFileSync(`${OUT}/a1.pdf`).toString('base64'));
  ok(img[0] * img[1] <= limit && img[0] * img[1] > limit * 0.9, `${tag} A1 page exported at 600 dpi: ${img[0]}×${img[1]} = ${(img[0] * img[1] / 1e6).toFixed(1)} MP – within this device's canvas limit (${(limit / 1e6).toFixed(1)} MP)`);
  await tool('edit', 'redact');
  { const [a, c] = await span(0, [0.05, 0.47], [0.5, 0.52]); await drag(a, c); }
  const nRed = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'redact').length);
  await tap('#btnSave'); await modalPick(/Apply|Continue|Save/);
  await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 90000 });
  const st = await p.textContent('.save-status');
  let red = null;
  if (/Ready/.test(st)) {
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
    const out = `${OUT}/a1-redacted-${mobile ? 'phone' : 'desk'}.pdf`; await dl.saveAs(out); await p.click('#sheetClose').catch(() => { });
    const list = spawnSync('pdfimages', ['-list', out], { encoding: 'utf8' }).stdout.split('\n').filter(l => /^\s+1\s+\d+\s+image/.test(l)).map(l => l.trim().split(/\s+/));
    const txt = spawnSync('pdftotext', [out, '-'], { encoding: 'utf8' }).stdout;
    execFileSync('pdftoppm', ['-r', '12', '-png', '-singlefile', out, `${OUT}/a1r`]);
    const ink = JSON.parse(execFileSync('python3', ['-c', `
import json, sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('L'); w, h = im.size; px = im.load()
def dark(y0, y1, x0=0.05, x1=0.95):
    n = d = 0
    for y in range(int(h*y0), int(h*y1)):
        for x in range(int(w*x0), int(w*x1)): n += 1; d += px[x, y] < 128
    return d / max(n, 1)
print(json.dumps({'title': dark(0.06, 0.12), 'redact': dark(0.47, 0.52, 0.06, 0.48), 'blank': dark(0.2, 0.4)}))`, `${OUT}/a1r.png`]).toString());
    red = { list, txt, ink, out };
  }
  const iw = red ? +red.list[0]?.[3] || 0 : 0, ih = red ? +red.list[0]?.[4] || 0 : 0;
  // (2.47.0: a text page is redacted as text – no page picture at all; were it a picture, it must fit the canvas limit)
  ok(nRed === 1 && red && (iw * ih === 0 ? !/SECRET/.test(red.txt) && red.txt.replace(/\s/g, '').length > 3 : iw * ih <= limit), `${tag} A1 redaction saved (${st.trim().slice(0, 40)}): ${iw * ih === 0 ? 'kept as text, no page picture' : `page image ${iw}×${ih} = ${(iw * ih / 1e6).toFixed(1)} MP, within the ${(limit / 1e6).toFixed(1)} MP limit`}`);
  ok(red && !/SECRET/.test(red.txt) && red.ink.title > 0.03 && red.ink.redact > 0.9, `${tag} redacted A1 page is not blank: title block drawn (${((red?.ink.title || 0) * 100).toFixed(0)}% ink), redaction solid (${((red?.ink.redact || 0) * 100).toFixed(0)}%), "SECRET" gone from the text`);

  // ---------- 1b. Photo Report circle ----------
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.reload(); await p.waitForSelector('.tile');
  await p.click('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'Colours');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#sheet [data-act="first-photo"]')]); await fc.setFiles([PH]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(700);
  await p.evaluate(() => window.__pdfstudio.setTool('ellipse')); await p.waitForTimeout(200); // Photo Report has its own bar: no tab
  { const [a, c] = await span(1, [0.35, 0.3], [0.6, 0.45]); await drag(a, c); }
  const rc = await selObj();
  ok(rc && rc.type === 'shape', `${tag} Photo Report circle drawn and selected (${rc?.color})`);
  if (rc) await spectrum('Photo Report circle');

  // ---------- 6. photos of a closed document are let go; the new document's photo stays ----------
  const oldIds = await p.evaluate(() => window.__pdfstudio.S.pages.flatMap(e => e.objs.filter(o => o.asset).map(o => o.asset)));
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.evaluate(() => { document.querySelector('#sheetClose')?.click(); document.querySelector('#btnHome').click(); }); // back to the start screen (nothing unsaved)
  await p.waitForSelector('.tile', { state: 'visible', timeout: 5000 }); await p.waitForTimeout(300);
  await p.click('.tile[data-tile="report"]');
  await p.fill('#sheet input[aria-label="Report title"]', 'Second');
  const [fc2] = await Promise.all([p.waitForEvent('filechooser'), p.click('#sheet [data-act="first-photo"]')]); await fc2.setFiles([`${OUT}/photo2.png`]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2 && window.__pdfstudio.S.fileName.startsWith('Second'), null, { timeout: 15000 }).catch(() => { });
  await p.waitForTimeout(700);
  const after = await p.evaluate(async (oldIds) => {
    const { S, V } = window.__pdfstudio; const ids = S.pages.flatMap(e => e.objs.filter(o => o.asset).map(o => o.asset));
    const im = [...document.querySelectorAll('.ovl image')].find(x => /blob:/.test(x.getAttribute('href') || ''));
    const loads = im ? await new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); i.src = im.getAttribute('href'); }) : 0;
    return { kept: oldIds.filter(id => S.assets.has(id)).length, total: oldIds.length, newOk: ids.length > 0 && ids.every(id => S.assets.has(id)), loads, name: S.fileName };
  }, oldIds);
  ok(after.total > 0 && after.kept === 0 && after.newOk && after.loads > 0, `${tag} new report "${after.name}": the closed report's ${after.total} photo(s) released (${after.kept} still held), the new photo is there and shows (${after.loads}px wide)`);

  // ---------- 5. safety net ----------
  await p.evaluate(() => { setTimeout(() => { Promise.reject(new Error('probe-oops')); }, 0); });
  const msg = await p.waitForFunction(() => { const t = document.querySelector('#toast'); return t.classList.contains('on') && /probe-oops/.test(t.textContent) && t.textContent; }, null, { timeout: 4000 }).then(h => h.jsonValue()).catch(() => '');
  ok(/Something went wrong/.test(msg), `${tag} an error nothing caught is shown, not swallowed: "${msg}"`);

  // switching files while a page is still being drawn must not raise a false alarm
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; window.__pdfstudio.viewer.setZoom(3); });
  await p.setInputFiles('#fileOpen', `${OUT}/a1.pdf`); await modalPick(/Open as new/); await p.waitForTimeout(300);
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; window.__pdfstudio.viewer.setZoom(2.5); });
  await p.setInputFiles('#fileOpen', `${OUT}/letter.pdf`); await modalPick(/Open as new/); await p.waitForTimeout(1500);
  const oops = await p.evaluate(() => (window.__oops || []).filter(m => !/probe-oops/.test(m)));
  ok(!oops.length, `${tag} no error messages shown during the whole run, files switched mid-draw included${oops.length ? ': ' + oops.join(' | ') : ''}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await fixtures();
await run(false); await run(true);
console.log(`\ncrash: ${results.filter(Boolean).length}/${results.length} passed`);
