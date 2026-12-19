// 3.4.1 / 1.11.1: what the third test round found (Muse and Gemini).
//  – “Unsaved work found” must be SEEN, not only be there (Vista's scenery was painted over it); a 250-letter name stays inside the Save panel
//  – a line tapped while the page is still being drawn (Safari takes longer): opened once it is, in the scan's look; the boxes keep their lines
//  – a decimal point the engine passes over is put back (25.4 was read as 254); Vista: balloons on a scanned drawing
// node tests/reports3.mjs [base]          (PW=/path/to/a/webkit/adapter runs it in Safari's engine)
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/', HERE = path.dirname(new URL(import.meta.url).pathname), F = (n) => `${HERE}/files/${n}`, OUT = `/tmp/reports3${new URL(BASE).port}`; fs.mkdirSync(OUT, { recursive: true });
let good = 0, bad = 0; const ok = (c, m) => { c ? good++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); }, errs = [];
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
// is it painted? the same place with and without it must differ
const seen = async (p, sel) => {
  const r = await p.locator(sel).first().boundingBox().catch(() => null); if (!r) return 0; const v = p.viewportSize(), clip = { x: Math.max(0, r.x), y: Math.max(0, r.y), width: Math.min(r.width, v.width - r.x), height: Math.min(r.height, v.height - r.y) }; if (clip.width < 5 || clip.height < 5) return 0;
  const set = (o) => p.evaluate(([s, o]) => { document.querySelector(s).style.opacity = o; }, [sel, o]); const A = `${OUT}/s1.png`, B = `${OUT}/s2.png`; await p.screenshot({ path: A, clip }); await set('0'); await p.waitForTimeout(250); await p.screenshot({ path: B, clip }); await set('');
  return +spawnSync('python3', ['-c', 'import sys\nfrom PIL import Image,ImageChops\na,b=[Image.open(x).convert("L") for x in sys.argv[1:3]]\nh=ImageChops.difference(a,b.resize(a.size)).histogram();print(sum(h[12:])/sum(h))', A, B], { encoding: 'utf8' }).stdout;
};
const open = async (p, f) => { await p.setInputFiles('#fileOpen', f); await p.waitForFunction(() => window.__pdfstudio.S.pages.length); };
const editing = (p) => p.evaluate(() => { const A = window.__pdfstudio, o = A.S.pages[0].objs.find(o => o.id === A.S.editingId); return o && { text: o.text, scan: !!o.scan?.on, color: o.color, boxes: o.comb ? o.comb.bars.length - 1 : 0, it: (o.scan?.lines || []).flatMap(l => l.ws.filter(w => (w.st ? w.st[1] : o.italic)).map(w => w.t)).join(' '), up: (o.scan?.lines || []).flatMap(l => l.ws.filter(w => !(w.st ? w.st[1] : o.italic)).map(w => w.t)).join(' ') }; });
for (const mobile of [false, true]) for (const scheme of ['dark', 'light']) {
  const T = `[${mobile ? 'phone' : 'desktop'} ${scheme}]`, ctx = await b.newContext({ ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 800 } }), colorScheme: scheme, serviceWorkers: 'block' });
  let p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio); await p.evaluate((s) => { const k = Object.keys(localStorage).find(k => /theme/i.test(k)); if (k) localStorage.setItem(k, s); document.documentElement.dataset.theme = s; }, scheme);
  await open(p, F('nine.pdf')); await p.waitForTimeout(900);
  if (scheme === 'dark') {
    await p.evaluate(() => window.__pdfstudio.Panels.openSave()); const name = p.locator('input[aria-label="File name"]'); await name.fill('W'.repeat(250)); await p.waitForTimeout(400);
    const n = await p.evaluate(() => { const e = document.querySelector('[data-name-note]'), r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(), z = e.closest('#sheet,.sheet,.panel') || e.parentElement, s = z.getBoundingClientRect(); return { shown: !e.hidden, right: q.right, edge: s.right, sw: z.scrollWidth - z.clientWidth, w: innerWidth }; });
    ok(n.shown && n.right <= n.edge + 1 && n.right <= n.w && n.sw <= 1, `${T} the note about a 250-letter name stays inside the Save panel (${Math.round(n.right)} of ${Math.round(n.edge)})`); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
  }
  await p.evaluate(async () => { const A = window.__pdfstudio; A.Panels.action('delpage'); }).catch(() => { }); await p.waitForTimeout(400);
  if (await p.evaluate(() => window.__pdfstudio.S.pages.length) === 9) { await p.evaluate(() => window.__pdfstudio.setTab('pages')); await p.waitForTimeout(400); await p.locator('button', { hasText: 'Delete page' }).first().click({ force: true }); }
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 8); await p.waitForTimeout(2600); await p.close(); p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('[data-recover]', { timeout: 15000 }).catch(() => { }); await p.waitForTimeout(700);
  const s = await seen(p, '[data-recover]'); ok(s > 0.08, `${T} “Unsaved work found” can be seen on the start screen (${(s * 100).toFixed(0)}% of its place is painted)`);
  const hit = await p.evaluate(() => { const e = document.querySelector('[data-act="recover-restore"]'), r = e?.getBoundingClientRect(); return !!r && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }); ok(hit, `${T} …and its Restore button can be pressed`);
  await ctx.close();
}
// tapped before the page is drawn
for (const mobile of [false, true]) {
  const T = mobile ? '[phone]' : '[desktop]', ctx = await b.newContext({ ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : { viewport: { width: 1280, height: 900 } }), serviceWorkers: 'block' });
  for (const [x, y, what] of [[66, 513, 'boxes'], [100, 690, 'band'], [300, 637, 'slant']]) {
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio);
    await p.evaluate(() => { window.__pdfstudio.setTool?.('edittext'); window.__slow = 1; }); await open(p, F('scan-form.pdf')); await p.waitForFunction(() => { const A = window.__pdfstudio, pv = A.V.views.get(A.S.pages[0].key); return pv?.vp; });
    // the drawing held back by 1.5 s, as a slow phone does
    await p.evaluate(() => { const A = window.__pdfstudio, pv = A.V.views.get(A.S.pages[0].key); pv.release(); const pg = pv.meta.page, r = pg.render.bind(pg); pg.render = (o) => { const t = r(o), q = t.promise.then(() => new Promise(z => setTimeout(z, 1500))); return { promise: q, cancel: () => t.cancel(), get separateAnnots() { return t.separateAnnots; } }; }; pv.render(); A.setTool('edittext'); });
    await p.waitForTimeout(300); const at = await p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [a, c] = pv.vp.convertToViewportPoint(x, y), r = pv.el.getBoundingClientRect(); return [r.left + a, r.top + c, pv.drawn]; }, [x, y]);
    mobile ? await p.touchscreen.tap(at[0], at[1]) : await p.mouse.click(at[0], at[1]);
    await p.waitForFunction((w) => { const A = window.__pdfstudio, o = A.S.pages[0].objs.find(o => o.id === A.S.editingId); return o && (w === 'boxes' ? o.comb : o.scan?.on); }, what, { timeout: 20000 }).catch(() => { }); const o = await editing(p), light = o && parseInt(o.color.slice(1, 3), 16);
    ok(!at[2], `${T} (${what}: tapped while the page was not drawn yet)`);
    if (what === 'boxes') ok(o?.boxes === 30 && o.text === 'Martina', `${T} a name in boxes opens as letters in boxes, not as their lines (“${o?.text}”, ${o?.boxes})`);
    if (what === 'band') ok(o?.scan && light > 200, `${T} white words in a black band stay white (${o?.color})`);
    if (what === 'slant') ok(/Tenant's Notice/.test(o?.it) && /^You must use the Tenant Form N9/.test(o?.up), `${T} slanted words told from upright ones (slanted: ${o?.it})`);
    await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.close();
  }
  await ctx.close();
}
// short of memory, Safari hands back an empty canvas without a word: noticed, and drawn again
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio); await open(p, F('scan-form.pdf')); await p.waitForTimeout(1200);
  await p.evaluate(() => { const A = window.__pdfstudio, pv = A.V.views.get(A.S.pages[0].key), pg = pv.meta.page, r = pg.render.bind(pg); let n = 0; window.__empty = () => n; pv.canvas.width = pv.canvas.width; pg.render = (o) => { const t = r(o), bad = n++ % 2 === 0; return { promise: t.promise.then(() => { if (bad) { const g = o.canvasContext; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height); g.restore(); } }), cancel: () => t.cancel(), get separateAnnots() { return t.separateAnnots; } }; }; A.setTool('edittext'); });
  await p.waitForTimeout(900); const at = async (x, y) => { const q = await p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio, pv = V.views.get(S.pages[0].key), [a, c] = pv.vp.convertToViewportPoint(x, y), r = pv.el.getBoundingClientRect(); return [r.left + a, r.top + c]; }, [x, y]); await p.mouse.click(...q); };
  await at(66, 513); await p.waitForFunction(() => { const A = window.__pdfstudio; return A.S.pages[0].objs.find(o => o.id === A.S.editingId)?.comb; }, null, { timeout: 20000 }).catch(() => { }); const o = await editing(p); ok(o?.boxes === 30 && o.text === 'Martina', `a canvas that came back empty is noticed and drawn again (“${o?.text}”, ${o?.boxes} boxes)`);
  await p.evaluate(() => { const t = document.querySelector('.inl-ed'); t?.focus(); t?.setSelectionRange(0, t.value.length); }); await p.keyboard.insertText('Samantha'); await p.waitForTimeout(400); await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  const s = await p.evaluate(async () => { const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (let i = 0; i < o.bytes.length; i += 8192) t += String.fromCharCode(...o.bytes.subarray(i, i + 8192)); return btoa(t); }); fs.writeFileSync(`${OUT}/e.pdf`, Buffer.from(s, 'base64'));
  const d = +spawnSync('python3', ['-c', `import subprocess,sys
from PIL import Image,ImageChops
def pg(p,o): subprocess.run(['pdftoppm','-r','150','-png','-singlefile',p,o],stderr=subprocess.DEVNULL); return Image.open(o+'.png').convert('L')
a,b=pg(sys.argv[1],'${OUT}/ea'),pg(sys.argv[2],'${OUT}/eb'); k=150/72; H=a.height; q=tuple(round(v) for v in (60*k,H-521*k,170*k,H-508*k)); h=ImageChops.difference(a.crop(q),b.crop(q)).histogram(); print(sum(h[60:])/sum(h))`, F('scan-form.pdf'), `${OUT}/e.pdf`], { encoding: 'utf8' }).stdout;
  ok(d > 0.01, `…and the new letters are in the saved copy (${(d * 100).toFixed(1)}% of the row changed)`); await ctx.close();
}
// decimal points: a picture of numbers, read as a page
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio);
  const r = await p.evaluate(async () => {
    const Prep = await import(new URL('js/ocrprep.js', location.href)), out = []; await document.fonts.load('40px "Arimo"');
    for (const [seen, read] of [['25.4', '254'], ['101.62', '10162'], ['1.5', '15'], ['.250', '250'], ['254', '254'], ['12 345', '12345'], ['10.00', '10.00'], ['3.125', '3125']]) {
      const c = document.createElement('canvas'); c.width = 420; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 420, 120); g.fillStyle = '#222'; g.font = '40px "Arimo"'; g.fillText(seen, 60, 80);
      const pre = await Prep.prepare(c), w = g.measureText(seen).width, x0 = seen[0] === '.' ? 60 + g.measureText('.').width : 60; out.push([seen, Prep.points([{ text: read, confidence: 90, bbox: { x0, y0: 51, x1: 60 + w, y1: 81 }, symbols: [] }], pre)[0].text]);
    } return out;
  });
  ok(r.every(([a, z]) => z === a.replace(' ', '')), `a point the reading passed over is put back, none is made up (${r.map(x => x.join('→')).join(', ')})`);
  if (await p.evaluate(() => !!window.__pdfstudio.Isir || !!document.querySelector('script[src*="vista"]') || /Vista/.test(document.title))) {
    await open(p, F('scanned-drawing.pdf')); await p.waitForTimeout(700); let n = 0, all = 0; const wrong = [];
    for (const [x, y, v] of [[112, 143.2, '10.00'], [247, 143.2, '25.4'], [382, 143.2, '12.5'], [517, 143.2, '5.0'], [652, 143.2, '50.80'], [112, 353.2, '3.2'], [247, 353.2, '45'], [382, 353.2, 'M12'], [517, 353.2, '0.750'], [652, 353.2, '100.0']]) for (const [dx, dy] of [[0, 0], [-34, 0], [0, -16], [24, -8]]) {
      const g = await p.evaluate(async ([x, y]) => { const I = await import(new URL('js/isir.js', location.href)), r = await I.readDimension(window.__pdfstudio.S.pages[0], x, y); return r && [r.text, String(r.spec?.nom || r.spec?.max || '')]; }, [x + dx, 612 - y - dy]); all++; if (g && (v === 'M12' ? /M12x1\.5/.test(g[0]) : g[1] === v)) n++; else wrong.push(`${v} (${dx}, ${dy}): ${g}`);
    }
    ok(n >= all - 1, `balloons on and beside the dimensions of a scanned drawing: ${n} of ${all} right ${wrong.join('; ')}`);
  }
  await ctx.close();
}
ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close(); console.log(`\nreports3: ${good}/${good + bad} passed`); process.exit(bad ? 1 : 0);
