// Turning balloons (2.40.2). node tests/rotballoon.mjs [base]  (uses /tmp/isir/drawing.pdf from isir.mjs)
// A balloon turns a quarter turn clockwise (Rotate); the Balloon tool can place new balloons turned 90/180/270° (a
// drawing printed sideways); after the page is rotated, "All upright" turns every balloon on it to read upright on
// screen again, "All ⟳" turns them all; Angle turns the number to any angle inside its circle (2.40.3). Saved: drawn turned (the number's text matrix) and turned again when reopened.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/isir'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
if (!fs.existsSync(`${OUT}/drawing.pdf`)) spawnSync('node', [new URL('./isir.mjs', import.meta.url).pathname, BASE]);
const text = (f, pg) => spawnSync('pdftotext', ['-layout', '-f', String(pg), '-l', String(pg), f, '-'], { encoding: 'utf8' }).stdout;

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const at = (pi, x, y) => p.evaluate(([pi, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(), sr = V.scroller.getBoundingClientRect(); if (r0.top + vy < sr.top + 90 || r0.top + vy > sr.bottom - 160) V.scroller.scrollTop += r0.top + vy - (sr.top + sr.height / 2); const r = pv.el.getBoundingClientRect(); return [r.left + vx, r.top + vy]; }, [pi, x, y]);
  const tapAt = async (pi, x, y) => { await at(pi, x, y); await p.waitForTimeout(150); const [qx, qy] = await at(pi, x, y); if (mobile) await p.touchscreen.tap(qx, qy); else await p.mouse.click(qx, qy); await p.waitForTimeout(350); };
  const done = async () => { await tap('#sheet [data-act="balloon-done"]'); await p.waitForSelector('#sheet', { state: 'hidden' }); };
  const labels = () => p.evaluate(() => { const { S, state } = window.__pdfstudio; return S.pages.flatMap(e => e.objs.filter(o => o.balloon)).map(o => state.bLabel(o)); });
  const place = async (pi, x, y, desc) => { await tapAt(pi, x, y); await p.waitForSelector('#sheet[data-kind="balloon"]', { timeout: 5000 }); const t = (await p.textContent('#sheetTitle')).trim(); if (desc) { await p.fill('#sheet [data-spec="desc"]', desc); await p.dispatchEvent('#sheet [data-spec="desc"]', 'input'); } await done(); return t; };
  await p.addInitScript(() => { window.showOpenFilePicker = undefined; try { localStorage.removeItem('pdfstudio.balloonLook'); } catch { } });
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="isir"]');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), tap('.tile[data-tile="isir"]')]);
  await fc.setFiles(`${OUT}/drawing.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(700);
  const rots = () => p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.balloon).map(o => o.rot || 0));
  const svgTurn = () => p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); return [...pv.el.querySelectorAll('svg g[transform^="matrix"]')].filter(g => g.querySelector('circle')).map(g => g.getAttribute('transform')); });
  ok((await place(0, 200, 450, 'Length')) === 'Balloon 1', `${tag} balloon 1 placed`);
  ok((await rots())[0] === 0, `${tag} placed upright (rot ${(await rots())[0]})`);
  await p.evaluate(() => window.__pdfstudio.setTool('select')); await p.waitForTimeout(200); await tapAt(0, 200, 450);
  await tap('#propbar [data-act="marker-rotate"]');
  ok((await rots())[0] === 270 && (await svgTurn()).some(t => /matrix\(-?0(\.0+)?[ ,]+-?1/.test(t) || /matrix\([^)]*\b-?1(\.0+)? /.test(t)), `${tag} Rotate: a quarter turn clockwise (rot ${(await rots())[0]}), drawn turned`);
  // any angle: the number turns inside the circle, clockwise as seen
  await p.evaluate(() => { const r = document.querySelector('#propbar input[aria-label="Angle"]'); r.value = 30; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  const tilt = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.balloon).tilt);
  const tt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); return [...pv.el.querySelectorAll('svg text[transform^="rotate"]')].map(t => t.getAttribute('transform')); });
  ok(tilt === -30 && tt.some(t => /rotate\(-30 /.test(t)), `${tag} Angle 30°: the number turned 30° clockwise inside its circle (tilt ${tilt}; ${tt[0]})`);
  // new balloons turned 90° for a drawing printed sideways
  await p.evaluate(() => window.__pdfstudio.setTool('balloon')); await p.waitForTimeout(200);
  await tap('#propbar [data-bturn="90"]');
  ok((await place(0, 300, 450, 'Bore')) === 'Balloon 2', `${tag} balloon 2 placed with “Turn 90°”`);
  ok((await rots())[1] === 270, `${tag} …turned 90° clockwise (rot ${(await rots())[1]})`);
  await tap('#propbar [data-bturn="0"]').catch(() => { });
  // the page rotated: every balloon upright again
  await p.evaluate(() => { const { S, state } = window.__pdfstudio; S.pages[0].rot = 90; state.emit('pages'); }); await p.waitForTimeout(800);
  await p.evaluate(() => window.__pdfstudio.setTool('select')); await p.waitForTimeout(200);
  const c1 = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.balloon); return [(o.rect[0] + o.rect[2]) / 2, (o.rect[1] + o.rect[3]) / 2]; });
  await tapAt(0, ...c1); await p.waitForTimeout(300);
  await tap('#propbar [data-act="balloons-upright"]');
  const up = await p.evaluate(() => { const { S, V, state } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); return state.effRot(S.pages[0], pv.meta); });
  ok((await rots()).every(r => r === up) && up !== 0, `${tag} page rotated: “All upright” turns every balloon to ${up} (${(await rots()).join(', ')})`);
  await tap('#propbar [data-act="balloons-rotate"]');
  ok((await rots()).every(r => r === (up + 270) % 360), `${tag} “All ⟳”: every balloon a quarter turn more (${(await rots()).join(', ')})`);
  await tap('#propbar [data-act="balloons-rotate"]'); const fin = (up + 180) % 360;
  // saved and reopened
  const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status.ok', { timeout: 30000 }); await p.click('#sheet [data-act="save-download"]');
  const f = `${OUT}/turned-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f); await p.click('#sheetClose');
  const cms = spawnSync('python3', ['-c', `import pikepdf
p=pikepdf.open('${f}'); n=0
for ops, op in pikepdf.parse_content_stream(p.pages[0]):
    if str(op)=='cm' and abs(float(ops[1]))>0.5: n+=1
print(n)`], { encoding: 'utf8' }).stdout.trim();
  ok(+cms >= 2, `${tag} saved: the balloons are drawn turned (${cms} turned drawings in the page)`);
  const tms = spawnSync('python3', ['-c', `import pikepdf, math
p=pikepdf.open('${f}'); out=[]
for ops, op in pikepdf.parse_content_stream(p.pages[0]):
    if str(op)=='Tm' and abs(float(ops[1]))>0.05 and abs(abs(float(ops[1]))-1)>0.05: out.append(round(math.degrees(math.asin(float(ops[1])))))
print(out)`], { encoding: 'utf8' }).stdout.trim();
  ok(/-?30/.test(tms), `${tag} saved: balloon 1's number drawn at its angle (text matrices turned ${tms}°)`);
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.setInputFiles('#fileOpen', f); await p.waitForTimeout(500);
  for (const lab of ['Open as new', 'Discard']) { const bt = await p.waitForSelector(`#modal:not([hidden]) #modalActions button:has-text("${lab}")`, { timeout: 2500 }).catch(() => null); if (bt) await bt.click(); }
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2 && window.__pdfstudio.S.pages[0].objs.some(o => o.balloon), null, { timeout: 20000 });
  ok(await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.some(o => o.balloon && o.tilt === -30)), `${tag} reopened: the angle kept`);
  ok((await rots()).every(r => r === fin), `${tag} reopened: still turned (${(await rots()).join(', ')})`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nrotballoon: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
