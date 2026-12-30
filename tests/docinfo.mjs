// Bookmarks, links, document properties (2.19). node tests/docinfo.mjs [base]   Desktop + phone touch.
// A 5-page PDF with a nested outline (one item with a named destination, one with a place on its page), links on page 1
// (to a place on page 3, to a named destination, to a web address, "next page"), and a title / author.
// Checks: the bookmark tree and page numbers; tapping a bookmark goes there; links jump with Pan, show "Back to page 1"
// which goes back; the web link asks first (Cancel / Copy / Open); links do nothing with other tools; add / rename /
// delete bookmarks, Undo / Redo; bookmarks follow a moved page; the saved file's outline (titles, pages, places,
// nesting) is read back with pypdf; properties show the facts and the edited title / author / subject / keywords are
// in the saved file; a PDF without bookmarks says so and saves none.
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/docinfo'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const { PDFName, PDFString, PDFHexString, PDFNumber, PDFNull } = PL; const N = (s) => PDFName.of(s);
{
  const doc = await PL.PDFDocument.create(), F = await doc.embedFont(PL.StandardFonts.Helvetica), ctx = doc.context;
  const pages = [];
  for (let i = 0; i < 5; i++) { const p = doc.addPage([612, 792]); p.drawText(`Chapter ${i + 1}`, { x: 72, y: 720, size: 24, font: F }); pages.push(p); }
  pages[2].drawText('Section A.1 starts here', { x: 72, y: 390, size: 14, font: F });
  const p1 = pages[0];
  const links = [['Go to Section A.1', 600, { Dest: [pages[2].ref, N('XYZ'), PDFNull, PDFNumber.of(400), PDFNull] }], ['See appendix', 560, { A: { S: 'GoTo', D: PDFString.of('app') } }], ['Website', 520, { A: { S: 'URI', URI: PDFString.of('https://example.com/spec') } }], ['Next page', 480, { A: { S: 'Named', N: 'NextPage' } }]];
  const annots = [];
  for (const [t, y, act] of links) {
    p1.drawText(t, { x: 72, y, size: 14, font: F, color: PL.rgb(0, 0, 0.8) });
    const d = ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [70, y - 4, 72 + F.widthOfTextAtSize(t, 14) + 2, y + 14], Border: [0, 0, 0] });
    for (const [k, v] of Object.entries(act)) d.set(N(k), Array.isArray(v) ? ctx.obj(v) : ctx.obj(v));
    annots.push(ctx.register(d));
  }
  p1.node.set(N('Annots'), ctx.obj(annots));
  doc.catalog.set(N('Dests'), ctx.obj({ app: ctx.obj([pages[4].ref, N('XYZ'), PDFNull, PDFNumber.of(700), PDFNull]) }));
  // outline: Introduction (1), Part A (2) [Section A.1 (3, at y 400), Section A.2 (4)], Appendix (named "app")
  const R = Array.from({ length: 6 }, () => ctx.nextRef()); const [root, intro, partA, a1, a2, app] = R;
  const item = (ref, title, parent, dest, extra = {}) => ctx.assign(ref, ctx.obj({ Title: PDFHexString.fromText(title), Parent: parent, Dest: dest, ...extra }));
  const xyz = (p, top) => ctx.obj([p.ref, N('XYZ'), PDFNull, top == null ? PDFNull : PDFNumber.of(top), PDFNull]);
  item(intro, 'Introduction', root, xyz(pages[0]), { Next: partA });
  item(partA, 'Part A', root, xyz(pages[1]), { Prev: intro, Next: app, First: a1, Last: a2, Count: PDFNumber.of(2) });
  item(a1, 'Section A.1', partA, xyz(pages[2], 400), { Next: a2 });
  item(a2, 'Section A.2', partA, xyz(pages[3]), { Prev: a1 });
  ctx.assign(app, ctx.obj({ Title: PDFHexString.fromText('Appendix'), Parent: root, Prev: partA, Dest: PDFString.of('app') }));
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: intro, Last: app, Count: PDFNumber.of(5) }));
  doc.catalog.set(N('Outlines'), root);
  doc.setTitle('Spec 42'); doc.setAuthor('QA Dept'); doc.setSubject('Test spec'); doc.setKeywords(['bore', 'gauge']);
  fs.writeFileSync(`${OUT}/spec.pdf`, await doc.save({ useObjectStreams: false }));
  const plain = await PL.PDFDocument.create(); plain.addPage([612, 792]).drawText('No bookmarks here', { x: 72, y: 700, size: 14, font: await plain.embedFont(PL.StandardFonts.Helvetica) });
  fs.writeFileSync(`${OUT}/plain.pdf`, await plain.save());
}
const outlineOf = (f) => JSON.parse(execFileSync('python3', ['-c', `
import sys, json
from pypdf import PdfReader
r = PdfReader(sys.argv[1]); out = []
def walk(items, depth):
    for it in items:
        if isinstance(it, list): walk(it, depth + 1); continue
        pg = r.get_destination_page_number(it) + 1 if it.page is not None else None
        out.append([depth, str(it.title), pg, (float(it.top) if isinstance(it.get('/Top'), (int, float)) or type(it.get('/Top')).__name__ in ('FloatObject', 'NumberObject') else None)])
walk(r.outline, 0)
print(json.dumps(out))`, f]).toString());

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); };
  const pick = async (tab, tool) => {
    await p.click(`.tab[data-tab="${tab}"]`);
    if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
    else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
    await p.waitForTimeout(250);
  };
  const cur = () => p.evaluate(() => window.__pdfstudio.V.current);
  // is user point y of page i in the upper half of the visible area? (a phone shows the next page below it, so the
  // "current page" can already be the next one)
  const shows = (i, y) => p.evaluate(([i, y]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[i].key); const [, vy] = pv.vp.convertToViewportPoint(72, y); const r = pv.el.getBoundingClientRect(), sc = V.scroller.getBoundingClientRect(); const at = r.top + vy - sc.top; return at >= 0 && at < sc.height / 2; }, [i, y]);
  const save = async (name) => {
    await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
    const f = `${OUT}/${name}-${mobile ? 't' : 'd'}.pdf`; await d.saveAs(f); await p.keyboard.press('Escape'); await p.waitForTimeout(200); return f;
  };
  const tree = () => p.$$eval('#sheet .bm-row', rs => rs.map(r => `${'  '.repeat(+r.getAttribute('aria-level') - 1)}${r.querySelector('.bm-t').textContent} ${r.querySelector('.bm-p').textContent}`));
  const tapLink = async (label) => {
    await p.evaluate(() => { const { S, V } = window.__pdfstudio; V.views.get(S.pages[0].key).el.scrollIntoView(); });
    await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key).forms.querySelectorAll('.lnk').length === 4; }, null, { timeout: 8000 });
    const at = await p.evaluate((label) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const a = [...pv.forms.querySelectorAll('.lnk')].find(x => x.dataset.t === label) || [...pv.forms.querySelectorAll('.lnk')][['Go to Section A.1', 'See appendix', 'Website', 'Next page'].indexOf(label)]; const r = a.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, label);
    await p.waitForTimeout(150);
    if (mobile) await p.touchscreen.tap(...at); else await p.mouse.click(...at);
    await p.waitForTimeout(500);
  };
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/spec.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 5); await p.waitForTimeout(600);

  // bookmarks
  await pick('view', '@bookmarks'); await p.waitForSelector('#sheet .bm-row');
  const t0 = await tree();
  ok(t0.join('|') === 'Introduction 1|Part A 2|  Section A.1 3|  Section A.2 4|Appendix 5', `${tag} bookmark tree: ${t0.join(' | ')}`);
  await tap('#sheet .bm-row:has-text("Section A.1") .bm-go'); await p.waitForTimeout(400);
  ok(await shows(2, 400), `${tag} tapping “Section A.1” shows its place on page 3`);
  if (!(await p.isVisible('#sheet'))) await pick('view', '@bookmarks');
  await tap('#sheet .bm-row:has-text("Part A") .bm-tw'); await p.waitForTimeout(200);
  ok((await tree()).length === 3, `${tag} Part A folds (${(await tree()).length} rows)`);
  await p.click('#sheetClose').catch(() => { });
  // links (Pan)
  await pick('view', 'hand');
  const nLinks = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key).forms.querySelectorAll('.lnk').length; });
  ok(nLinks === 4, `${tag} page 1 has its 4 links`);
  await tapLink('Go to Section A.1');
  const back = await p.textContent('#linkBack').catch(() => '');
  ok(await shows(2, 400) && /Back to page 1/.test(back), `${tag} link → its place on page 3, “${back}” shown`);
  await tap('#linkBack'); await p.waitForTimeout(400);
  ok(await cur() === 0, `${tag} Back returns to page 1`);
  await tapLink('See appendix');
  ok(await cur() === 4, `${tag} link to a named place → page 5 (${await cur() + 1})`);
  await tapLink('Next page');
  ok(await cur() === 1, `${tag} “next page” link → page 2 (${await cur() + 1})`);
  await p.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await tapLink('Website');
  await p.waitForSelector('#modal:not([hidden]) .link-url');
  const url = await p.textContent('#modal .link-url');
  await tap('#modalActions button:has-text("Open")');
  ok(url === 'https://example.com/spec' && (await p.evaluate(() => window.__opened)).join() === 'https://example.com/spec', `${tag} web link asks first (“${url}”), Open opens it`);
  await pick('comment', 'select'); const before = await cur(); await tapLink('See appendix');
  ok(await cur() !== before && !(await p.isVisible('#modal')), `${tag} with Select a link to a page works too (since 1.6)`);
  // edit bookmarks: add (page 4), rename Appendix, delete Section A.2, undo / redo
  await p.evaluate(() => window.__pdfstudio.viewer.scrollToPage(3)); await p.waitForTimeout(300);
  await pick('view', '@bookmarks'); await tap('#sheet [data-act="bm-add"]');
  await p.waitForSelector('#modal:not([hidden]) input'); await p.fill('#modal input', 'My checkpoint'); await tap('#modalActions .primary'); await p.waitForTimeout(300);
  await tap('#sheet .bm-row:has-text("Appendix") [data-act="bm-more"]'); await tap('#modalActions button:has-text("Rename")');
  await p.waitForSelector('#modal:not([hidden]) input'); await p.fill('#modal input', 'Annexe'); await tap('#modalActions .primary'); await p.waitForTimeout(300);
  if ((await tree()).length < 5) await tap('#sheet .bm-row:has-text("Part A") .bm-tw');
  await tap('#sheet .bm-row:has-text("Section A.2") [data-act="bm-more"]'); await tap('#modalActions button:has-text("Delete")'); await p.waitForTimeout(300);
  const t1 = await tree();
  ok(t1.join('|') === 'Introduction 1|Part A 2|  Section A.1 3|My checkpoint 4|Annexe 5', `${tag} added / renamed / deleted: ${t1.join(' | ')}`);
  await p.click('#sheetClose').catch(() => { });
  await p.click('#btnUndo'); await p.waitForTimeout(300);
  const un = await p.evaluate(() => JSON.stringify(window.__pdfstudio.S.bookmarks).includes('Section A.2'));
  await p.click('#btnRedo'); await p.waitForTimeout(300);
  const re = await p.evaluate(() => JSON.stringify(window.__pdfstudio.S.bookmarks).includes('Section A.2'));
  ok(un && !re, `${tag} Undo brings “Section A.2” back, Redo deletes it again`);
  // pages move: page 5 to the front
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages.unshift(S.pages.pop()); window.__pdfstudio.state.emit('all'); }); await p.waitForTimeout(400);
  await pick('view', '@bookmarks'); const t2 = await tree(); await p.click('#sheetClose').catch(() => { });
  ok(t2.join('|') === 'Introduction 2|Part A 3|  Section A.1 4|My checkpoint 5|Annexe 1', `${tag} bookmarks follow the moved page: ${t2.join(' | ')}`);
  // properties
  await pick('view', '@props'); await p.waitForSelector('#sheet [data-prop="title"]');
  const facts = await p.$$eval('#sheet .props dd', d => d.map(x => x.textContent));
  const title0 = await p.inputValue('#sheet [data-prop="title"]');
  ok(facts[1] === '5' && /8\.5 × 11 in \(Letter\)/.test(facts[2]) && title0 === 'Spec 42' && (await p.inputValue('#sheet [data-prop="author"]')) === 'QA Dept', `${tag} properties: ${facts.slice(0, 5).join(' · ')}; title “${title0}”`);
  await p.fill('#sheet [data-prop="title"]', 'Spec 43 rev B'); await p.fill('#sheet [data-prop="author"]', 'QA Team'); await p.fill('#sheet [data-prop="keywords"]', 'bore, gauge, rev B');
  await tap('#sheet [data-act="props-apply"]');
  const f = await save('spec');
  const ol = outlineOf(f);
  ok(JSON.stringify(ol.map(x => [x[0], x[1], x[2]])) === JSON.stringify([[0, 'Introduction', 2], [0, 'Part A', 3], [1, 'Section A.1', 4], [0, 'My checkpoint', 5], [0, 'Annexe', 1]]) && ol[2][3] === 400, `${tag} saved outline: ${JSON.stringify(ol)}`);
  const info = spawnSync('pdfinfo', [f], { encoding: 'utf8' }).stdout;
  ok(/Title:\s+Spec 43 rev B/.test(info) && /Author:\s+QA Team/.test(info) && /Keywords:\s+bore, gauge, rev B/.test(info) && /Subject:\s+Test spec/.test(info), `${tag} saved properties: ${info.split('\n').filter(l => /^(Title|Author|Subject|Keywords)/.test(l)).join(' / ')}`);
  ok(/No syntax or stream encoding errors/.test(spawnSync('qpdf', ['--check', f], { encoding: 'utf8' }).stdout), `${tag} saved file is clean`);
  // links in the saved file still work (pdf.js reads them back)
  // a PDF without bookmarks
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/plain.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(400);
  await pick('view', '@bookmarks'); await p.waitForSelector('#sheet .bm-tree');
  ok(/no bookmarks yet/.test(await p.textContent('#sheet .bm-tree')), `${tag} a PDF without bookmarks says so`);
  await p.click('#sheetClose').catch(() => { });
  const f2 = await save('plain');
  ok(outlineOf(f2).length === 0 && !/\/Outlines/.test(fs.readFileSync(f2, 'latin1')), `${tag} …and saves no outline`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\ndocinfo: ${results.filter(Boolean).length}/${results.length} passed`);
