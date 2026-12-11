// 2.44.6: the iPhone colour chooser on text kept closing when its RGB sliders were used or numbers typed. There the
// chooser's own number field takes the focus (the colour input loses it) and the chooser reports a settled colour
// while it is still open; the page moved the focus back to the text and rebuilt the bar, which pushed the chooser away.
// Here the same events are played: nothing may take the focus or rebuild the bar while the chooser is in use.
// node tests/fixes2446.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2446'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', [new URL('./flow-fixture.py', import.meta.url).pathname, `${OUT}/wi.pdf`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' })).newPage(); /* (the iPhone's way: its chooser) */ const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(500);
const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /^Clean the gauge/.test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 8, (L.rect[1] + L.rect[3]) / 2); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; });
await p.mouse.click(...pt); await p.waitForSelector('textarea'); await p.waitForTimeout(500);
// the iPhone's way: tap the colour well (chooser opens) → its sliders/number field take the focus (the colour input is
// blurred) → values arrive as input and change events, several times, while the chooser stays open
const session = (words) => p.evaluate(async (words) => {
  const ta = document.querySelector('textarea');
  if (words) { ta.focus(); ta.setSelectionRange(0, 5); document.dispatchEvent(new Event('selectionchange')); await new Promise(r => setTimeout(r, 150)); }
  const ci = document.querySelector('#propbar input[type=color]'); const d0 = window.__pdfstudio.state.undoDepth();
  ci.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); ci.focus(); ci.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 50));
  ci.blur(); // (the chooser's number field has the focus now)
  let stole = 0, gone = 0; const vals = ['#ff0000', '#ff4000', '#ff4020', '#c04020', '#204080'];
  for (const v of vals) {
    ci.value = v; ci.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 40));
    ci.dispatchEvent(new Event('change', { bubbles: true })); // (settled while still open: a typed number, a slider let go)
    await new Promise(r => setTimeout(r, 120));
    if (document.activeElement === document.querySelector('textarea')) stole++;
    if (!ci.isConnected) gone++;
  }
  const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit');
  return { stole, gone, steps: window.__pdfstudio.state.undoDepth() - d0, color: o?.color, spans: (o?.spans || []).map(s => s.c).filter(Boolean), open: !!document.querySelector('textarea') };
}, words);
const a = await session(false);
ok(a.stole === 0, `whole text: the focus never moved back to the text while the chooser was in use (${a.stole} times)`);
ok(a.gone === 0, `…the bar was not rebuilt under the chooser (${a.gone} times)`);
ok(a.color === '#204080' && a.steps <= 1, `…the text took the last colour (${a.color}), one undo step (${a.steps})`);
ok(a.open, '…the text is still open for typing');
const c = await session(true);
ok(c.stole === 0 && c.gone === 0, `words chosen: no focus moved (${c.stole}), no bar rebuilt (${c.gone})`);
ok(c.spans.includes('#204080') && c.steps <= 1, `…the chosen words took the last colour, one undo step (${c.steps})`);
// a preset colour dot still works as before (bar refreshed, back to the text)
const d = await p.evaluate(async () => { const sw = [...document.querySelectorAll('#propbar .sw[data-c]')].find(x => x.dataset.c !== 'null'); sw.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); sw.click(); await new Promise(r => setTimeout(r, 200)); const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit'); return { want: sw.dataset.c, color: o.color, spans: (o.spans || []).map(s => s.c) }; });
ok(d.color === d.want || d.spans.includes(d.want), `a preset colour dot still applies (${d.want})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2446: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
