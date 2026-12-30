// Zoom integrity: text, circle, arrow, marker, stamp and signature on a photo page (Photos to PDF) and on an ordinary
// page stay locked to the page/photo at every zoom — buttons 100→~200→~50→100%, pinch in/out, double-tap — measured
// from the screenshot pixels (tests/regcheck.py) after each step. Also: the point under the fingers/centre stays put,
// and the markup layer is a fresh element after every zoom (Safari can leave stale SVG paint).
// Chrome: node tests/zoom.mjs [base]          WebKit (WebKitGTK, same engine family as Safari): ENGINE=webkit node tests/zoom.mjs
//   (WebKit needs: apt install webkit2gtk-driver xvfb; xvfb-run -a WebKitWebDriver --port=4444)
import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const BASE = process.argv[2] || 'http://localhost:8080/';
const ENGINE = process.env.ENGINE || 'chrome';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const REF = new Map(); // engine+page -> where each item's paint sat inside its box at 100%

// test images made on the fly: a light grid photo and a teal signature
function makeImages() {
  const dir = fs.mkdtempSync('/tmp/zoomimg-');
  execFileSync('python3', ['-c', `
from PIL import Image, ImageDraw
im=Image.new('RGB',(1600,1200),(225,225,225)); d=ImageDraw.Draw(im)
for x in range(100,1600,100): d.line([(x,0),(x,1200)],fill=(60,60,60),width=3)
for y in range(100,1200,100): d.line([(0,y),(1600,y)],fill=(60,60,60),width=3)
im.save('${dir}/grid.png')
s=Image.new('RGBA',(300,120),(0,0,0,0)); ImageDraw.Draw(s).line([(14,90),(80,24),(150,96),(220,30),(286,80)],fill=(0,128,128,255),width=22); s.save('${dir}/sig.png')`]);
  const u = (f) => 'data:image/png;base64,' + fs.readFileSync(`${dir}/${f}`).toString('base64');
  return { grid: u('grid.png'), sig: u('sig.png') };
}

