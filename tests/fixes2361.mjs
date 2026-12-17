// 2.36.1 fixes from live testing. node tests/fixes2361.mjs [base]
// 2) Other apps' sticky notes and boxes saved without their own appearance are drawn on the page.
// 3) Batch leaves a Download button in its panel (some browsers block a download no tap started); a damaged file is
//    repaired and written in Batch.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2361'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
let r = sh('python3', ['-c', `
from reportlab.pdfgen import canvas
import pikepdf
c=canvas.Canvas('${OUT}/drawing.pdf',pagesize=(792,612)); c.setFont('Helvetica',10)
c.drawString(100,500,'Ø4.500/4.505'); c.drawString(300,500,'125.00 ±0.10'); c.drawString(500,500,'M12 x 1.75'); c.rect(50,50,692,512); c.showPage()
c.setFont('Helvetica',10); c.drawString(100,400,'Ø30 ±0.2'); c.save()
c=canvas.Canvas('${OUT}/base.pdf'); c.setFont('Helvetica',12)
for i in range(8): c.drawString(72,760-i*20,f'Body text line {i+1}')
c.save()
pdf=pikepdf.open('${OUT}/base.pdf'); p=pdf.pages[0]; A=pikepdf.Array; D=pikepdf.Dictionary; N=pikepdf.Name; S=pikepdf.String
ann=[D(Type=N.Annot,Subtype=N.Text,Rect=A([400,700,420,720]),Contents=S('Sticky from another app'),C=A([1,1,0]),F=28),
     D(Type=N.Annot,Subtype=N.Square,Rect=A([100,500,200,550]),C=A([0,0,1]),F=4),
     D(Type=N.Annot,Subtype=N.Circle,Rect=A([250,500,350,550]),C=A([1,0,0]),BS=D(W=2),F=4)]
p.obj.Annots=pdf.make_indirect(A([pdf.make_indirect(a) for a in ann])); pdf.save('${OUT}/annots.pdf')
b=open('${OUT}/drawing.pdf','rb').read(); open('${OUT}/cut.pdf','wb').write(b[:int(len(b)*0.85)])
`]);
if (r.status) { console.log(r.stderr); process.exit(1); }

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const at = (pi, x, y) => p.evaluate(([pi, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); pv.el.scrollIntoView({ block: 'center' }); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [pi, x, y]);
  const tapAt = async (pi, x, y) => { await at(pi, x, y); await p.waitForTimeout(200); const [qx, qy] = await at(pi, x, y); if (mobile) await p.touchscreen.tap(qx, qy); else await p.mouse.click(qx, qy); await p.waitForTimeout(400); };
  const open = async (f, n) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n, n, { timeout: 30000 }); await p.waitForTimeout(900); };
  const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 }); const st = (await p.textContent('.save-status')).trim(); if (!/Ready|Saved to Recents/.test(st)) return { err: st }; const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return { f }; };
  // 2) other apps' annotations without an appearance
  await open(`${OUT}/annots.pdf`, 1);
  const fx = await p.evaluate(() => ({ note: document.querySelectorAll('.page svg .fx-note').length, shapes: document.querySelectorAll('.page svg .fx-shape').length }));
  ok(fx.note === 1 && fx.shapes === 2, `${tag} another app's sticky note, box and ellipse (no appearance of their own) are drawn on the page (${fx.note} note, ${fx.shapes} shapes)`);
  // 3) Batch: download button; a damaged file repaired and written
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="batch"]');
  await tap('.tile[data-tile="batch"]'); await p.waitForSelector('#sheet[data-kind="batch"]');
  await p.setInputFiles('#sheet [data-batch="input"]', [`${OUT}/cut.pdf`, `${OUT}/base.pdf`]);
  await tap('#sheet [data-job="compress"]');
  const dl1 = p.waitForEvent('download', { timeout: 120000 }).catch(() => null);
  await tap('#sheet [data-act="batch-run"]');
  const mb = await Promise.race([p.waitForSelector('#modalActions button:has-text("Close")', { timeout: 120000 }).catch(() => null), dl1]);
  if (mb && mb.click) await mb.click().catch(() => { });
  await p.waitForSelector('#sheet [data-act="batch-download"]', { timeout: 60000 });
  const lines = await p.$$eval('#sheet [data-batch="progress"] li', ls => ls.map(l => l.textContent));
  ok(lines.every(l => /✓/.test(l)), `${tag} Batch: the damaged file is repaired and written too (${lines.join(' | ')})`);
  const btn = (await p.textContent('#sheet [data-act="batch-download"]')).trim();
  ok(/Download PDF (Vista|Studio) - compress - 2 files\.zip/.test(btn), `${tag} the panel keeps a “${btn}” button`);
  const [d2] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), (async () => { await tap('#sheet [data-act="batch-download"]'); const m2 = await p.waitForSelector('#modalActions button:has-text("Download")', { timeout: 3000 }).catch(() => null); if (m2) await m2.click(); })()]);
  ok(/\.zip$/.test(d2.suggestedFilename()), `${tag} tapping it downloads ${d2.suggestedFilename()}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nfixes2361: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
