// 2.46.4: editing a line of a searchable scan (a picture of the page with its words as an invisible text layer): the
// saved line hides the words in the picture (the cover stays – the invisible words being taken out is not enough), is
// set in a real font (the layer's own font has missing letters), and the old words leave the text layer.
// node tests/fixes2464.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2464'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const mk = spawnSync('python3', [new URL('./fixes2464-fixture.py', import.meta.url).pathname, `${OUT}/s.pdf`], { encoding: 'utf8' }); if (mk.status) { console.log(mk.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true, serviceWorkers: 'block' });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/s.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
await p.evaluate(() => { window.__pdfstudio.setTab('edit'); window.__pdfstudio.setTool('edittext'); });
await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key)?.lines?.length; }, null, { timeout: 20000 });
await p.waitForFunction(() => window.__pdfstudio.S.pages[0].hiddenText === true, null, { timeout: 10000 }).catch(() => { });
ok(await p.evaluate(() => window.__pdfstudio.S.pages[0].hiddenText) === true, 'the page is known as a searchable scan (picture + invisible words)');
const o = await p.evaluate(async () => { const { S, V, Panels } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => /plug gauge showed/.test(l.str));
  Panels.editLine(pv, L); await new Promise(r => setTimeout(r, 400)); const ta = document.querySelector('textarea'); ta.focus(); ta.select(); const x = S.pages[0].objs.find(o => o.type === 'textedit'); return { kind: x.srcFont.kind, family: x.family, rect: L.rect }; });
ok(o.kind !== 'pdf', `retyped in a real font, not the invisible layer's own (${o.kind}, ${o.family})`);
await p.keyboard.type('Plug gauge passed today'); await p.keyboard.press('Escape'); await p.waitForTimeout(600);
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
const txt = spawnSync('pdftotext', [`${OUT}/out.pdf`, '-'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ');
ok(/Plug gauge passed today/.test(txt) && !/slight wear/.test(txt) && /All seven gauges/.test(txt), 'saved text: the new line once, the old words gone, the other lines still searchable');
// the old words in the picture are hidden: where the old line ran on past the new one, only paper is left
spawnSync('pdftoppm', ['-r', '72', '-gray', '-singlefile', `${OUT}/out.pdf`, `${OUT}/out`]);
const pgm = fs.readFileSync(`${OUT}/out.pgm`); const hdr = pgm.toString('latin1', 0, 40).split(/\s+/); const W = +hdr[1], H = +hdr[2], off = pgm.length - W * H;
const dark = (x0, y0, x1, y1) => { let n = 0; for (let y = Math.round(792 - y1); y < Math.round(792 - y0); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) if (pgm[off + y * W + x] < 140) n++; return n; };
const [x0, y0, x1, y1] = o.rect, tail = dark(x0 + 200, y0 + 1, x1 - 2, y1 - 1), other = dark(72, 650 - 48 - 12, 300, 650 - 48 + 2);
ok(tail === 0 && other > 50, `the old words in the picture are covered (dark pixels where the old line ran on: ${tail}; another line, untouched: ${other})`);
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2464: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
