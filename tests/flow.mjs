// Text that flows, true edit (2.40). node tests/flow.mjs [base]
// A work instruction (heading, a left-aligned paragraph, a justified paragraph with an indented first line, a short
// line, a table, more lines, a paragraph with a bold phrase, a footer) – Edit text:
// 1) a line of a paragraph opens the whole paragraph as one box (its words, spacing, alignment, indent); opened and
//    left as it was, it changes nothing (the saved page is the same, pixel for pixel, and reads the same);
// 2) a sentence added: the paragraph rewraps onto one more line and the lines below in the column move down by exactly
//    one line spacing – the table and what is below it too (2.41: drawings move with the text); the heading above and
//    the footer stay; text pushed into the footer zone is marked red and named before saving;
// 3) Enter in the heading: everything below moves down by the heading's line too; Undo puts it back;
// 4) "Text below: stays" puts the lines back; on again, they move again;
// 5) a moved paragraph tapped is edited where it now is; a sentence deleted pulls the text below up again;
// 6) a paragraph with a bold phrase opens as a paragraph, its bold phrase kept bold (2.41.2; before: edited as a line);
// 7) saved: every word once (the old letters are taken out of the page, not only covered), the new sentence there,
//    the moved line lower by the line spacing (pdftotext -bbox), qpdf clean.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/flowtest2' + (new URL(BASE).port || ''); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
let r = sh('python3', [new URL('./flow-fixture.py', import.meta.url).pathname, `${OUT}/wi.pdf`]); if (r.status) { console.log(r.stderr); process.exit(1); }
const words = (f) => sh('pdftotext', [f, '-']).stdout.replace(/\s+/g, ' ').trim();
const count = (t, w) => t.split(w).length - 1;
const bbox = (f, w) => { const m = new RegExp(`yMin="([\\d.]+)"[^>]*>${w}<`).exec(sh('pdftotext', ['-bbox', f, '-']).stdout); return m ? +m[1] : null; };
const pix = (a, b) => { sh('pdftoppm', ['-r', '60', '-png', '-singlefile', a, `${OUT}/pa`]); sh('pdftoppm', ['-r', '60', '-png', '-singlefile', b, `${OUT}/pb`]); return +sh('python3', ['-c', `
from PIL import Image, ImageChops, ImageStat
print(ImageStat.Stat(ImageChops.difference(Image.open('${OUT}/pa.png').convert('L'), Image.open('${OUT}/pb.png').convert('L'))).mean[0])`]).stdout.trim(); };

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/wi.pdf`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
  const editMode = async () => { await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(700); };
  const tap = async (y, dx = 20) => {
    const pt = await p.evaluate(([y, dx]) => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); const L = pv.lines.find(l => Math.abs(l.y - y) < 2); if (!L) return null;
      const o = S.pages[0].objs.find(o => o.type === 'textedit' && (o.lineIds || [o.lineId]).includes(L.id) && o.flowDy); const X = L.x + dx, Y = (o ? L.y + o.flowDy : L.y) + 3;
      const [vx, vy] = pv.vp.convertToViewportPoint(X, Y); V.scroller.scrollTop = pv.el.offsetTop + vy - V.scroller.clientHeight / 2; const r0 = pv.el.getBoundingClientRect(); return [r0.left + vx, r0.top + vy]; }, [y, dx]);
    if (!pt) return false;
    if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
    if (await p.waitForSelector('textarea', { timeout: 2500 }).catch(() => null)) return true;
    await p.waitForTimeout(400); // an edit already there: the first tap selects it, the second opens it (as for any text)
    if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
    return !!(await p.waitForSelector('textarea', { timeout: 5000 }).catch(() => null));
  };
  const save = async (name) => { const dl = p.waitForEvent('download'); await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status.ok', { timeout: 30000 }); await p.click('#sheet [data-act="save-download"]'); const d = await dl; const f = `${OUT}/${name}`; await d.saveAs(f); await p.click('#sheetClose'); return f; };
  const end = async () => { await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }); };
  const esc = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(500); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(200); };
  const objs = () => p.evaluate(() => window.__pdfstudio.S.pages[0].objs.map(o => ({ id: o.id, t: o.text, para: o.para, align: o.align, indent: o.indent, lead: o.lead, moved: !!o.moved, dy: o.flowDy || 0, lineId: o.lineId, flow: o.flow })));
  const lines = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return null; });
  await editMode();
  const L = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key).lines.map(l => ({ id: l.id, y: +l.y.toFixed(1), s: l.str })); });
  const yOf = (re) => L.find(l => re.test(l.s))?.y;
  const yP1b = yOf(/^reading on/), yJ1 = yOf(/^Parts that read/), yJ2 = yOf(/^quality engineer/), yClean = yOf(/^Clean the gauge/), yHead = yOf(/^Bore Inspection/), ySafe = yOf(/^Wear safety/), yQ = yOf(/^Questions/);

  // 1) a paragraph opens whole; left as it was, nothing changes
  ok(await tap(yJ2), `${tag} a line in the middle of a paragraph opens for editing`);
  let o = (await objs()).at(-1);
  ok(o.para?.n === 3 && /^Parts that read outside .* signed disposition record\.$/.test(o.t) && o.align === 'justify' && o.indent > 15 && Math.abs(o.lead - 15) < 0.2, `${tag} the whole paragraph in one box: 3 lines, justified, first line indented ${o.indent} pt, spacing ${o.lead} pt`);
  await esc();
  const f0 = await save('untouched.pdf');
  const d0 = pix(`${OUT}/wi.pdf`, f0);
  ok(d0 < 0.05 && words(f0) === words(`${OUT}/wi.pdf`), `${tag} opened and left as it was: the saved page is the same (pixel difference ${d0.toFixed(3)}), and reads the same`);

  // 2) a sentence added to the first paragraph
  await editMode(); ok(await tap(yP1b), `${tag} the first paragraph opens`);
  // (measured again once the PDF's own font is in: on a busy machine that is a moment after the tap)
  await p.waitForFunction(() => window.__pdfstudio.S.pages[0].objs.at(-1)?.align === 'left', null, { timeout: 8000 }).catch(() => { });
  o = (await objs()).at(-1);
  ok(o.para?.n === 3 && o.align === 'left' && !o.indent, `${tag} left-aligned paragraph recognised as such (align ${o.align})`);
  let toastSeen = '';
  await end(); await p.keyboard.type(' Use the second gauge when the first one is out for calibration.'); await p.waitForTimeout(600);
  toastSeen = await p.textContent('#toast');
  await esc();
  let all = await objs();
  const moved = (re) => all.find(x => (x.moved || x.para) && re.test(x.t || '')); // (a line moved, or the paragraph it is in)
  ok(moved(/^Parts that read/)?.dy === -14.5 && moved(/^Clean the gauge/)?.dy === -14.5, `${tag} one more line: the lines below move down by exactly one line spacing (${moved(/^Parts/)?.dy}, ${moved(/^Clean/)?.dy} pt)`);
  ok(!all.some(x => x.moved && /^(Bore Insp|WI-104)/.test(x.t || '')) && moved(/^Questions/)?.dy === -14.5, `${tag} the heading above and the footer stay; the line below the table moves too (${moved(/^Questions/)?.dy})`);
  const blk = await p.evaluate(() => (window.__pdfstudio.S.pages[0].flowBlocks || []).filter(b => !b.line).map(b => [b.dy, Math.round(b.box[3] - b.box[1])]));
  ok(blk.length === 1 && blk[0][0] === -14.5 && blk[0][1] > 40, `${tag} the table moves down with the text, as one block (${JSON.stringify(blk)})`);
  ok(await p.evaluate(() => document.querySelectorAll('.flowshift image.flow-block').length >= 2), `${tag} on screen: the moved table and lines are the page's own picture of them, moved`);

  // 3) Enter in the heading (a single line): everything below moves by its line too; Undo puts it back
  await editMode(); ok(await tap(yHead), `${tag} the heading opens (a line on its own)`);
  await end(); await p.keyboard.press('Enter'); await p.keyboard.type('Revision C'); await p.waitForTimeout(500); await esc();
  all = await objs();
  const p1 = all.find(x => x.para && /^Measure the bore/.test(x.t));
  ok(Math.abs(p1.dy + 18) < 0.01 && Math.abs(moved(/^Parts that read/).dy + 32.5) < 0.01, `${tag} Enter in the heading: the paragraph below moves ${p1.dy} pt, the next one ${moved(/^Parts/).dy} pt (both edits add up)`);
  // so much added that the last lines would reach the footer zone: marked red, named before saving
  await editMode(); ok(await tap(yP1b), `${tag} the first paragraph opens again`);
  await end(); for (let k = 0; k < 26; k++) await p.keyboard.press('Enter'); await p.waitForTimeout(700);
  toastSeen = await p.textContent('#toast'); await esc();
  ok(/no longer fit/.test(toastSeen), `${tag} text pushed into the footer zone is reported (“${(toastSeen || '').slice(0, 80)}…”)`);
  // 2.40.3: never jumbled without a word – the line that no longer fits is marked red, and Save says so first
  const red = await p.evaluate(() => ({ n: (window.__pdfstudio.S.pages[0].flowBlocks || []).filter(b => b.over).length, svg: document.querySelectorAll('.flow-over').length }));
  await p.evaluate(() => window.__pdfstudio.Panels.openSave()); await p.waitForSelector('#sheet[data-kind="save"] .save-status.ok', { timeout: 30000 });
  const note = (await p.textContent('#sheet [data-flow="over"]').catch(() => '')) || ''; await p.click('#sheetClose');
  ok(red.n >= 1 && red.svg >= 1 && /overlap/.test(note), `${tag} …marked red on the page (${red.n}) and named in the Save sheet before saving (“${note.slice(0, 60)}…”)`);
  for (let u = 0; u < 2; u++) { await p.evaluate(() => document.querySelector('#btnUndo').click()); await p.waitForTimeout(400); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(300); }
  all = await objs();
  ok(!all.some(x => /Revision C/.test(x.t || '')) && Math.abs(moved(/^Parts that read/)?.dy + 14.5) < 0.01, `${tag} Undo: the heading as it was, the text below back to ${moved(/^Parts that read/)?.dy} pt`);
  ok(await p.evaluate(() => !(window.__pdfstudio.S.pages[0].flowBlocks || []).some(b => b.over) && !document.querySelector('.flow-over')), `${tag} …and the red marks are gone once everything fits again`);

  // 4) the flow switched off and on
  const p1id = all.find(x => x.para && /^Measure the bore/.test(x.t)).id;
  await p.evaluate((id) => { const { S, V } = window.__pdfstudio; V.selected = id; V.selPage = S.pages[0].key; window.__pdfstudio.setTool('select'); }, p1id);
  await p.evaluate((id) => window.__pdfstudio.viewer?.select?.(window.__pdfstudio.S.pages[0].key, id), p1id).catch(() => { });
  const flowBtn = await p.evaluate((id) => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.id === id); o.flow = false; window.__pdfstudio.state.emit('objs', window.__pdfstudio.S.pages[0].key); return true; }, p1id);
  await p.waitForTimeout(300); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(200);
  all = await objs();
  ok(!all.some(x => x.moved), `${tag} "Text below: stays": the lines go back (${all.filter(x => x.moved).length} moved)`);
  await p.evaluate((id) => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.id === id); delete o.flow; window.__pdfstudio.state.emit('objs', window.__pdfstudio.S.pages[0].key); }, p1id);
  await p.waitForTimeout(300); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(200);
  all = await objs();
  ok(moved(/^Clean the gauge/)?.dy === -14.5, `${tag} on again: they move again`);

  // 5) the moved justified paragraph, tapped where it now is: a sentence taken out pulls the text below up
  await editMode(); ok(await tap(yJ1, 60), `${tag} the moved paragraph opens where it now is`);
  all = await objs(); const jp = all.find(x => x.para && /^Parts that read/.test(x.t));
  ok(jp && Math.abs(jp.dy + 14.5) < 0.01 && !all.some(x => x.moved && /^(Parts that|quality engineer|as is with)/.test(x.t || '')), `${tag} …as one paragraph, already ${jp?.dy} pt lower`);
  await p.evaluate(() => { const t = document.querySelector('textarea'); t.focus(); t.value = t.value.replace(/ Nothing leaves quarantine without a signed disposition record\.$/, '').replace(/ The quality engineer reviews every held part within one shift and decides the disposition: rework, use as is with a deviation, or scrap\./, ''); t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.waitForTimeout(400); if (process.env.DBG) console.log('during', await p.evaluate(() => { const P = window.__pdfstudio, ta = document.querySelector('textarea'); const E = P.S.pages.flatMap(q => q.objs).find(x => x.id === P.S.editingId); return [ta && ta.value.slice(0, 40), P.S.pages[0].objs.map(x => x.id + ':' + (x.text || '').slice(0, 12)), E ? [E.id, E.text.slice(0, 30), E.para, E.moved] : null]; }));
  await esc();
  all = await objs(); if (process.env.DBG) console.log(JSON.stringify(all.map(x => [x.t?.slice(0, 40), x.dy, x.moved, x.para])));
  ok(Math.abs((moved(/^Clean the gauge/)?.dy ?? 0) - (-14.5 + 2 * 15)) < 0.01, `${tag} two lines shorter: the line below moves up by two line spacings (now ${moved(/^Clean the gauge/)?.dy} pt)`);
  await p.evaluate(() => document.querySelector('#btnUndo').click()); await p.waitForTimeout(400); await p.evaluate(() => window.__pdfstudio.Flow?.settled?.()); await p.waitForTimeout(300);
  all = await objs();

  // 6) a paragraph with a bold phrase: a paragraph, the phrase still bold
  if (process.env.DBG) console.log('safe', ySafe, JSON.stringify((await objs()).filter(x => /^Wear/.test(x.t || ''))));
  await editMode(); ok(await tap(ySafe), `${tag} the line with a bold phrase opens`);
  o = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(x => /^Wear safety glasses/.test(x.text || '') && !x.moved); return o && { para: o.para?.n, bold: (o.spans || []).filter(z => z.b).map(z => z.t), plain: (o.spans || []).filter(z => !z.b).length }; });
  ok(o && o.para >= 2 && o.bold.length >= 1 && o.plain >= 1, `${tag} …as a paragraph, its bold phrase still bold (${JSON.stringify(o)})`);
  await esc();

  if (process.env.DBG) console.log('before save', JSON.stringify((await objs()).map(x => [x.t?.slice(0, 40), x.dy, x.moved, x.para])));
  // 7) saved: every word once, the new sentence, the moved line lower by one line spacing
  const f1 = await save('edited.pdf');
  const t0 = words(`${OUT}/wi.pdf`), t1 = words(f1);
  ok(count(t1, 'quarantine') === count(t0, 'quarantine') && count(t1, 'Clean the gauge') === 1 && count(t1, 'bore gauge') === 1 && /second gauge when the first one is out for calibration/.test(t1), `${tag} saved: every word once – the old letters are taken out, not only covered (“quarantine” ${count(t1, 'quarantine')}×, “Clean the gauge” ${count(t1, 'Clean the gauge')}×) – and the new sentence is there`);
  const dyClean = bbox(f1, 'Clean') - bbox(`${OUT}/wi.pdf`, 'Clean'), dyQ = bbox(f1, 'Questions') - bbox(`${OUT}/wi.pdf`, 'Questions');
  const dyStep = bbox(f1, 'Step') - bbox(`${OUT}/wi.pdf`, 'Step'), dyFoot = bbox(f1, 'WI-104') - bbox(`${OUT}/wi.pdf`, 'WI-104');
  ok(Math.abs(dyClean - 14.5) < 0.05 && Math.abs(dyStep - 14.5) < 0.05 && Math.abs(dyQ - 14.5) < 0.05 && Math.abs(dyFoot) < 0.01, `${tag} saved: the line below, the table and the line below it are exactly 14.5 pt lower (${dyClean.toFixed(2)}, ${dyStep.toFixed(2)}, ${dyQ.toFixed(2)}); the footer stayed (${dyFoot.toFixed(2)})`);
  const bold = sh('python3', ['-c', `import pikepdf\np=pikepdf.open('${f1}'); print(sorted({str(f.BaseFont) for f in p.pages[0].Resources.Font.values()}))`]).stdout;
  ok(/Helvetica-Bold/.test(bold), `${tag} the moved lines are the page's own letters (its bold phrase still in Helvetica-Bold: ${bold.trim().slice(0, 90)})`);
  ok(/No syntax or stream encoding errors/.test(sh('qpdf', ['--check', f1]).stdout), `${tag} qpdf --check passes`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nflow: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