// in-page helpers: build the two pages + items; expected boxes; a free spot to double-tap; the user point under a client point
const PAGE_JS = `window.__reg = {
  async build(gridUrl, sigUrl) {
    const A = window.__pdfstudio, S = A.S, st = A.state;
    const blob = await (await fetch(gridUrl)).blob();
    const input = document.querySelector('#fileImages'); const dt = new DataTransfer(); dt.items.add(new File([blob], 'grid.png', { type: 'image/png' }));
    input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    const wait = async (f, ms = 15000) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await new Promise(r => setTimeout(r, 100)); };
    await wait(() => [...document.querySelectorAll('#sheet .btn.primary')].some(b => !b.disabled && /Create PDF/.test(b.textContent)));
    [...document.querySelectorAll('#sheet .btn.primary')].find(b => /Create PDF/.test(b.textContent)).click();
    await wait(() => S.pages.length >= 1); await new Promise(r => setTimeout(r, 600));
    S.pages.push({ key: 'pblank', src: null, idx: 0, rot: 0, crop: null, blank: { w: 612, h: 792 }, objs: [] });
    st.emit('pages'); await new Promise(r => setTimeout(r, 500));
    const sb = await (await fetch(sigUrl)).blob(), bytes = new Uint8Array(await sb.arrayBuffer());
    S.assets.set('regsig', { id: 'regsig', bytes, mime: 'image/png', w: 300, h: 120, url: URL.createObjectURL(sb) });
    for (const e of S.pages) {
      const W = e.blank?.w || 612, H = e.blank?.h || 792, cx = W / 2, cy = H / 2;
      const t = { id: 'rt' + e.key, type: 'text', rot: 0, text: 'REG', family: 'sans', size: 28, color: '#e00000', bold: true, italic: false, rect: [0, 0, 1, 1] };
      const b = st.textBoxSize(t); t.rect = [cx - 120, cy + 60 - b.H, cx - 120 + b.W, cy + 60];
      e.objs.push(t,
        { id: 'rc' + e.key, type: 'shape', sub: 'ellipse', rect: [cx + 10, cy + 10, cx + 110, cy + 80], color: '#00b000', width: 4 },
        { id: 'ra' + e.key, type: 'line', arrow: true, pts: [cx - 120, cy - 20, cx - 20, cy - 70], color: '#0000e0', width: 4 },
        { id: 'rm' + e.key, type: 'marker', n: 7, rect: [cx + 60, cy - 60, cx + 84, cy - 36], rot: 0, color: '#ff00ff' },
        { id: 'rs' + e.key, type: 'stamp', rect: [cx - 40, cy - 130, cx + 60, cy - 96], rot: 0, label: 'APPROVED', subtext: '', color: '#ff8800', opacity: 1 },
        { id: 'rg' + e.key, type: 'image', asset: 'regsig', rot: 0, rect: [cx + 100, cy - 140, cx + 175, cy - 110], sig: 'sign' });
      A.viewer.redraw(e.key);
    }
    return S.pages.map(e => e.objs.length).join(',');
  },
  boxes(pi) {
    const { S, V } = window.__pdfstudio, e = S.pages[pi], pv = V.views.get(e.key), r = pv.el.getBoundingClientRect();
    const out = {}, put = (k, rect) => { const q = pv.vpRect(rect); out[k] = [r.left + q[0], r.top + q[1], r.left + q[2], r.top + q[3]]; };
    for (const o of e.objs) put(o.base ? 'photo' : o.type + (o.sub ? ':' + o.sub : '') + (o.sig ? ':sig' : ''), o.type === 'line' ? [Math.min(o.pts[0], o.pts[2]), Math.min(o.pts[1], o.pts[3]), Math.max(o.pts[0], o.pts[2]), Math.max(o.pts[1], o.pts[3])] : o.rect);
    const sc = V.scroller.getBoundingClientRect();
    // app UI floating over the page (toast, zoom pill, bars, page number): items under it can't be measured from pixels
    const occ = [...document.querySelectorAll('#toast, #zoomPill, #banner, #tray, #sheet, #tabs, #propbar, #toolstrip, #top, .pnum, #busy')].filter(el => {
      const cs = getComputedStyle(el); if (el.hidden || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.02) return false;
      const q = el.getBoundingClientRect(); return q.width > 0 && q.height > 0; }).map(el => { const q = el.getBoundingClientRect(); return [q.left - 3, q.top - 3, q.right + 3, q.bottom + 3]; });
    return { boxes: out, zoom: V.zoom, view: [sc.left, sc.top + 2, sc.right - 2, sc.bottom - 2], occ, dpr: devicePixelRatio };
  },
  edges() { const sc = window.__pdfstudio.V.scroller, mx = sc.scrollWidth - sc.clientWidth, my = sc.scrollHeight - sc.clientHeight;
    return { x: sc.scrollLeft <= 0.5 || sc.scrollLeft >= mx - 0.5, y: sc.scrollTop <= 0.5 || sc.scrollTop >= my - 0.5 }; },
  centre(pi) {
    const { S, V } = window.__pdfstudio, e = S.pages[pi], pv = V.views.get(e.key);
    const [vx, vy] = pv.vp.convertToViewportPoint((e.blank?.w || 612) / 2, (e.blank?.h || 792) / 2);
    V.scroller.scrollLeft = pv.el.offsetLeft + vx - V.scroller.clientWidth / 2; V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2;
  },
  user(pi, x, y) { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[pi].key).toUser(x, y); },
  pageAt(x, y) { // the page the app anchors a zoom to: the one under the point, else the nearest (same rule as the viewer)
    const { S, V } = window.__pdfstudio; let best = 0, bd = Infinity;
    S.pages.forEach((e, i) => { const b = V.views.get(e.key).el.getBoundingClientRect(); const d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0; if (d < bd) { bd = d; best = i; } });
    return best; },
  client(pi, u) { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[pi].key), [vx, vy] = pv.vp.convertToViewportPoint(u[0], u[1]), r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; },
  scCentre() { const r = window.__pdfstudio.V.scroller.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; },
  free(pi) { // a spot on the page, in view, well away from every item: double-tap target
    const { S, V } = window.__pdfstudio, e = S.pages[pi], pv = V.views.get(e.key), pr = pv.el.getBoundingClientRect(), sc = V.scroller.getBoundingClientRect();
    const bx = e.objs.filter(o => !o.base).map(o => { const q = pv.vpRect(o.type === 'line' ? [Math.min(o.pts[0], o.pts[2]), Math.min(o.pts[1], o.pts[3]), Math.max(o.pts[0], o.pts[2]), Math.max(o.pts[1], o.pts[3])] : o.rect); return [pr.left + q[0] - 45, pr.top + q[1] - 45, pr.left + q[2] + 45, pr.top + q[3] + 45]; });
    for (let fy = 0.5; fy < 1; fy += 0.05) for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) for (const sy of [1, -1]) {
      const x = sc.left + sc.width * fx, y = sc.top + sc.height * (sy > 0 ? fy : 1 - fy);
      if (x < pr.left + 10 || x > pr.right - 10 || y < pr.top + 10 || y > pr.bottom - 10 || y < sc.top + 50 || y > sc.bottom - 50) continue;
      if (!bx.some(b => x > b[0] && x < b[2] && y > b[1] && y < b[3])) return [x, y];
    }
    return null;
  },
  mark(pi) { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); pv.svg.__old = 1; },
  fresh(pi) { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); return !pv.svg.__old && pv.svg.isConnected; },
};`;

