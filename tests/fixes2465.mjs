// 2.46.5: an edited line of a scan – the cover is made from the picture under it (shading and grain carried across,
// not one flat colour), and the retyped line follows the scan's slant. Saved file checked: across the cover's edges
// the paper's tone runs on (a flat cover on shaded paper jumps). node tests/fixes2465.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2465'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const mk = spawnSync('python3', [new URL('./fixes2465-fixture.py', import.meta.url).pathname, `${OUT}/s.pdf`], { encoding: 'utf8' }); if (mk.status) { console.log(mk.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true, serviceWorkers: 'block' });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/s.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
await p.evaluate(() => { window.__pdfstudio.setTab('edit'); window.__pdfstudio.setTool('edittext'); });
await p.waitForFunction(() => window.__pdfstudio.S.pages[0].ocr, null, { timeout: 120000 }); await p.waitForTimeout(800);
const o = await p.evaluate(async () => { const { S, V, Panels, state } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); window.__pdfstudio.setTool('edittext'); await new Promise(r => setTimeout(r, 500));
  const L = state.ocrLines(S.pages[0]).find(l => /plug gauge/.test(l.str)); Panels.editLine(pv, L); await new Promise(r => setTimeout(r, 400));
  const ta = document.querySelector('textarea'); ta.focus(); ta.select(); const x = S.pages[0].objs.find(o => o.type === 'textedit'); return { tilt: x.tilt, patch: !!x.coverImg, cover: x.cover, shown: !!document.querySelector('.ovl image') }; });
ok(o.tilt > 1.4 && o.tilt < 2.6, `the retyped line follows the scan's slant (tilt ${o.tilt}°, the scan is turned 2°)`);
ok(o.patch && o.shown, 'the cover is made from the picture under it, and shown so on the page');
await p.keyboard.type('Plug gauge passed'); await p.keyboard.press('Escape'); await p.waitForTimeout(600);
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
const imgs = spawnSync('pdfimages', ['-list', `${OUT}/out.pdf`], { encoding: 'utf8' }).stdout.trim().split('\n').length - 2;
ok(imgs >= 2, `saved: the cover is a picture in the file (${imgs} images: the scan and the cover)`);
spawnSync('pdftoppm', ['-r', '100', '-gray', '-singlefile', `${OUT}/out.pdf`, `${OUT}/out`]);
const pgm = fs.readFileSync(`${OUT}/out.pgm`); const hdr = pgm.toString('latin1', 0, 40).split(/\s+/); const W = +hdr[1], off = pgm.length - W * +hdr[2], k = W / 612;
const at = (x, y) => pgm[off + Math.round((792 - y) * k) * W + Math.round(x * k)];
// along the cover's top and bottom edges, past the new words (paper only): inside vs just outside
const [x0, y0, x1, y1] = o.cover; let jump = 0, n = 0;
for (let x = x0 + (x1 - x0) * 0.55; x < x1 - 3; x += 2) for (const [yi, yo] of [[y1 - 1.2, y1 + 1.2], [y0 + 1.2, y0 - 1.2]]) { const a = at(x, yi), c = at(x, yo); if (a > 120 && c > 120) { jump += Math.abs(a - c); n++; } }
jump = n ? jump / n : 99;
ok(jump < 9, `saved: the paper's tone runs on across the cover's edges (average step ${jump.toFixed(1)} grey levels; a flat cover on this shading steps far more)`);
const txt = spawnSync('pdftotext', [`${OUT}/out.pdf`, '-'], { encoding: 'utf8' }).stdout;
ok(/Plug gauge passed/.test(txt) && !/slight wear/.test(txt), 'saved: the new words are real text, the old ones gone');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2465: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
