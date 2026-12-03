// 2.40.1: a black & white scan on a device without the memory for the twice-size picture is made at the photo's own
// size instead of failing. node tests/fixes2401.mjs [base]
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const r = await p.evaluate(async () => {
  const P = window.__pdfstudio, w = 1200, h = 1550, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#222'; g.font = '28px sans-serif'; for (let i = 0; i < 30; i++) g.fillText('Bore diameter 25.000 mm measured at receiving ' + i, 60, 80 + i * 44);
  const flat = g.getImageData(0, 0, w, h), out = {};
  // normal: twice the size
  let res = await P.Scan.pushScanPage(flat, 'bw', 0.5, 0.5, { scroll: false });
  let a = P.S.assets.get(P.S.pages.at(-1).objs[0].asset); out.normal = [a.w, a.h];
  // this device cannot encode the big picture (as when memory runs out): the photo's own size, no error
  const tb = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, ...x) { if (this.width > w) return cb(null); return tb.call(this, cb, ...x); };
  try { await P.Scan.pushScanPage(flat, 'bw', 0.5, 0.5, { scroll: false }); a = P.S.assets.get(P.S.pages.at(-1).objs[0].asset); out.low = [a.w, a.h, a.bw]; }
  catch (e) { out.err = String(e.message || e); } finally { HTMLCanvasElement.prototype.toBlob = tb; }
  out.pages = P.S.pages.length; return out;
});
ok(r.normal[0] === 2400, `black & white normally made at twice the photo's size (${r.normal.join('×')})`);
ok(!r.err && r.low && r.low[0] === 1200 && r.low[2] && r.pages === 2, `no memory for that: made at the photo's own size instead of failing (${r.low?.join('×') || r.err})`);
ok(!errs.length, `no page errors ${errs.join(' | ')}`);
await b.close();
const fl = results.filter(x => !x).length; console.log(`\nfixes2401: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
