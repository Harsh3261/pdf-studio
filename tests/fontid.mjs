// Fonts + identification: tapping existing text (Edit → Edit text) names the PDF's font and size; bundled → exact,
// Office fonts → their same-width twins, others → nearest (said so), unknown real names → by style (said so), made-up
// names (subset tags, "CIDFont+F1", "T1_0") → "can't be identified", user picks. The new families are in the menu,
// render on screen and embed in the saved PDF. Desktop + phone touch.
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };

// [BaseFont in the PDF, size, expected kind, expected family, expected name shown (or the made-up name for unknown)]
const CASES = [
  ['ABCDEF+Calibri', 11, 'metric', 'carlito', 'Calibri'],
  ['ABCDEF+Calibri-Bold', 11, 'metric', 'carlito', 'Calibri Bold'],
  ['ArialMT', 12, 'metric', 'sans', 'Arial'],
  ['TimesNewRomanPSMT', 12, 'metric', 'serif', 'Times New Roman'],
  ['Georgia,Italic', 10, 'metric', 'gelasio', 'Georgia Italic'],
  ['BCDEEE+Roboto-Regular', 11, 'exact', 'roboto', 'Roboto Regular'],
  ['SegoeUI', 10.5, 'near', 'selawik', 'Segoe UI'], // 2.16: Microsoft's own open replacement (was Inter)
  ['Consolas', 9, 'near', 'inconsolata', 'Consolas'],
  ['Bookerly', 12, 'guess', 'sans', 'Bookerly'],
  ['CIDFont+F1', 11, 'unknown', null, 'F1'],
  ['T1_0', 9.5, 'unknown', null, 'T1-0'], // pdf.js reports it as T1-0
];
async function fixture(path) {
  const doc = await PL.PDFDocument.create(), page = doc.addPage([612, 792]), ctx = doc.context;
  const fonts = {}; let ops = '';
  CASES.forEach(([name, size], i) => {
    const ref = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: name, Encoding: 'WinAnsiEncoding' }));
    fonts['F' + i] = ref;
    ops += `BT /F${i} ${size} Tf 60 ${740 - i * 50} Td (Line ${i + 1} set in this font) Tj ET\n`;
  });
  const res = page.node.Resources(); res.set(PL.PDFName.of('Font'), ctx.obj(fonts));
  page.node.set(PL.PDFName.of('Contents'), ctx.register(ctx.flateStream(ops)));
  fs.writeFileSync(path, await doc.save());
}
await fixture('/tmp/fontid.pdf');

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', '/tmp/fontid.pdf');
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(800);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(800);
  const nBoxes = await p.$$eval('.tbox', n => n.length);
  ok(nBoxes === CASES.length, `${tag} edit-text mode: ${nBoxes} lines to tap`);
  for (let i = 0; i < CASES.length; i++) {
    const [name, size, kind, fam, shown] = CASES[i];
    // tap the line whose text says "Line i+1"
    const pt = await p.evaluate((i) => { const { S, V } = window.__pdfstudio; const boxes = [...document.querySelectorAll('.tbox')]; const sc = V.scroller; const want = 740 - i * 50;
      const pv = V.views.get(S.pages[0].key); const [, vy] = pv.vp.convertToViewportPoint(70, want + 3); sc.scrollTop = pv.el.offsetTop + vy - sc.clientHeight / 2;
      const r0 = pv.el.getBoundingClientRect(); const y = r0.top + vy; const bx = boxes.map(b => b.getBoundingClientRect()).find(r => r.top - 3 <= y && r.bottom + 3 >= y); return bx ? [bx.left + 8, (bx.top + bx.bottom) / 2] : null; }, i);
    if (!pt) { ok(false, `${tag} line ${i + 1} (${name}): no box to tap`); continue; }
    if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
    await p.waitForTimeout(450);
    const got = await p.evaluate((i) => { const o = window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').find(o => o.orig.startsWith(`Line ${i + 1} `)); return o && { kind: o.srcFont.kind, fam: o.family, short: o.srcFont.short, note: o.srcFont.note, bold: o.bold, italic: o.italic, size: o.size }; }, i);
    const toastTxt = await p.textContent('#toast');
    await p.keyboard.press('End'); await p.keyboard.type('.'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); // (changed a little: a line only looked at stays the page's own, 3.8.0)
    const chip = await p.evaluate(() => document.querySelector('#propbar .fontid')?.textContent || '');
    const famOk = fam ? got?.fam === fam : true;
    const nameOk = got && (kind === 'unknown' ? got.note.includes(`“${shown}”`) && /can't be identified/.test(got.note) && /Pick the closest font/.test(got.note) : got.short.includes(shown));
    const sizeOk = got && Math.abs(got.size - size) < 0.05 && got.short.includes(`${Math.round(size * 2) / 2} pt`);
    const styleOk = !/Bold/.test(name) || got?.bold; const italOk = !/Italic/.test(name) || got?.italic;
    ok(got && got.kind === kind && famOk && nameOk && sizeOk && styleOk && italOk, `${tag} ${name} → ${got ? `${got.kind}, ${got.fam}${got.bold ? ' bold' : ''}${got.italic ? ' italic' : ''}: “${got.note}”` : 'nothing'}`);
    // (3.10.0 / 1.17.0: a font that is there, or has a twin as wide, needs no word; another gets one short line)
    { const quiet = got && /^(exact|metric|pdf)$/.test(got.kind), said = (toastTxt || '').trim(); ok(got && (quiet ? !said : said && said.length < 70 && said !== got.note), `${tag}   ${quiet ? 'nothing said when tapped' : 'one short line when tapped'}: “${said}”`); }
    ok(chip === '' || (got && chip === got.short), `${tag}   item bar: “${chip}”`);
  }
  // honesty: no "exact" claim for anything that isn't bundled
  const kinds = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').map(o => [o.orig.slice(0, 7), o.srcFont.kind, o.srcFont.note]));
  ok(kinds.filter(k => k[1] === 'exact').length === 1, `${tag} "exact" claimed only for the bundled font (${kinds.filter(k => k[1] === 'exact').map(k => k[0]).join(', ')})`);
  // the new families are in the grouped menu and draw with their real faces on screen
  await p.evaluate(() => window.__pdfstudio.setTool('select'));
  const opt = await p.evaluate(() => { const s = document.createElement('select'); window.__pdfstudio.state.fontOptions(s, 'carlito'); return { groups: [...s.querySelectorAll('optgroup')].map(g => g.label + ':' + g.children.length), n: s.options.length, has: ['carlito', 'caladea', 'gelasio', 'inter', 'eb-garamond', 'inconsolata', 'roboto-condensed'].every(k => [...s.options].some(o => o.value === k)) }; });
  ok(opt.n >= 39 && opt.has && opt.groups.length === 5 && opt.groups[0].startsWith('Your fonts:'), `${tag} font menu: ${opt.n} families in ${opt.groups.join(', ')}`);
  const loaded = await p.evaluate(async () => { const fams = ['Carlito', 'Caladea', 'Gelasio', 'Inter', 'Noto Sans', 'Source Sans 3', 'PT Sans', 'Libre Franklin', 'Jost', 'Poppins', 'Roboto Condensed', 'Comic Neue', 'EB Garamond', 'Crimson Pro', 'Lora', 'Inconsolata'];
    const out = []; for (const f of fams) { await document.fonts.load(`16px "${f}"`, 'Ab'); await document.fonts.load(`700 16px "${f}"`, 'Ab'); out.push(document.fonts.check(`16px "${f}"`, 'Ab') && document.fonts.check(`700 16px "${f}"`, 'Ab')); } return out; });
  ok(loaded.every(Boolean), `${tag} all 16 new families load on screen (regular + bold): ${loaded.filter(Boolean).length}/16`);
  // save: the chosen fonts are embedded
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const out = `/tmp/fontid-${mobile ? 'touch' : 'desk'}.pdf`; await dl.saveAs(out);
  const pf = execFileSync('pdffonts', [out]).toString();
  ok(/Carlito/.test(pf) && /Gelasio/.test(pf) && /Roboto/.test(pf) && /Selawik/.test(pf) && /Inconsolata/.test(pf), `${tag} saved PDF embeds Carlito, Gelasio, Roboto, Selawik, Inconsolata`);
  // each retyped line is drawn in the identified font (read the content per font; the original glyphs stay underneath)
  const per = JSON.parse(execFileSync('python3', ['-c', `
import json, sys
from pypdf import PdfReader
runs = {}
def v(text, cm, tm, fd, fs):
    if fd and text.strip(): runs.setdefault(str(fd.get('/BaseFont', '?')).lstrip('/').split('+')[-1], []).append(text.strip())
PdfReader(sys.argv[1]).pages[0].extract_text(visitor_text=v)
print(json.dumps({k: ' '.join(x) for k, x in runs.items()}))`, out]).toString());
  const want = { 1: /^Carlito/, 2: /^Carlito-Bold/, 6: /^Roboto/, 7: /^Selawik/, 8: /^Inconsolata/, 5: /^Gelasio-Italic/ };
  const got = Object.entries(want).map(([n, re]) => [n, Object.entries(per).some(([f, t]) => re.test(f) && t.includes(`Line ${n} set in this font`))]);
  ok(got.every(([, g]) => g), `${tag} each retyped line is written in its identified font (${got.map(([n, g]) => `line ${n}:${g ? 'ok' : 'MISSING'}`).join(', ')}; fonts: ${Object.keys(per).join(', ')})`);
  ok(/No syntax or stream encoding errors/.test(execFileSync('qpdf', ['--check', out]).toString()), `${tag} qpdf --check clean`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nfontid: ${results.filter(Boolean).length}/${results.length} passed`);