// ---------- engine adapters ----------
async function chromeEngine(mobile) {
  const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ bypassCSP: true, viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const cdp = mobile ? await ctx.newCDPSession(p) : null;
  await p.goto(BASE); await p.waitForSelector('.tile');
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
  return {
    name: `Chrome ${mobile ? 'phone touch' : 'desktop'}`, mobile, errs,
    js: (fn, ...args) => p.evaluate(([src, args]) => { return (0, eval)(src)(...args); }, [fn.toString(), args]),
    run: (src) => p.evaluate(src),
    shot: async (file) => { await p.screenshot({ path: file }); },
    click: async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); },
    dbl: async (x, y) => { if (mobile) { await p.touchscreen.tap(x, y); await sleep(90); await p.touchscreen.tap(x, y); } else await p.mouse.dblclick(x, y); },
    pinch: async (cx, cy, d0, d1) => {
      if (!mobile) { // desktop: ctrl + wheel, anchored at the pointer
        await p.mouse.move(cx, cy); const steps = 8, dy = -Math.log(d1 / d0) / 0.0025 / steps;
        await p.keyboard.down('Control'); for (let i = 0; i < steps; i++) { await p.mouse.wheel(0, dy); await sleep(30); } await p.keyboard.up('Control'); return;
      }
      const n = 12; await touch('touchStart', [[cx - d0 / 2, cy], [cx + d0 / 2, cy]]);
      for (let i = 1; i <= n; i++) { const d = d0 + (d1 - d0) * i / n; await touch('touchMove', [[cx - d / 2, cy], [cx + d / 2, cy]]); }
      await touch('touchEnd', []);
    },
    close: () => b.close(),
  };
}
async function webkitEngine() {
  const { session } = await import('./wd-webkit.mjs');
  const s = await session(Number(process.env.WD_PORT || 4444));
  await s.go(BASE); await sleep(1500);
  const errs = [];
  return {
    name: 'WebKit desktop', mobile: false, errs,
    js: (fn, ...args) => s.jsAsync(`const d = arguments[arguments.length - 1]; Promise.resolve((${fn.toString()})(...arguments[0])).then(d, e => d({ __err: e.message }));`, args),
    run: (src) => s.js(src),
    shot: async (file) => fs.writeFileSync(file, await s.shot()),
    click: (sel) => s.js(`document.querySelector(${JSON.stringify(sel)}).click()`),
    dbl: async (x, y) => s.actions([{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y), origin: 'viewport' }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }]),
    pinch: async (cx, cy, d0, d1) => s.jsAsync(`const [cx, cy, d0, d1] = arguments[0], done = arguments[arguments.length - 1];
      const sc = document.querySelector('#scroller');
      const ev = (type, d) => { const t = d == null ? [] : [new Touch({ identifier: 1, target: sc, clientX: cx - d / 2, clientY: cy }), new Touch({ identifier: 2, target: sc, clientX: cx + d / 2, clientY: cy })];
        sc.dispatchEvent(new TouchEvent(type, { touches: t, targetTouches: t, changedTouches: t, bubbles: true, cancelable: true })); };
      let touch = true; try { new TouchEvent('touchstart', { touches: [new Touch({ identifier: 9, target: sc, clientX: 0, clientY: 0 })] }); } catch { touch = false; }
      if (!touch) { // desktop WebKit has no touch: ctrl + wheel at the same point, the trackpad pinch path
        (async () => { const n = 8, dy = -Math.log(d1 / d0) / 0.0025 / n; for (let i = 0; i < n; i++) { sc.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, ctrlKey: true, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 40)); } done('wheel'); })();
        return; }
      (async () => { ev('touchstart', d0); for (let i = 1; i <= 12; i++) { ev('touchmove', d0 + (d1 - d0) * i / 12); await new Promise(r => setTimeout(r, 16)); } ev('touchend', null); done('touch'); })();`, [cx, cy, d0, d1]),
    close: () => s.quit(),
  };
}

