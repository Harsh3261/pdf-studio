// 2.39.4 fixes from live testing. node tests/fixes2394.mjs [base]
// (as 2.39.3's, but with the browser still counting the click: the PDF/A copy is offered with its own Download
// button anyway; a faded message leaves no text behind, and none carries over to the next document)
// 1) A file made after a long job (a PDF/A copy) is offered with its own Download button when the browser no longer
//    counts the tap that asked for it (a download nobody clicked for can be blocked or dropped): the button gives the
//    copy (since 2.39.6 that is the Save sheet's own button).
// 2) A new document starts with an empty Search (the box, the result list); a message about the document just closed
//    ("Deleted 1 page.") does not stay up over the next one.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2394'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
const r0 = sh('python3', ['-c', `
from reportlab.pdfgen import canvas
for n,t in [('a','Bore diameter checked'),('b','Thread gauge record')]:
    c=canvas.Canvas('${OUT}/%s.pdf'%n)
    for i in range(3): c.setFont('Helvetica',14); c.drawString(72,700,'%s page %d'%(t,i+1)); c.showPage()
    c.save()
`]);
if (r0.status) { console.log(r0.stderr); process.exit(1); }

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  // the browser no longer counts the tap (as after a few seconds of work)
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'userActivation', { get: () => ({ isActive: true, hasBeenActive: true }) }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(150); };
  const tool = async (tab, t) => { await p.click(`.tab[data-tab="${tab}"]`); if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await tap(`#tray .tool[data-t="${t}"]`); } else await tap(`#toolstrip .tool[data-t="${t}"]`); };
  const open = async (f) => { const nm = f.split('/').pop(); await p.setInputFiles('#fileOpen', f);
    for (const lab of ['Open as new', 'Discard']) { const bt = await p.waitForSelector(`#modal:not([hidden]) #modalActions button:has-text("${lab}")`, { timeout: 2500 }).catch(() => null); if (bt) await bt.click(); }
    await p.waitForFunction((nm) => window.__pdfstudio.S.pages.length === 3 && window.__pdfstudio.S.fileName === nm, nm, { timeout: 20000 }); await p.waitForTimeout(500); };
  await p.goto(BASE); await p.waitForSelector('.tile');
  await open(`${OUT}/a.pdf`);
  // 1) PDF/A (2.39.6: made in the Save sheet, delivered by its own Download button)
  let early = null; p.once('download', d => { early = d; });
  await tool('export', '@pdfa'); await p.waitForSelector('#sheet[data-kind="pdfa"]:not([hidden])');
  await tap('#sheet [data-act="pdfa-make"]');
  await p.waitForSelector('#sheet[data-kind="pdfa-save"] .save-status.ok', { timeout: 60000 });
  const stext = (await p.textContent('#sheet[data-kind="pdfa-save"] .save-status')).replace(/\s+/g, ' ');
  ok(!early && /PDF\/A-2b/.test(stext) && await p.inputValue('#sheet input[aria-label="File name"]') === 'a - PDF-A', `${tag} nothing downloads on its own; the Save sheet holds the copy: “${stext.slice(0, 100)}…”`);
  const [d] = await Promise.all([p.waitForEvent('download'), tap('#sheet [data-act="save-download"]')]);
  const f = `${OUT}/a-pdfa-${mobile ? 't' : 'd'}.pdf`; await d.saveAs(f);
  const chk = sh('python3', ['-c', `import pikepdf; p=pikepdf.open('${f}'); print('/Metadata' in p.Root, '/OutputIntents' in p.Root, '/ID' in p.trailer)`]).stdout.trim();
  ok(d.suggestedFilename() === 'a - PDF-A.pdf' && chk === 'True True True', `${tag} its Download button gives “${d.suggestedFilename()}” with XMP, output intent and ID (${chk})`);
  await p.waitForTimeout(300);
  ok(/Converted to PDF\/A-2b/.test(await p.textContent('#toast')) && await p.evaluate(() => window.__pdfstudio.S.fileName) === 'a.pdf', `${tag} then the message says it was converted; the document keeps its own name`);
  { const t = (await p.textContent('#toast')).trim(); ok(/^Sent to your browser's downloads: a - PDF-A\.pdf \([\d.]+ KB\) · Converted/.test(t) && !/Downloaded/.test(t), `${tag} 2.39.7: it says the file was sent to the browser's downloads, not that it arrived – “${t.slice(0, 70)}…”`); }
  await p.click('#sheetClose').catch(() => { });
  // 2) search and messages start fresh with the next document
  await p.evaluate(() => window.__pdfstudio.Panels.action?.('search'));
  if (!(await p.isVisible('#sheet[data-kind="search"]'))) await p.evaluate(() => document.querySelector('[data-t="@search"]')?.click());
  await p.waitForSelector('#sheet[data-kind="search"]:not([hidden])');
  await p.fill('#sheet input[type=search]', 'Bore'); await p.press('#sheet input[type=search]', 'Enter');
  await p.waitForFunction(() => /match/.test(document.querySelector('#srchStatus')?.textContent || ''), null, { timeout: 15000 });
  await p.evaluate(() => { const t = document.querySelector('#toast'); t.textContent = 'Deleted 1 page.'; t.classList.add('on'); }); // (as left by deleting a page)
  await p.evaluate(() => window.__pdfstudio.Panels.toastForTest?.('x'));
  await open(`${OUT}/b.pdf`);
  const toastText = await p.evaluate(() => document.querySelector('#toast').textContent);
  ok(!/Deleted/.test(toastText), `${tag} no text of the old message left on the page (“${toastText}”)`);
  const toastOn = await p.evaluate(() => document.querySelector('#toast').classList.contains('on') && document.querySelector('#toast').textContent);
  ok(!toastOn || !/Deleted/.test(toastOn), `${tag} the old document's message is gone when the next one opens (${toastOn || 'none showing'})`);
  const box = await p.evaluate(() => { const sh = document.querySelector('#sheet[data-kind="search"]'); return sh && !sh.hidden ? { v: sh.querySelector('input[type=search]').value, n: sh.querySelectorAll('.list .item').length, st: document.querySelector('#srchStatus').textContent } : null; });
  ok(!box || (box.v === '' && box.n === 0 && !/No matches/.test(box.st)), `${tag} a Search sheet left open is emptied (${JSON.stringify(box)})`);
  await p.evaluate(() => window.__pdfstudio.Panels.action?.('search'));
  if (!(await p.isVisible('#sheet[data-kind="search"]'))) await p.evaluate(() => document.querySelector('[data-t="@search"]')?.click());
  await p.waitForSelector('#sheet[data-kind="search"]:not([hidden])');
  const v2 = await p.inputValue('#sheet input[type=search]');
  ok(v2 === '', `${tag} opening Search on the new document starts empty (“${v2}”)`);
  await p.evaluate(() => window.__pdfstudio.ui?.toast?.('A passing message.'));
  const viaUi = await p.evaluate(() => !!window.__pdfstudio.ui?.toast);
  if (viaUi) { await p.waitForTimeout(3300); const tt = await p.evaluate(() => document.querySelector('#toast').textContent); ok(tt === '', `${tag} a message that has faded leaves no text behind (“${tt}”)`); }
  else ok(false, `${tag} (test hook for messages missing)`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nfixes2394: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
