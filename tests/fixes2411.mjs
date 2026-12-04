// 2.41.1: a tap on a balloon opens its spec & results — with the Select tool and with the Balloon tool on
// (which used to stack a new balloon on top). A drag still moves it; a tap beside it still places a new one.
// node tests/fixes2411.mjs [base]   (uses /tmp/isir/drawing.pdf from isir.mjs)
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
if (!fs.existsSync('/tmp/isir/drawing.pdf')) spawnSync('node', [new URL('./isir.mjs', import.meta.url).pathname, BASE]);
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { window.showOpenFilePicker = undefined; });
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="isir"]');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.tile[data-tile="isir"]')]);
  await fc.setFiles('/tmp/isir/drawing.pdf'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(700);
  const at = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 90 || r0.top + vy > sr.bottom - 160) V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [x, y]);
  const tapAt = async (x, y) => { await at(x, y); await p.waitForTimeout(150); const [qx, qy] = await at(x, y); if (mobile) await p.touchscreen.tap(qx, qy); else await p.mouse.click(qx, qy); await p.waitForTimeout(450); };
  const st = () => p.evaluate(() => { const { S } = window.__pdfstudio; const sh = document.querySelector('#sheet'); return { n: S.pages[0].objs.filter(o => o.balloon).length, open: sh.offsetParent !== null && sh.dataset.kind === 'balloon', title: document.querySelector('#sheetTitle')?.textContent.trim() }; });
  const done = async () => { await p.click('#sheet [data-act="balloon-done"]'); await p.waitForSelector('#sheet', { state: 'hidden' }); await p.waitForTimeout(200); };
  await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.waitForTimeout(200);
  await tapAt(200, 450); await p.fill('#sheet [data-spec="desc"]', 'Length'); await p.dispatchEvent('#sheet [data-spec="desc"]', 'input'); await done();
  await tapAt(300, 450); await done();
  let s = await st(); ok(s.n === 2, `${tag} two balloons placed (${s.n})`);
  await tapAt(201, 451); s = await st();
  ok(s.n === 2 && s.open && s.title === 'Balloon 1', `${tag} Balloon tool, tap on balloon 1: its sheet opens, no new balloon (${JSON.stringify(s)})`);
  ok(await p.inputValue('#sheet [data-spec="desc"]') === 'Length', `${tag} …showing its own spec`);
  await done();
  await tapAt(250, 520); s = await st(); ok(s.n === 3 && s.title === 'Balloon 3', `${tag} Balloon tool, tap beside them: a new balloon 3 (${s.n})`); await done();
  await p.evaluate(() => window.__pdfstudio.setTool('select')); await p.waitForTimeout(250);
  await tapAt(300, 450); s = await st();
  ok(s.open && s.title === 'Balloon 2', `${tag} Select tool, one tap on balloon 2: its sheet opens (${JSON.stringify(s)})`);
  await done();
  // a drag moves it and opens nothing
  const [ax, ay] = await at(200, 450); await p.waitForTimeout(100);
  if (mobile) { const cdp = await ctx.newCDPSession(p); const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); await T('touchStart', ax, ay); for (let i = 1; i <= 8; i++) { await T('touchMove', ax + i * 5, ay); await p.waitForTimeout(20); } await T('touchEnd'); }
  else { await p.mouse.move(ax, ay); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(ax + i * 5, ay); await p.mouse.up(); }
  await p.waitForTimeout(400); s = await st();
  const cx = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.balloon && o.n === 1); return (o.rect[0] + o.rect[2]) / 2; });
  ok(!s.open && cx > 210, `${tag} drag balloon 1: moved (x ${cx.toFixed(0)}), no sheet`);
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await b.close();
}
const f = results.filter(r => !r).length; console.log(`fixes2411: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