// ---------- the run ----------
async function measure(E, pi, label) {
  await sleep(550);
  // FAULT=text|photo: negative control — nudge that layer a few px before the shot; the check must catch it
  if (process.env.FAULT && label !== 'start') await E.run(`document.querySelectorAll('${process.env.FAULT === 'text' ? '.ovl .obj-text' : '.ovl .obj-image'}').forEach(g => g.setAttribute('transform', 'translate(0 5)'))`);
  const g = await E.js((pi) => window.__reg.boxes(pi), pi);
  const file = `/tmp/zoom-${E.name.replace(/\W+/g, '')}-${pi}-${label.replace(/\W+/g, '')}.png`;
  await E.shot(file);
  const input = JSON.stringify({ png: file, scale: g.dpr, boxes: g.boxes, zoom: g.zoom, view: g.view, occ: g.occ }); fs.writeFileSync(file + '.json', input);
  const res = JSON.parse(execFileSync('python3', [path.join(HERE, 'regcheck.py')], { input }).toString());
  // the paint must sit at the same place inside each item's box as it did at 100% (in page units): catches any shift
  const ref = REF.get(E.name + pi);
  if (!ref) REF.set(E.name + pi, Object.fromEntries(Object.entries(res).filter(([, v]) => v.rel).map(([k, v]) => [k, v.rel])));
  else for (const [k, v] of Object.entries(res)) if (v.ok && v.rel && ref[k]) {
    const c = (q) => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2]; // centre of the paint: robust to anti-aliased ends
    const [a, b] = [c(v.rel), c(ref[k])], d = Math.hypot(a[0] - b[0], a[1] - b[1]) * g.zoom, lim = 3 + 0.8 * g.zoom;
    if (process.env.DEBUG_SHIFT && k === 'text') console.log(`   text shift ${d.toFixed(1)}px (limit ${lim.toFixed(1)}) at ${Math.round(g.zoom * 100)}%`);
    if (d > lim) { v.ok = false; v.why = `paint shifted ${d.toFixed(1)}px inside its box vs 100% (limit ${lim.toFixed(1)})`; }
  }
  const measured = Object.entries(res).filter(([, v]) => v.ok !== null), bad = measured.filter(([, v]) => !v.ok);
  return { zoom: g.zoom, measured, bad, file };
}
async function step(E, pi, page, label, act, anchor) {
  await E.js((pi) => window.__reg.mark(pi), pi);
  let before = null;
  if (anchor) { const ap = await E.js((x, y) => window.__reg.pageAt(x, y), anchor.from[0], anchor.from[1]); before = { ap, u: await E.js((pi, x, y) => window.__reg.user(pi, x, y), ap, anchor.from[0], anchor.from[1]) }; }
  const z0 = await E.js(() => window.__pdfstudio.V.zoom);
  await act();
  const m = await measure(E, pi, label);
  const fresh = await E.js((pi) => window.__reg.fresh(pi), pi);
  let anc = '';
  let ancOk = true;
  if (anchor) {
    const c = await E.js((pi, u) => window.__reg.client(pi, u), before.ap, before.u), ed = await E.js(() => window.__reg.edges());
    // an axis scrolled to its end (top of the document, page narrower than the view…) can't keep the point: the page is clamped/centred
    const to = anchor.to || anchor.from, dx = ed.x || anchor.yOnly ? 0 : c[0] - to[0], dy = ed.y ? 0 : c[1] - to[1], d = Math.hypot(dx, dy);
    ancOk = d <= 3; anc = `, point under ${anchor.what} moved ${d.toFixed(1)}px${ed.x || ed.y ? ` (${[ed.x && 'x', ed.y && 'y'].filter(Boolean).join('+')} at scroll end)` : ''}`;
  }
  const zoomed = Math.abs(m.zoom - z0) > 0.01;
  ok(zoomed && m.measured.length >= 2 && !m.bad.length && fresh && ancOk,
    `[${E.name} · ${page}] ${label}: ${Math.round(z0 * 100)}→${Math.round(m.zoom * 100)}% — ${m.measured.length} items measured${m.bad.length ? ', OFF: ' + m.bad.map(([k, v]) => `${k} (${v.why})`).join('; ') : ' all locked to the page'}${fresh ? '' : ', markup layer NOT rebuilt'}${anc}`);
}
async function runEngine(E, imgs) {
  await E.run(PAGE_JS);
  const built = await E.js((g, s) => window.__reg.build(g, s), imgs.grid, imgs.sig);
  ok(built === '7,6', `[${E.name}] photo page + ordinary page, text/circle/arrow/marker/stamp/signature on each (${built} items)`);
  for (const [pi, page] of [[0, 'photo page'], [1, 'ordinary page']]) {
    await E.js(async () => { await window.__pdfstudio.viewer.setZoom(1); });
    await E.js((pi) => window.__reg.centre(pi), pi); await sleep(300);
    const base = await measure(E, pi, 'start');
    ok(base.measured.length >= 4 && !base.bad.length, `[${E.name} · ${page}] at 100%: ${base.measured.length} items measured${base.bad.length ? ', OFF: ' + base.bad.map(([k, v]) => `${k} (${v.why})`).join('; ') : ', all in place'}`);
    // buttons: + ×3 (~195%), − ×6 (~51%), + ×3 (back to 100%), anchored at the view centre
    const c = await E.js(() => window.__reg.scCentre());
    const seq = [['+', '#zIn'], ['+', '#zIn'], ['+', '#zIn'], ['−', '#zOut'], ['−', '#zOut'], ['−', '#zOut'], ['−', '#zOut'], ['−', '#zOut'], ['−', '#zOut'], ['+', '#zIn'], ['+', '#zIn'], ['+', '#zIn']];
    for (let i = 0; i < seq.length; i++) await step(E, pi, page, `button ${seq[i][0]} (${i + 1}/12)`, () => E.click(seq[i][1]), { from: c, what: 'the centre' });
    const zb = await E.js(() => window.__pdfstudio.V.zoom);
    ok(Math.abs(zb - 1) < 0.01, `[${E.name} · ${page}] buttons came back to exactly 100% (${(zb * 100).toFixed(1)}%)`);
    // two very quick taps on +: they queue and compound (100 → 156%), the centre stays put
    await E.js((pi) => window.__reg.centre(pi), pi); await sleep(250);
    await step(E, pi, page, 'two quick + taps', async () => { await Promise.all([E.click('#zIn'), E.click('#zIn')]); }, { from: c, what: 'the centre' });
    const zq = await E.js(() => window.__pdfstudio.V.zoom);
    ok(Math.abs(zq - 1.5625) < 0.01, `[${E.name} · ${page}] quick taps compound: ${(zq * 100).toFixed(1)}% (want 156.3%)`);
    // pinch out (×2), pinch in (×0.5): the page point between the fingers stays between them
    await E.js(async () => { await window.__pdfstudio.viewer.setZoom(1); }); await E.js((pi) => window.__reg.centre(pi), pi); await sleep(250);
    const pc = await E.js(() => window.__reg.scCentre());
    await step(E, pi, page, 'pinch out', () => E.pinch(pc[0], pc[1], 80, 160), { from: pc, what: 'the fingers' });
    await step(E, pi, page, 'pinch in', () => E.pinch(pc[0], pc[1], 160, 80), { from: pc, what: 'the fingers' });
    // double-tap on a free spot: to fit-width, then zoom in at the finger
    await E.js(async () => { await window.__pdfstudio.viewer.setZoom(1); }); await E.js((pi) => window.__reg.centre(pi), pi); await sleep(250);
    for (const k of [1, 2]) {
      const f = await E.js((pi) => window.__reg.free(pi), pi);
      if (!f) { ok(false, `[${E.name} · ${page}] double-tap ${k}: no free spot in view`); continue; }
      const fit = await E.js(() => !!window.__pdfstudio.V.fit);
      await step(E, pi, page, `double-tap ${k} (${fit ? 'zoom in' : 'to fit width'})`, () => E.dbl(f[0], f[1]), { from: f, what: 'the finger', yOnly: !fit });
      await sleep(400);
    }
  }
  // zoom while typing (pinch with the keyboard up): the open text editor must stay on its text
  await E.js(async () => { await window.__pdfstudio.viewer.setZoom(1); }); await E.js(() => window.__reg.centre(1)); await sleep(250);
  const ed = () => E.js(() => { const { S, V, Panels } = window.__pdfstudio, e = S.pages[1], pv = V.views.get(e.key), o = e.objs.find(x => x.type === 'text');
    const ta = document.querySelector('.inl-ed'); if (!ta) return null; const a = ta.getBoundingClientRect(), r = pv.el.getBoundingClientRect(), q = pv.vpRect(o.rect);
    return { dx: a.left - (r.left + q[0]), dy: a.top - (r.top + q[1]), z: V.zoom, active: document.activeElement === ta }; });
  await E.js(() => { const { S, V, Panels } = window.__pdfstudio, e = S.pages[1]; Panels.openText(e.objs.find(x => x.type === 'text'), V.views.get(e.key)); });
  await sleep(300); const e0 = await ed();
  const pc2 = await E.js(() => window.__reg.scCentre());
  await E.pinch(pc2[0], pc2[1], 80, 140); await sleep(700);
  const e1 = await ed();
  ok(e0 && e1 && e1.active && Math.abs(e1.z - e0.z) > 0.1 && Math.abs(e1.dx - e0.dx * e1.z / e0.z) < 2 && Math.abs(e1.dy - e0.dy * e1.z / e0.z) < 2.5,
    `[${E.name}] zoom while typing: the editor stays on its text (${e0 && e1 ? `${Math.round(e0.z * 100)}→${Math.round(e1.z * 100)}%, offset ${e0.dx.toFixed(1)},${e0.dy.toFixed(1)} → ${e1.dx.toFixed(1)},${e1.dy.toFixed(1)} px, still typing: ${e1.active}` : 'editor did not open'})`);
  await E.run(`document.activeElement?.blur?.()`); await sleep(300);
  ok(!E.errs.length, `[${E.name}] no page errors ${E.errs.join(' | ')}`);
}

const imgs = makeImages();
if (ENGINE === 'webkit') { const E = await webkitEngine(); try { await runEngine(E, imgs); } finally { await E.close(); } }
else for (const mobile of (process.env.ONLY_MOBILE ? [process.env.ONLY_MOBILE === "1"] : [false, true])) { const E = await chromeEngine(mobile); try { await runEngine(E, imgs); } finally { await E.close(); } }
console.log(`\nzoom (${ENGINE}): ${results.filter(Boolean).length}/${results.length} passed`);
