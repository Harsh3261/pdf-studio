// 2.43.5: editing text keeps the screen still. On a phone-sized screen: a paragraph already in view opens without the
// page moving; typing keeps the line typed on in view (the screen moves only when that line would be hidden – by just
// enough, never the whole box); with less room (the keyboard up), the line typed on stays above it. node tests/fixes2435.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2435'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', [new URL('./flow-fixture.py', import.meta.url).pathname, `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await ctx.addInitScript(() => { try { localStorage.removeItem('pdfstudio.editBy'); } catch { } });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
// zoomed in so the paragraph text is big enough to type on the page (not the docked box)
await p.evaluate(() => { document.querySelector('#zoomIn, [data-act="zoom-in"]'); });
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(500);
// zoom with the + button until the text is large enough
for (let i = 0; i < 6; i++) { const big = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); return (pv.lines.find(l => /^Parts that read/.test(l.str))?.size || 10) * V.zoom >= 13; }); if (big) break; await p.keyboard.press('Control+Equal'); await p.waitForTimeout(600); }
console.log('zoom', await p.evaluate(() => window.__pdfstudio.V.zoom));
const lineAt = (re) => p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 20, L.y + 3); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re);
// put the paragraph in the middle of the screen
await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /^Parts that read/.test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x, L.y); V.scroller.scrollTop = pv.el.offsetTop + vy - 300; V.scroller.scrollLeft = pv.el.offsetLeft + vx - 20; });
await p.waitForTimeout(400);
const st0 = await p.evaluate(() => window.__pdfstudio.V.scroller.scrollTop);
const docked = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return (V.views.get(S.pages[0].key).lines.find(l => /^Parts that read/.test(l.str))?.size || 10) * V.zoom < 12; });
{ const pt = await lineAt('^Parts that read'); console.log('tap at', pt, await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e?.tagName + '.' + e?.className?.baseVal + e?.className; }, pt)); await p.touchscreen.tap(...pt); } await p.waitForSelector('textarea', { timeout: 4000 }).catch(async () => { await p.screenshot({ path: '/tmp/f2435.png' }); }); await p.waitForTimeout(600);
const st1 = await p.evaluate(() => window.__pdfstudio.V.scroller.scrollTop);
ok(!docked && Math.abs(st1 - st0) < 2, `a paragraph already in view opens on the page without the screen moving (${st0} → ${st1}${docked ? ', docked' : ''})`);
const caret = () => p.evaluate(() => { const ta = document.querySelector('textarea'); const m = document.createElement('div'); const cs = getComputedStyle(ta);
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'whiteSpace', 'overflowWrap', 'textAlign', 'textIndent', 'paddingTop', 'paddingLeft', 'paddingRight', 'boxSizing']) m.style[k] = cs[k];
  Object.assign(m.style, { position: 'fixed', left: '-9999px', width: ta.clientWidth + 'px' }); m.textContent = ta.value.slice(0, ta.selectionEnd); const s = document.createElement('span'); s.textContent = '​'; m.append(s); document.body.append(m);
  const r = ta.getBoundingClientRect(), y = r.top + s.offsetTop - ta.scrollTop; m.remove(); const main = document.querySelector('#main').getBoundingClientRect(), pb = document.querySelector('#propbar');
  const bottom = Math.min(main.bottom, pb && !pb.hidden ? pb.getBoundingClientRect().top : 1e9); return { y, top: main.top, bottom, boxTop: r.top, boxBottom: r.bottom }; });
await p.evaluate(() => { const t = document.querySelector('textarea'); t.setSelectionRange(t.value.length, t.value.length); });
await p.waitForTimeout(300); const stEnd = await p.evaluate(() => window.__pdfstudio.V.scroller.scrollTop);
for (let i = 0; i < 14; i++) { await p.keyboard.insertText(' and then a few more words are typed on to the end of this paragraph'); await p.waitForTimeout(120); }
await p.waitForTimeout(700);
let c = await caret();
ok(c.y > c.top && c.y < c.bottom, `typing many lines: the line typed on stays in view (caret ${c.y.toFixed(0)} between ${c.top.toFixed(0)} and ${c.bottom.toFixed(0)})`);
ok(c.boxTop < c.top || c.boxBottom <= c.bottom, `…the screen followed the typing, not the whole box (box ${c.boxTop.toFixed(0)}–${c.boxBottom.toFixed(0)})`);
// less room, as with the keyboard up: the window made shorter – the line typed on stays above its bottom
await p.setViewportSize({ width: 390, height: 500 }); await p.waitForTimeout(900);
await p.keyboard.insertText(' more'); await p.waitForTimeout(700);
c = await caret();
ok(c.y > c.top && c.y < c.bottom, `with less room (the keyboard up): the line typed on still in view (caret ${c.y.toFixed(0)}, room ${c.top.toFixed(0)}–${c.bottom.toFixed(0)})`);
// moving the caret to the start: the screen goes to it only if it is hidden
await p.evaluate(() => { const t = document.querySelector('textarea'); t.setSelectionRange(0, 0); t.dispatchEvent(new Event('input')); });
await p.waitForTimeout(600); c = await caret();
ok(c.y > c.top - 2 && c.y < c.bottom, `the caret moved to the start: its line in view (${c.y.toFixed(0)})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2435: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
