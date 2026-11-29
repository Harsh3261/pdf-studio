// Copy text / Save as .txt, Recent files, Page size. Desktop + phone touch. node tests/basics.mjs [base]
// Copy text: the document's text as it will be saved (added text included), This page / All pages, Copy (clipboard),
//   Save as .txt (file contents), pictures (scans) reported as having no text.
// Recent: opening and saving put a file on the start screen's list (name, pages, thumbnail), one tap reopens it, it
//   survives a reload, at most 8, remove one, clear, turn off (and back on).
// Page size: Letter → A4 for all pages (content and existing text scaled and centred exactly, form field moved with its
//   value kept, own marks moved), This page only, Keep size (warns about cutting), landscape stays landscape, rotated
//   page, photo page, Undo, protected file and Photo Report refused with a message.
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import('/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/basics'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' }).stdout;
const A4 = [595.28, 841.89];

// fixtures: text PDF with a form field; landscape; rotated; many small ones for Recent
{
  const d = await PL.PDFDocument.create(), f = await d.embedFont(PL.StandardFonts.Helvetica);
  const p1 = d.addPage([612, 792]); p1.drawText('Alpha line one', { x: 72, y: 700, size: 14, font: f }); p1.drawText('Second line here', { x: 72, y: 680, size: 14, font: f });
  const tf = d.getForm().createTextField('inspector'); tf.addToPage(p1, { x: 72, y: 600, width: 200, height: 24 });
  const p2 = d.addPage([612, 792]); p2.drawText('Beta page two', { x: 300, y: 100, size: 14, font: f });
  fs.writeFileSync(`${OUT}/text.pdf`, await d.save());
  const l = await PL.PDFDocument.create(), fl = await l.embedFont(PL.StandardFonts.Helvetica); const lp = l.addPage([792, 612]); lp.drawText('Wide page', { x: 72, y: 500, size: 14, font: fl });
  const rp = l.addPage([612, 792]); rp.drawText('Turned page', { x: 72, y: 700, size: 14, font: fl }); rp.setRotation(PL.degrees(90));
  fs.writeFileSync(`${OUT}/landrot.pdf`, await l.save());
  for (let i = 1; i <= 9; i++) { const x = await PL.PDFDocument.create(); x.addPage([612, 792]).drawText('File ' + i, { x: 72, y: 700, size: 20, font: await x.embedFont(PL.StandardFonts.Helvetica) }); fs.writeFileSync(`${OUT}/f${i}.pdf`, await x.save()); }
  const enc = execFileSync('qpdf', ['--encrypt', 'u1', 'o1', '256', '--', `${OUT}/text.pdf`, `${OUT}/locked.pdf`]);
}
execFileSync('python3', ['-c', `from PIL import Image, ImageDraw\nim = Image.new('RGB', (1200, 1600), (230, 230, 225)); ImageDraw.Draw(im).rectangle([100, 100, 1100, 300], fill=(40, 40, 40)); im.save('${OUT}/scan.jpg', quality=90)`]);

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.replace(/\/$/, '') });
  await ctx.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = undefined; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  const tap = async (sel) => { if (mobile) await p.tap(sel); else await p.click(sel); };
  const modalPick = async (re, ms = 2000) => { try { await p.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: ms }); } catch { return false; } for (const bt of await p.$$('#modalActions button')) if (re.test(await bt.textContent())) { await bt.click(); return true; } return false; };
  const open = async (f, n) => { await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.setInputFiles('#fileOpen', f); await modalPick(/Open as new/); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length === n, n, { timeout: 15000 }); await p.waitForTimeout(400); };
  const home = async () => { await p.evaluate(() => { window.__pdfstudio.S.dirty = false; document.querySelector('#sheetClose')?.click(); document.querySelector('#btnHome').click(); }); await modalPick(/Close|Discard|Leave/, 800); await p.waitForSelector('.tile', { state: 'visible' }); await p.waitForTimeout(400); };
  const saveTo = async (name) => {
    await tap('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 });
    await p.fill('#sheet input[aria-label="File name"]', name.replace(/\.pdf$/, ''));
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); const out = `${OUT}/${mobile ? 'm-' : 'd-'}${name}`; await dl.saveAs(out); await p.click('#sheetClose').catch(() => { }); return out;
  };

  // ---------- Copy text ----------
  await open(`${OUT}/text.pdf`, 2);
  await p.evaluate(() => { window.__pdfstudio.setTab('edit', true); window.__pdfstudio.setTool('text'); });
  { const pt = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); V.scroller.scrollTop = pv.el.offsetTop; const r = pv.el.getBoundingClientRect(); return [r.left + r.width * 0.15, r.top + r.height * 0.5]; }); if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt); }
  await p.waitForTimeout(300); await p.keyboard.type('Added note'); await p.evaluate(() => { document.activeElement?.blur(); window.__pdfstudio.Panels.commitInline?.(); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.__pdfstudio.setTab('export', true));
  await p.evaluate(() => window.__pdfstudio.Panels.action('copytext'));
  await p.waitForSelector('#sheet .txt-out', { timeout: 15000 });
  const t1 = await p.inputValue('#sheet .txt-out');
  ok(/Alpha line one/.test(t1) && /Second line here/.test(t1) && /Added note/.test(t1) && /Beta page two/.test(t1) && /— Page 2 —/.test(t1), `${tag} Copy text shows the whole document as it will be saved, your added text included (${t1.length} characters)`);
  await tap('#sheet [data-v="this"]');
  const t2 = await p.inputValue('#sheet .txt-out');
  ok(/Alpha line one/.test(t2) && !/Beta page two/.test(t2), `${tag} "This page" → only page 1's text`);
  await tap('#sheet [data-v="all"]'); await tap('#sheet [data-act="copy-text"]'); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText().catch(e => 'ERR ' + e.message));
  ok(clip === t1 && /Copied [\d,]+ characters/.test(await p.textContent('#toast')), `${tag} Copy puts exactly that text on the clipboard – "${await p.textContent('#toast')}"`);
  if (!mobile) {
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#sheet [data-act="save-txt"]')]); const f = `${OUT}/doc.txt`; await dl.saveAs(f);
    const txt = fs.readFileSync(f, 'utf8');
    ok(dl.suggestedFilename() === 'text.txt' && txt.includes('Alpha line one\r\n') && txt.includes('Beta page two'), `${tag} Save as .txt → ${dl.suggestedFilename()} with the same text (Windows line ends, ${txt.length} bytes)`);
  } else {
    // phones that can share files get the save/share sheet; others download straight away
    const dlp = p.waitForEvent('download', { timeout: 4000 }).catch(() => null);
    await tap('#sheet [data-act="save-txt"]');
    const m = await p.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelector('#modal').textContent, null, { timeout: 4000 }).then(h => h.jsonValue()).catch(() => '');
    const dl = m ? null : await dlp;
    ok(/text\.txt/.test(m) || dl?.suggestedFilename() === 'text.txt', `${tag} Save as .txt delivers "text.txt" (${m ? 'save/share sheet' : 'downloaded'})`); if (m) await modalPick(/Close/);
  }
  await p.click('#sheetClose').catch(() => { });

  // ---------- Page size ----------
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.formValues[S.pages[0].src + '|inspector'] = 'QA check'; });
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[0].objs.push({ id: 'mk1', type: 'shape', sub: 'rect', rect: [300, 300, 400, 380], color: '#e5383b', fill: null, width: 4, opacity: 1, rot: 0 }); window.__pdfstudio.state.emit('objs', S.pages[0].key); });
  await p.evaluate(() => window.__pdfstudio.Panels.action('pagesize')); await p.waitForSelector('#sheet [data-act="pagesize-apply"]');
  const hint = await p.textContent('#sheet .hint');
  ok(/2 × Letter/.test(hint) && await p.getAttribute('#sheet [data-v="a4"]', 'aria-pressed') === 'true', `${tag} Page size opens on A4 for a Letter document: "${hint}"`);
  await tap('#sheet [data-act="pagesize-apply"]'); await p.waitForTimeout(900);
  const m1 = await p.evaluate(async () => { const { S, state } = window.__pdfstudio; const out = []; for (const e of S.pages) { const m = await state.pageMeta(e); out.push(m.view.map(v => +v.toFixed(2))); } return { views: out, mk: S.pages[0].objs.find(o => o.id === 'mk1').rect.map(v => +v.toFixed(2)), toast: document.querySelector('#toast').textContent, fv: Object.entries(S.formValues).filter(([k]) => k.startsWith(S.pages[0].src)).map(([, v]) => v) }; });
  const s = Math.min(A4[0] / 612, A4[1] / 792), ty = (A4[1] - 792 * s) / 2, tx = (A4[0] - 612 * s) / 2;
  const exp = [300 * s + tx, 300 * s + ty, 400 * s + tx, 380 * s + ty];
  ok(m1.views.every(v => Math.abs(v[2] - A4[0]) < 0.05 && Math.abs(v[3] - A4[1]) < 0.05) && /2 pages are now A4/.test(m1.toast), `${tag} both pages are now A4 on screen (${m1.views.map(v => v.slice(2).join('×')).join(', ')}) – "${m1.toast}"`);
  ok(m1.mk.every((v, i) => Math.abs(v - exp[i]) < 0.05), `${tag} your rectangle scaled ×${s.toFixed(4)} and centred with the page (${m1.mk.join(', ')})`);
  ok(m1.fv.includes('QA check'), `${tag} the typed form value stays with the field`);
  const outA4 = await saveTo('a4.pdf');
  const info = sh('pdfinfo', ['-f', '1', '-l', '2', outA4]);
  const bbox = sh('pdftotext', ['-bbox', '-f', '1', '-l', '1', outA4, '-']), am = /<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>Alpha<\/word>/.exec(bbox);
  const ax = am ? +am[1] : NaN, ayTop = am ? +am[2] : NaN;
  const expX = 72 * s + tx;
  ok(/Page\s+1 size:\s+595\.2\d? x 841\.8\d?/.test(info) && /Page\s+2 size:\s+595\.2\d? x 841\.8\d?/.test(info), `${tag} saved PDF: both pages A4 (595.28 × 841.89 pt)`);
  ok(Math.abs(ax - expX) < 1.2, `${tag} saved PDF: the original text moved and scaled exactly – "Alpha" now starts at x ${ax?.toFixed(2)} (expected ${expX.toFixed(2)})`);
  const fld = JSON.parse(execFileSync('node', ['-e', `
const PL = require('/home/claude/deps/node_modules/pdf-lib/cjs/index.js'); const fs = require('fs');
(async () => { const d = await PL.PDFDocument.load(fs.readFileSync('${outA4}')); const f = d.getForm().getTextField('inspector'); const r = f.acroField.getWidgets()[0].getRectangle(); console.log(JSON.stringify({ v: f.getText(), r })); })();`]).toString());
  const er = [71.5 * s + tx, 599.5 * s + ty, 201 * s, 25 * s]; // the field's own box in the original file: 71.5, 599.5, 201 × 25 (pdf-lib adds its border)
  ok(fld.v === 'QA check' && Math.abs(fld.r.x - er[0]) < 0.6 && Math.abs(fld.r.y - er[1]) < 0.6 && Math.abs(fld.r.width - er[2]) < 0.6, `${tag} saved PDF: the form field moved with its page (${fld.r.x.toFixed(1)}, ${fld.r.y.toFixed(1)}, ${fld.r.width.toFixed(1)} wide) and still holds "${fld.v}"`);
  await (mobile ? p.evaluate(() => document.querySelector('#btnUndo').click()) : p.click('#btnUndo')); await p.waitForTimeout(700);
  const u = await p.evaluate(async () => { const { S, state } = window.__pdfstudio; return { v: (await state.pageMeta(S.pages[0])).view, mk: S.pages[0].objs.find(o => o.id === 'mk1').rect }; });
  ok(u.v[2] === 612 && u.v[3] === 792 && u.mk.join() === '300,300,400,380', `${tag} Undo: back to Letter, rectangle back where it was`);
  // this page only, keep size (warns: A4 is narrower)
  await p.evaluate(() => window.__pdfstudio.Panels.action('pagesize')); await p.waitForSelector('#sheet [data-act="pagesize-apply"]');
  await tap('#sheet [data-v="this"]'); await tap('#sheet [data-v="keep"]'); await tap('#sheet [data-act="pagesize-apply"]');
  const warned = await p.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelector('#modal').textContent, null, { timeout: 3000 }).then(h => h.jsonValue()).catch(() => '');
  ok(/cut off/.test(warned), `${tag} Keep its size on a narrower page warns first: "${warned.replace(/\s+/g, ' ').slice(0, 90)}…"`);
  await modalPick(/Cut edges/); await p.waitForTimeout(900);
  const k = await p.evaluate(async () => { const { S, state } = window.__pdfstudio; const a = await state.pageMeta(S.pages[0]), b = await state.pageMeta(S.pages[1]); return { a: a.view.map(v => +v.toFixed(2)), b: b.view, mk: S.pages[0].objs.find(o => o.id === 'mk1').rect.map(v => +v.toFixed(2)) }; });
  ok(Math.abs(k.a[2] - A4[0]) < 0.05 && k.b[2] === 612, `${tag} This page only: page 1 is A4, page 2 stays Letter`);
  ok(Math.abs(k.mk[0] - (300 + (A4[0] - 612) / 2)) < 0.05 && Math.abs(k.mk[2] - k.mk[0] - 100) < 0.05, `${tag} Keep its size: rectangle not scaled, only centred (${k.mk.join(', ')})`);
  // landscape + rotated
  await open(`${OUT}/landrot.pdf`, 2);
  await p.evaluate(() => window.__pdfstudio.Panels.action('pagesize')); await p.waitForSelector('#sheet [data-act="pagesize-apply"]'); await tap('#sheet [data-v="a4"]'); await tap('#sheet [data-act="pagesize-apply"]'); await p.waitForTimeout(900);
  const lr = await saveTo('landrot-a4.pdf'); const li = sh('pdfinfo', ['-f', '1', '-l', '2', lr]);
  ok(/Page\s+1 size:\s+841\.8\d? x 595\.2\d?/.test(li), `${tag} a landscape page stays landscape (A4 841.89 × 595.28)`);
  ok(/Page\s+2 size:\s+595\.2\d? x 841\.8\d?/.test(li) && /Page\s+2 rot:\s+90/.test(li), `${tag} a page turned 90° stays turned: A4 underneath, shown landscape`);
  // photo page
  await home(); await p.setInputFiles('#fileImages', [`${OUT}/scan.jpg`]); await p.waitForSelector('#sheet .btn.primary:has-text("Create PDF")'); await tap('#sheet .btn.primary:has-text("Create PDF")');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(500);
  const before = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; return { b: { ...e.blank }, r: e.objs[0].rect.slice() }; });
  await p.evaluate(() => window.__pdfstudio.Panels.action('pagesize')); await p.waitForSelector('#sheet [data-act="pagesize-apply"]'); await tap('#sheet [data-v="tabloid"]'); await tap('#sheet [data-act="pagesize-apply"]'); await p.waitForTimeout(700);
  const after = await p.evaluate(() => { const e = window.__pdfstudio.S.pages[0]; return { b: e.blank, r: e.objs[0].rect }; });
  ok(after.b.w === 792 && after.b.h === 1224 && after.r[2] - after.r[0] > before.r[2] - before.r[0], `${tag} photo page ${Math.round(before.b.w)}×${Math.round(before.b.h)} → Tabloid 792×1224, the photo scaled up with it`);
  // protected file / Photo Report → a message, nothing changed
  await home(); await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.setInputFiles('#fileOpen', `${OUT}/locked.pdf`);
  const pw = await p.waitForSelector('#modal input', { timeout: 5000 }).catch(() => null);
  if (pw) { await pw.fill('u1'); await p.keyboard.press('Enter'); }
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2, null, { timeout: 10000 }).catch(() => { }); await p.waitForTimeout(600); await modalPick(/Just view/, 2500);
  await p.evaluate(() => document.querySelector('#sheetClose')?.click());
  await p.evaluate(() => window.__pdfstudio.Panels.action('pagesize')); await p.waitForSelector('#sheet [data-act="pagesize-apply"]'); await tap('#sheet [data-act="pagesize-apply"]'); await p.waitForTimeout(600);
  ok(/protected – unlock it first/.test(await p.textContent('#toast')), `${tag} protected file: "${await p.textContent('#toast')}"`);
  await home(); await tap('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'R');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), tap('#sheet [data-act="first-photo"]')]); await fc.setFiles([`${OUT}/scan.jpg`]);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(400);
  await p.evaluate(() => window.__pdfstudio.Panels.action('pagesize')); await p.waitForTimeout(300);
  ok(/Photo Report pages keep their own layout/.test(await p.textContent('#toast')), `${tag} Photo Report: "${await p.textContent('#toast')}"`);

  // ---------- Recent ----------
  await home();
  const r0 = await p.evaluate(() => [...document.querySelectorAll('#recent .recent-name')].map(x => x.textContent));
  ok(r0.includes('text.pdf') && r0.includes('landrot.pdf') && r0.includes('a4.pdf') && r0.indexOf('locked.pdf') < r0.indexOf('text.pdf') && !r0.includes('R.pdf'), `${tag} Recent on the start screen, newest first: ${r0.join(', ')}`);
  const meta = await p.evaluate(() => { const li = [...document.querySelectorAll('#recent .recent-item')].find(x => /^text\.pdf$/.test(x.querySelector('.recent-name').textContent)); return { meta: li.querySelector('.recent-meta').textContent, thumb: li.querySelector('img.recent-thumb')?.naturalWidth || 0, note: document.querySelector('.recent-note').textContent }; });
  ok(/2 pages · [\d.]+ KB · Today/.test(meta.meta) && meta.thumb > 20 && /this device only/.test(meta.note), `${tag} each entry: thumbnail, "${meta.meta}" – "${meta.note}"`);
  await tap('#recent .recent-open[data-id="text.pdf"]');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2 && window.__pdfstudio.S.fileName === 'text.pdf', null, { timeout: 10000 }).catch(() => { });
  ok(await p.evaluate(() => window.__pdfstudio.S.fileName === 'text.pdf' && window.__pdfstudio.S.pages.length === 2), `${tag} one tap reopens text.pdf (2 pages)`);
  await home(); await p.reload(); await p.waitForSelector('.tile'); await p.waitForTimeout(600);
  ok((await p.$$('#recent .recent-item')).length === r0.length, `${tag} the list survives closing the app (${r0.length} files after a reload)`);
  for (let i = 1; i <= 9; i++) { await p.evaluate(() => { window.__pdfstudio.S.dirty = false; }); await p.setInputFiles('#fileOpen', `${OUT}/f${i}.pdf`); await modalPick(/Open as new/, 1200); await p.waitForFunction((i) => window.__pdfstudio.S.fileName === `f${i}.pdf`, i, { timeout: 8000 }); await p.waitForTimeout(150); }
  await home();
  const r9 = await p.evaluate(() => [...document.querySelectorAll('#recent .recent-name')].map(x => x.textContent));
  ok(r9.length === 8 && r9[0] === 'f9.pdf' && r9[7] === 'f2.pdf', `${tag} at most 8 kept, the oldest dropped: ${r9.join(', ')}`);
  await tap('#recent .recent-item:first-child .recent-x'); await p.waitForTimeout(300);
  ok(!(await p.evaluate(() => [...document.querySelectorAll('#recent .recent-name')].some(x => x.textContent === 'f9.pdf'))), `${tag} × removes one`);
  await tap('#recent [data-act="recent-off"]'); await p.waitForTimeout(300);
  const off = await p.evaluate(async () => ({ txt: document.querySelector('#recent').textContent, n: (await window.__pdfstudio.Recent.list()).length }));
  ok(/Recent files are off/.test(off.txt) && off.n === 0, `${tag} Turn off clears the list and stops it: "${off.txt}"`);
  await open(`${OUT}/f1.pdf`, 1); await home();
  ok(/Recent files are off/.test(await p.textContent('#recent')) && (await p.evaluate(() => window.__pdfstudio.Recent.list())).length === 0, `${tag} while off, opening a file does not remember it`);
  await tap('#recent [data-act="recent-on"]'); await open(`${OUT}/f2.pdf`, 1); await home();
  ok((await p.evaluate(() => [...document.querySelectorAll('#recent .recent-name')].map(x => x.textContent))).join() === 'f2.pdf', `${tag} Turn on → remembered again`);
  await tap('#recent [data-act="recent-clear"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector('#recent').hidden), `${tag} Clear empties it (section hidden)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nbasics: ${results.filter(Boolean).length}/${results.length} passed`);
