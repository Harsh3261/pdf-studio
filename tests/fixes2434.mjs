// 2.43.4: text set right at the page's side, edited – its white cover never shows past the page's edge (a white tab
// beside the page, seen on a phone). node tests/fixes2434.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2434'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/e.pdf', pagesize=(612, 792))
c.setFont('Helvetica-Bold', 11); c.drawString(14, 760, 'Customer: EXAMPLE, SAMPLE NAME')
c.setFont('Helvetica', 11)
for i, t in enumerate(['Order: 1234', 'Date: Dec 01 2026', 'Phone: (000) 000-0000']): c.drawString(0, 740 - i * 16, t)
c.showPage(); c.save()`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const mobile of [false, true]) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/e.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(600);
  for (const re of ['^Customer', '^Order']) {
    const pt = await p.evaluate((re) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => new RegExp(re).test(l.str)); const [vx, vy] = pv.vp.convertToViewportPoint(L.x + 20, L.y + 3); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, re);
    if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
    await p.waitForSelector('textarea'); await p.evaluate(() => { const t = document.querySelector('textarea'); t.setSelectionRange(t.value.length, t.value.length); });
    await p.keyboard.insertText(' X'); await p.keyboard.press('Escape'); await p.waitForTimeout(700);
  }
  await p.evaluate(() => window.__pdfstudio.setTool('select')); await p.waitForTimeout(500);
  const out = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const pr = (pv.canvas || pv.el).getBoundingClientRect();
    const rs = [...pv.el.querySelectorAll('rect, image')].filter(r => r.classList.contains('te-cover') || /^#f/i.test(r.getAttribute('fill') || ''));
    return { n: rs.length, out: rs.map(r => { const b = r.getBoundingClientRect(); return Math.max(pr.left - b.left, pr.top - b.top, b.right - pr.right, b.bottom - pr.bottom); }).filter(d => d > 0.5) }; });
  ok(out.n >= 2 && !out.out.length, `${tag} two lines at the page's side edited: their covers stay on the page (${out.n} covers, past the edge: ${JSON.stringify(out.out)})`);
  ok(!errs.length, `${tag} no page errors ${errs.join('; ')}`);
  await ctx.close();
}
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2434: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
