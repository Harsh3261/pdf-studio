// 2.36.1 fixes from live testing. node tests/fixes2361.mjs [base]
// 1) ISIR balloons survive Save + reopen: the saved file carries their data; reopening brings them back as live
//    balloons (spec, measured values, label, look, place, ISIR header), the drawn copies stay hidden while they are
//    live, and saving again replaces the drawn copies (one set in the file, not two); deleting all balloons and
//    saving leaves none and no data. Other viewers see the balloons drawn (poppler text).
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
const balloonBlocks = (f) => { sh('qpdf', ['--qdf', '--object-streams=disable', f, `${f}.qdf`]); const t = fs.readFileSync(`${f}.qdf`, 'latin1'); return (t.match(/\/OC \/PSBalloons BDC/g) || []).length; };

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(120); };
  const at = (pi, x, y) => p.evaluate(([pi, x, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[pi].key); pv.el.scrollIntoView({ block: 'center' }); const [vx, vy] = pv.vp.convertToViewportPoint(x, y); const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [pi, x, y]);
  const tapAt = async (pi, x, y) => { await at(pi, x, y); await p.waitForTimeout(200); const [qx, qy] = await at(pi, x, y); if (mobile) await p.touchscreen.tap(qx, qy); else await p.mouse.click(qx, qy); await p.waitForTimeout(400); };
  const open = async (f, n) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n, n, { timeout: 30000 }); await p.waitForTimeout(900); };
  const save = async (name) => { await p.click('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 }); const st = (await p.textContent('.save-status')).trim(); if (!/Ready/.test(st)) return { err: st }; const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const f = `${OUT}/${name}`; await dl.saveAs(f); await p.click('#sheetClose').catch(() => { }); await p.waitForTimeout(200); return { f }; };
  const balloons = () => p.evaluate(() => window.__pdfstudio.S.pages.flatMap((e, pi) => e.objs.filter(o => o.balloon).map(o => ({ pi, label: window.__pdfstudio.state.bLabel(o), spec: o.spec, actual: o.actual, color: o.color, rect: o.rect.map(Math.round) }))));

  // 1) balloons round trip
  await open(`${OUT}/drawing.pdf`, 2);
  await p.evaluate(() => window.__pdfstudio.setTool('balloon'));
  for (const [pi, x, y] of [[0, 120, 503], [0, 330, 503], [1, 120, 403]]) {
    await tapAt(pi, x, y); await p.waitForSelector('#sheet[data-kind="balloon"]', { timeout: 6000 }); await p.waitForTimeout(400);
    await tap('#sheet [data-act="balloon-done"]'); await p.waitForTimeout(200);
  }
  await p.evaluate(() => { const { S } = window.__pdfstudio; const bs = S.pages.flatMap(e => e.objs.filter(o => o.balloon)); bs[0].actual = ['4.502', '4.503']; bs[1].actual = ['125.04']; bs[1].label = 'A1'; S.isir = { ...(S.isir || {}), part: 'AT582278', rev: 'C', inspector: 'H. Test' }; });
  const before = await balloons();
  ok(before.length === 3 && before[0].spec.kind === 'minmax' && before[0].spec.min === '4.500', `${tag} 3 balloons placed (Ø4.500/4.505 read as min / max)`);
  let s1 = await save(`b1-${mobile ? 't' : 'd'}.pdf`);
  ok(s1.f && balloonBlocks(s1.f) === 2, `${tag} saved: the balloons are drawn in the file (one group on each of the 2 pages) ${s1.err || ''}`);
  const txt = s1.f ? sh('pdftotext', [s1.f, '-']).stdout : '';
  ok(/\bA1\b/.test(txt) && /\b1\b/.test(txt), `${tag} other viewers see the balloons (pdftotext finds “1” and “A1”)`);
  await open(s1.f, 2);
  const after = await balloons();
  const same = after.length === 3 && after.every((x, i) => x.label === before[i].label && x.pi === before[i].pi && JSON.stringify(x.spec) === JSON.stringify(before[i].spec) && JSON.stringify(x.actual) === JSON.stringify(before[i].actual) && JSON.stringify(x.rect) === JSON.stringify(before[i].rect));
  ok(same, `${tag} reopened: the 3 balloons are back as live balloons, same labels, specs, measured values and places (${after.map(x => x.label).join(', ')})`);
  ok(/3 ISIR balloons from the last save are back/.test(await p.textContent('#toast')), `${tag} it says so: “${(await p.textContent('#toast')).trim().slice(0, 90)}…”`);
  ok(await p.evaluate(() => window.__pdfstudio.S.isir?.part === 'AT582278' && window.__pdfstudio.S.isir?.inspector === 'H. Test'), `${tag} the ISIR header (part no., inspector) is back too`);
  // the drawn copies are hidden while the balloons are live: move one; the page must not show the old ring where it was
  await p.evaluate(() => { const { S } = window.__pdfstudio; const o = S.pages[0].objs.find(x => x.balloon); o.rect = o.rect.map((v, i) => v + (i % 2 ? -60 : 0)); window.__pdfstudio.viewer.redrawAll(); });
  await p.waitForTimeout(500);
  const ring = await p.evaluate(async () => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); await new Promise(r => setTimeout(r, 300)); const cv = pv.el.querySelector('canvas'); const o0 = S.pages[0].objs.find(x => x.balloon); const r = o0.rect.map((v, i) => v + (i % 2 ? 60 : 0)); const [x0, y0] = pv.vp.convertToViewportPoint(r[0], r[3]), [x1, y1] = pv.vp.convertToViewportPoint(r[2], r[1]); const k = cv.width / cv.getBoundingClientRect().width; const d = cv.getContext('2d').getImageData(Math.round(x0 * k), Math.round(y0 * k), Math.max(1, Math.round((x1 - x0) * k)), Math.max(1, Math.round((y1 - y0) * k))).data; let red = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 90 && d[i + 2] < 90) red++; return red; });
  ok(ring < 5, `${tag} the drawn copy of a balloon is hidden while it is live (moved away: ${ring} red pixels left where it was)`);
  let s2 = await save(`b2-${mobile ? 't' : 'd'}.pdf`);
  ok(s2.f && balloonBlocks(s2.f) === 2 && (sh('pdftotext', [s2.f, '-']).stdout.match(/\bA1\b/g) || []).length === 1, `${tag} saved again: still one set of balloons in the file (not stacked)`);
  await open(s2.f, 2);
  ok((await balloons()).length === 3, `${tag} and they come back again`);
  await p.evaluate(() => { const { S } = window.__pdfstudio; for (const e of S.pages) e.objs = e.objs.filter(o => !o.balloon); window.__pdfstudio.viewer.redrawAll(); });
  let s3 = await save(`b3-${mobile ? 't' : 'd'}.pdf`);
  ok(s3.f && balloonBlocks(s3.f) === 0 && !/PDFStudioData/.test(fs.readFileSync(s3.f, 'latin1')) && !/\bA1\b/.test(sh('pdftotext', [s3.f, '-']).stdout), `${tag} all balloons deleted and saved: none left drawn, no data left`);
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
  ok(/Download PDF Studio - compress - 2 files\.zip/.test(btn), `${tag} the panel keeps a “${btn}” button`);
  const [d2] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), (async () => { await tap('#sheet [data-act="batch-download"]'); const m2 = await p.waitForSelector('#modalActions button:has-text("Download")', { timeout: 3000 }).catch(() => null); if (m2) await m2.click(); })()]);
  ok(/\.zip$/.test(d2.suggestedFilename()), `${tag} tapping it downloads ${d2.suggestedFilename()}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nfixes2361: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
