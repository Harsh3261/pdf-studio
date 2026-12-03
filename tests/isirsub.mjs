// Balloon labels (2.28): sub-balloons and your own labels. node tests/isirsub.mjs [base]  (uses /tmp/isir/drawing.pdf from isir.mjs)
// Balloon tool options: Next: N / Sub: 2a / Custom. Sub-balloons of the last number count a, b, c; Custom labels
// (A1) count up by themselves (A2); any balloon's label can be typed in its sheet (2x). Deleting a numbered balloon
// closes the numbers up and its sub-balloons follow (3a → 2a); custom labels stay. Table and exported ISIR list
// them in order 1, 2, 2a, 2b … with the labels on the drawing too.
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
  ok(await p.isVisible('#propbar [data-bmode="next"]') && /Next: 1/.test(await p.textContent('#propbar [data-bmode="next"]')), `${tag} Balloon tool options: Next / Sub / Custom (“${(await p.textContent('#propbar [data-bmode="next"]')).trim()}”)`);
  ok((await place(0, 200, 450, 'Length')) === 'Balloon 1' && (await place(0, 300, 450, 'Bore')) === 'Balloon 2', `${tag} 1 and 2 placed`);
  // sub-balloons of 2
  await tap('#propbar [data-bmode="sub"]');
  ok(/Sub: 2a/.test(await p.textContent('#propbar [data-bmode="sub"]')), `${tag} Sub offers 2a (the last number's first sub-balloon)`);
  const s1 = await place(0, 400, 450, 'Bore – position'), s2 = await place(0, 450, 450, 'Bore – finish');
  ok(s1 === 'Balloon 2a' && s2 === 'Balloon 2b', `${tag} sub-balloons count up: ${s1}, ${s2}`);
  // custom labels count up
  await tap('#propbar [data-bmode="custom"]');
  await p.fill('#propbar [data-bmode-label]', 'A1'); await p.dispatchEvent('#propbar [data-bmode-label]', 'input');
  const c1 = await place(0, 200, 300, 'Note A1'), c2 = await place(0, 260, 300, 'Note A2');
  ok(c1 === 'Balloon A1' && c2 === 'Balloon A2' && await p.inputValue('#propbar [data-bmode-label]') === 'A3', `${tag} custom labels count up: ${c1}, ${c2}, next A3`);
  // back to numbers: the next is 3; on page 2
  await tap('#propbar [data-bmode="next"]');
  ok((await place(1, 300, 450, 'Thread')) === 'Balloon 3', `${tag} Next: back to numbers → 3`);
  // a label typed in a balloon's sheet
  await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.balloon && o.n === 1); window.__b1 = o.id; });
  await tap('#propbar [data-bmode="next"]');
  await p.evaluate(() => window.__pdfstudio.Panels.action('isir')); await p.waitForSelector('#sheet[data-kind="isir"]');
  const rows = await p.$$eval('.isir-row', r => r.map(x => x.dataset.balloon));
  ok(JSON.stringify(rows) === JSON.stringify(['1', '2', '2a', '2b', '3', 'A1', 'A2']), `${tag} table order: ${rows.join(', ')}`);
  await tap('.isir-row[data-balloon="1"]'); await p.waitForSelector('#sheet[data-kind="balloon"]');
  await p.fill('#sheet [data-spec="label"]', '1x'); await p.dispatchEvent('#sheet [data-spec="label"]', 'input');
  ok((await p.textContent('#sheetTitle')).trim() === 'Balloon 1x', `${tag} typing a label renames it (Balloon 1x)`);
  await p.fill('#sheet [data-spec="label"]', ''); await p.dispatchEvent('#sheet [data-spec="label"]', 'input');
  ok((await p.textContent('#sheetTitle')).trim() === 'Balloon 1', `${tag} emptying it goes back to the number`);
  await done();
  // delete 1: numbers close up, sub-balloons follow, custom stay
  await p.evaluate(() => { const { S, state } = window.__pdfstudio; state.checkpoint(); const e = S.pages[0]; e.objs = e.objs.filter(o => o.id !== window.__b1); state.emit('objs', e.key); });
  await p.waitForTimeout(300);
  const after = await labels();
  ok(['1', '1a', '1b', '2', 'A1', 'A2'].every(l => after.includes(l)) && after.length === 6, `${tag} 1 deleted: ${after.sort().join(', ')} (2 → 1, 2a → 1a, 3 → 2; A1, A2 kept)`);
  const drawn = await p.evaluate(() => [...document.querySelectorAll('.page svg text')].map(t => t.textContent).filter(t => /^(\d+[a-z]?|A\d)$/.test(t)));
  ok(['1a', '1b', 'A1'].every(l => drawn.includes(l)), `${tag} the labels are drawn on the page (${[...new Set(drawn)].sort().join(', ')})`);
  // export
  await p.evaluate(() => window.__pdfstudio.Panels.action('isir')); await p.waitForSelector('#sheet[data-kind="isir"]');
  const dl = p.waitForEvent('download', { timeout: 40000 }); await tap('#sheet [data-act="isir-export"]');
  const mb = await p.waitForSelector('#modalActions button:has-text("Download")', { timeout: mobile ? 30000 : 4000 }).catch(() => null); if (mb) await mb.click();
  const f = `${OUT}/sub-${mobile ? 't' : 'd'}.pdf`; await (await dl).saveAs(f);
  const t = text(f, 3), rowsT = [...t.matchAll(/^\s*(\S+)\s+(Length|Bore|Note|Thread)/gm)].map(m => m[1]);
  ok(JSON.stringify(rowsT) === JSON.stringify(['1', '1a', '1b', '2', 'A1', 'A2']), `${tag} ISIR table rows: ${rowsT.join(', ')}`);
  const d1 = text(f, 1);
  ok(/\b1a\b/.test(d1) && /\bA2\b/.test(d1), `${tag} the drawing page carries the labels (1a, A2)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nisirsub: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
