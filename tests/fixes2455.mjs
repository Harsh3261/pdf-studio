// 2.45.5: Find & redact – several words, emails and phone numbers found across the pages, each listed with a tick; the
// ticked ones blacked out in one go and gone from the saved file; an unticked one kept. node tests/fixes2455.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2455'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const r = spawnSync('python3', ['-c', `
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/quote.pdf', pagesize=letter)
pages = [
 ['Quotation for ACME Hydraulics', 'Part ZX-4410 rod seal, unit price $12.40', 'Contact: buyer@acme-hyd.com, phone 519-555-0142', 'Delivery to the Kitchener plant'],
 ['ACME Hydraulics order notes', 'Second part ZX-4410 bore gauge', 'Ship by truck, phone (519) 555-0199', 'Inspection report attached'],
 ['Terms', 'Payment 30 days', 'Questions: sales@example.org', 'Signed for ACME Hydraulics'],
]
for lines in pages:
    c.setFont('Helvetica', 14)
    for i, t in enumerate(lines): c.drawString(72, 700 - i * 40, t)
    c.showPage()
c.save()
`], { encoding: 'utf8' }); if (r.status) { console.log(r.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
await p.setInputFiles('#fileOpen', `${OUT}/quote.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 3); await p.waitForTimeout(600);
await p.click('.tab[data-tab="edit"]'); ok(await p.isVisible('.tool[data-t="@findredact"]'), 'Edit has Find & redact');
await p.click('.tool[data-t="@findredact"]'); await p.waitForSelector('[data-fr="words"]');
await p.fill('[data-fr="words"]', 'ACME Hydraulics\nZX-4410');
await p.click('#sheet label.chk:has-text("Emails") input'); await p.click('#sheet label.chk:has-text("Phone numbers") input');
await p.click('[data-act="fr-find"]'); await p.waitForFunction(() => /found on/.test(document.querySelector('[data-fr="status"]').textContent), null, { timeout: 30000 });
const st = await p.textContent('[data-fr="status"]'); const n = await p.$$eval('[data-fr-hit]', x => x.length);
ok(n === 9 && /3 pages/.test(st), `all found: the name ×3, the part ×2, 2 emails, 2 phone numbers (${n}; "${st}")`);
// keep the name on the last page (a signature line): untick it
const kept = await p.evaluate(() => { const rows = [...document.querySelectorAll('[data-fr-hit]')]; const row = rows.find(r => /p\.3/.test(r.textContent) && /ACME Hydraulics/.test(r.querySelector('mark').textContent)); row.querySelector('input').click(); return !!row; });
ok(kept && /Black out 8/.test(await p.textContent('[data-act="fr-blackout"]')), 'one unticked: "Black out 8"');
await p.click('[data-act="fr-blackout"]'); await p.waitForTimeout(400);
const red = await p.evaluate(() => window.__pdfstudio.S.pages.map(e => e.objs.filter(o => o.type === 'redact').length));
ok(red[0] >= 4 && red[1] >= 3 && red[2] === 1, `blacked out on the pages (${JSON.stringify(red)})`);
ok(/8 blacked out on 3 pages/.test(await p.textContent('#toast')), 'it says so, and that they go when saved');
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok, [data-act="redact-ok"], .modal button', { timeout: 60000 });
if (await p.$('.modal button:has-text("Remove")')) await p.click('.modal button:has-text("Remove")');
await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await dl.saveAs(`${OUT}/out.pdf`);
const read = (pg) => { spawnSync('pdftoppm', ['-r', '150', '-f', String(pg), '-l', String(pg), '-png', '-singlefile', `${OUT}/out.pdf`, `${OUT}/p${pg}`]); return spawnSync('tesseract', [`${OUT}/p${pg}.png`, '-'], { encoding: 'utf8' }).stdout + spawnSync('pdftotext', ['-f', String(pg), '-l', String(pg), `${OUT}/out.pdf`, '-'], { encoding: 'utf8' }).stdout; };
const t1 = read(1), t2 = read(2), t3 = read(3);
ok(!/ACME|ZX-4410|buyer@|555-0142/.test(t1 + t2) && /Kitchener plant/.test(t1) && /Inspection report/.test(t2), 'saved: the name, part, email and phone gone from pages 1–2, the rest still there');
ok(!/sales@example/.test(t3) && /Signed for ACME Hydraulics/.test(t3), 'page 3: the email gone, the unticked name kept');
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close();
const f = results.filter(r => !r).length; console.log(`fixes2455: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
