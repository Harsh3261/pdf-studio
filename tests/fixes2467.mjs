// 2.46.6: a scan saved as a PDF (a picture only) can be adjusted like a page scanned here: Adjust makes it a picture
// page and its look evens out a shadow; Undo puts the PDF page back; a page with text of its own still says no.
// node tests/fixes2467.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2467'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const mk = spawnSync('python3', [new URL('./fixes2467-fixture.py', import.meta.url).pathname, `${OUT}/s.pdf`], { encoding: 'utf8' }); if (mk.status) { console.log(mk.stderr); process.exit(1); }
spawnSync('python3', ['-c', `from reportlab.pdfgen import canvas\nc = canvas.Canvas('${OUT}/t.pdf'); c.drawString(72, 720, 'A typed page.'); c.save()`]);
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: 'block' });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const paper = (f) => { spawnSync('pdftoppm', ['-r', '40', '-gray', '-singlefile', f, `${OUT}/m`]); const pgm = fs.readFileSync(`${OUT}/m.pgm`); const h = pgm.toString('latin1', 0, 40).split(/\s+/); const W = +h[1], H = +h[2], off = pgm.length - W * H; const at = (fx, fy) => { const v = []; for (let y = Math.round(fy * H) - 3; y < Math.round(fy * H) + 3; y++) for (let x = Math.round(fx * W) - 3; x < Math.round(fx * W) + 3; x++) v.push(pgm[off + y * W + x]); v.sort((a, b) => a - b); return v[v.length >> 1]; }; return [at(0.06, 0.8), at(0.94, 0.8)]; };
const [l0, r0] = paper(`${OUT}/s.pdf`);
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/s.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
await p.evaluate(() => window.__pdfstudio.Panels.action('lookpage'));
const opened = await p.waitForSelector('#sheet [data-act="look-apply"]', { timeout: 20000 }).then(() => true, () => false);
const st = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; return { src: e.src, base: !!e.objs.find(o => o.base), scan: !!e.scan }; });
ok(opened && !st.src && st.base, 'Adjust on a scan saved as a PDF: it opens (the page is now a picture page)');
await p.click('#sheet [data-act="look-apply"]'); await p.waitForFunction(() => window.__pdfstudio.S.pages[0].look, null, { timeout: 30000 }).catch(() => { });
ok(await p.evaluate(() => !!window.__pdfstudio.S.pages[0].look), `applied (look: ${await p.evaluate(() => window.__pdfstudio.S.pages[0].look?.mode)})`);
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`); await p.keyboard.press('Escape');
const [l1, r1] = paper(`${OUT}/out.pdf`);
ok(Math.abs(r0 - l0) > 50 && Math.abs(r1 - l1) < 20 && l1 > 200, `saved: the shadow is evened out (paper left/right ${l0}/${r0} → ${l1}/${r1})`);
// undo: the PDF page again
await p.evaluate(() => { document.activeElement?.blur?.(); }); await p.keyboard.press('Control+z'); await p.waitForTimeout(300); await p.keyboard.press('Control+z'); await p.waitForTimeout(600);
ok(await p.evaluate(() => !!window.__pdfstudio.S.pages[0].src), 'Undo puts the PDF page back');
// a typed page: still not a picture
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/t.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
await p.evaluate(() => window.__pdfstudio.Panels.action('lookpage')); await p.waitForTimeout(1200);
ok(/text and drawings of its own/.test(await p.textContent('#toast')) && !!(await p.evaluate(() => window.__pdfstudio.S.pages[0].src)), 'a typed page: Adjust says it is not a picture, and leaves it as it is');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2467: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
