// 2.41.3: quick ballooning — Balloon tool “Spec sheet: Later”: each tap places the next balloon without its sheet (keep
// tapping); the dimension under it is still read from the drawing; a tap on a balloon opens its sheet; the choice is
// kept on the device; “Ask” brings the sheet back. node tests/balloonquick.mjs [base]  (uses /tmp/isir/drawing.pdf)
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
  await p.evaluate(() => localStorage.removeItem('pdfstudio.balloonAsk'));
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.tile[data-tile="isir"]')]);
  await fc.setFiles('/tmp/isir/drawing.pdf'); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(700);
  await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.waitForTimeout(300);
  const at = (x, y) => p.evaluate(([x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 90 || r0.top + vy > sr.bottom - 160) V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [x, y]);
  const tapAt = async (x, y) => { await at(x, y); await p.waitForTimeout(120); const [qx, qy] = await at(x, y); if (mobile) await p.touchscreen.tap(qx, qy); else await p.mouse.click(qx, qy); await p.waitForTimeout(400); };
  const st = () => p.evaluate(() => { const { S, state } = window.__pdfstudio; const sh = document.querySelector('#sheet'); return { n: S.pages[0].objs.filter(o => o.balloon).length, open: sh.offsetParent !== null && sh.dataset.kind === 'balloon', title: document.querySelector('#sheetTitle')?.textContent.trim(), spec: S.pages[0].objs.filter(o => o.balloon).map(o => o.spec.nom || '') }; });
  const press = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible' }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(300); };
  await press('#propbar [data-bask="false"]');
  await tapAt(330, 426); await tapAt(200, 300); await tapAt(450, 300);
  let s = await st();
  ok(s.n === 3 && !s.open, `${tag} Spec sheet: Later — three taps, three balloons, no sheet in the way (${s.n})`);
  await p.waitForTimeout(800); s = await st();
  ok(s.spec[0] === '25.00' || s.spec[0] === '25', `${tag} …the first one's dimension read from the drawing all the same (${JSON.stringify(s.spec)})`);
  const toastT = await p.textContent('#toast');
  ok(/placed/.test(toastT), `${tag} …each placing answered (“${toastT.trim().slice(0, 70)}”)`);
  await tapAt(200, 300); s = await st();
  ok(s.open && s.title === 'Balloon 2' && s.n === 3, `${tag} a tap on balloon 2 opens its sheet (no new balloon)`);
  await p.click('#sheet [data-act="balloon-done"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => localStorage.getItem('pdfstudio.balloonAsk')) === 'later', `${tag} the choice is kept on the device`);
  await press('#propbar [data-bask="true"]'); await tapAt(300, 250); s = await st();
  ok(s.open && s.title === 'Balloon 4', `${tag} Spec sheet: Ask — the next balloon opens its sheet again`);
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await b.close();
}
const f = results.filter(r => !r).length; console.log(`balloonquick: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
