// Fonts 2.16: the new look-alike families and "Your fonts". node tests/userfonts.mjs [base]   Desktop + phone touch.
// Look-alikes: tapping text set in Palatino / Bookman / New Century Schoolbook / Avant Garde names their same-width
//   twins (metric); Verdana, Impact, Gill Sans, Segoe UI, Century Gothic their nearest look-alikes (near); every new
//   family draws on screen and embeds in the saved PDF.
// Your fonts: Edit → Your fonts adds .ttf / .otf (CFF) / .woff files; .woff2, .ttc, a font whose licence forbids
//   embedding and a non-font file are refused with a reason. Added families show under "Your fonts" in every font menu,
//   draw on screen, are matched first ("exact, your font") when tapping text set in them, survive a reload, and are
//   embedded on save (CFF whole, TrueType subset). "＋ Add a font…" in a font menu opens the window and picks the
//   added font for the selected text. Remove takes a font out (and out of storage).
import fs from 'node:fs'; import { execFileSync, spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/userfonts'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });

// ---- fixture fonts (made from fonts on this machine; nothing is committed) ----
const DV = '/usr/share/fonts/truetype/dejavu', GY = '/usr/share/texmf/fonts/opentype/public/tex-gyre';
fs.copyFileSync(`${DV}/DejaVuSerif.ttf`, `${OUT}/DejaVuSerif.ttf`);
fs.copyFileSync(`${DV}/DejaVuSerif-Bold.ttf`, `${OUT}/DejaVuSerif-Bold.ttf`);
fs.copyFileSync(`${GY}/texgyreheros-regular.otf`, `${OUT}/texgyreheros-regular.otf`); // CFF outlines
fs.copyFileSync('/usr/share/fonts/truetype/freefont/FreeSerif.ttf', `${OUT}/FreeSerif.ttf`);
execFileSync('python3', ['-I', '-c', `
from fontTools.ttLib import TTFont
o = '${OUT}'
f = TTFont('${DV}/DejaVuSerif-Italic.ttf'); f.flavor = 'woff'; f.save(o + '/DejaVuSerif-Italic.woff')
f = TTFont('${DV}/DejaVuSerif-BoldItalic.ttf'); f.flavor = 'woff2'; f.save(o + '/DejaVuSerif-BoldItalic.woff2')
f = TTFont('${DV}/DejaVuSans-Bold.ttf'); f['OS/2'].fsType = 2
for r in f['name'].names:
    if r.nameID in (1, 4, 16): r.string = 'Locked Sans'
    if r.nameID == 6: r.string = 'LockedSans'
f.save(o + '/locked.ttf')
open(o + '/fake.ttc', 'wb').write(b'ttcf' + bytes(200))
open(o + '/notes.txt', 'w').write('not a font')
`]);

// ---- a PDF whose lines name fonts (not embedded, like the fontid test) ----
const CASES = [
  ['Palatino-Roman', 'metric', 'pagella'], ['Bookman-Light', 'metric', 'bonum'], ['NewCenturySchlbk-Roman', 'metric', 'schola'],
  ['AvantGarde-Book', 'metric', 'adventor'], ['Verdana', 'near', 'dejavu-sans'], ['Impact', 'near', 'anton'], ['GillSansMT', 'near', 'cabin'],
  ['SegoeUI', 'near', 'selawik'], ['CenturyGothic', 'near', 'adventor'], ['DejaVuSans-Mono', 'near', 'inconsolata'],
  ['ABCDEF+DejaVuSerif', 'guess', 'serif', 'exact', 'u-dejavuserif'], ['TeXGyreHeros-Regular', 'metric', 'sans', 'exact', 'u-texgyreheros'],
];
{
  const doc = await PL.PDFDocument.create(), page = doc.addPage([612, 792]), ctx = doc.context; const fonts = {}; let ops = '';
  CASES.forEach(([name], i) => { fonts['F' + i] = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: name, Encoding: 'WinAnsiEncoding' })); ops += `BT /F${i} 12 Tf 60 ${750 - i * 50} Td (Line ${i + 1} set in this font) Tj ET\n`; });
  page.node.Resources().set(PL.PDFName.of('Font'), ctx.obj(fonts)); page.node.set(PL.PDFName.of('Contents'), ctx.register(ctx.flateStream(ops)));
  fs.writeFileSync(`${OUT}/named.pdf`, await doc.save());
}

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const pick = async (tab, tool) => {
    await p.click(`.tab[data-tab="${tab}"]`);
    if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await p.click(`#tray .tool[data-t="${tool}"]`); }
    else await p.click(`#toolstrip .tool[data-t="${tool}"]`);
    await p.waitForTimeout(150);
  };
  const tap = async (sel) => { const el = await p.waitForSelector(sel, { state: 'visible', timeout: 8000 }); if (mobile) await el.tap(); else await el.click(); };
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/named.pdf`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);

  // tap line i in Edit text mode and read what it was identified as
  const idLine = async (i) => {
    await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(500);
    const pt = await p.evaluate((i) => { const { S, V } = window.__pdfstudio; const sc = V.scroller; const want = 750 - i * 50;
      const pv = V.views.get(S.pages[0].key); const [, vy] = pv.vp.convertToViewportPoint(70, want + 3); sc.scrollTop = pv.el.offsetTop + vy - sc.clientHeight / 2;
      const r0 = pv.el.getBoundingClientRect(); const y = r0.top + vy; const bx = [...document.querySelectorAll('.tbox')].map(b => b.getBoundingClientRect()).find(r => r.top - 3 <= y && r.bottom + 3 >= y); return bx ? [bx.left + 8, (bx.top + bx.bottom) / 2] : null; }, i);
    if (!pt) return null;
    if (mobile) await p.touchscreen.tap(...pt); else await p.mouse.click(...pt);
    await p.waitForTimeout(400);
    const got = await p.evaluate((i) => { const o = window.__pdfstudio.S.pages[0].objs.filter(o => o.type === 'textedit').find(o => o.orig.startsWith(`Line ${i + 1} `)); return o && { kind: o.srcFont.kind, fam: o.family, note: o.srcFont.note }; }, i);
    await p.keyboard.press('End'); await p.keyboard.type('.'); await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    return got;
  };
  // 1) look-alikes before any font is added
  for (let i = 0; i < CASES.length - 2; i++) { // (the last two are tapped once your fonts are added)
    const [name, kind, fam] = CASES[i]; const got = await idLine(i);
    ok(got && got.kind === kind && got.fam === fam, `${tag} ${name} → ${got ? `${got.kind}, ${got.fam}: “${got.note}”` : 'no box'}`);
  }
  const newFams = ['DejaVu Sans', 'Cabin', 'Anton', 'Selawik', 'Adventor', 'Pagella', 'Bonum', 'Schola'];
  const loaded = await p.evaluate(async (fams) => { const out = []; for (const f of fams) { await document.fonts.load(`16px "${f}"`, 'Ab'); out.push(document.fonts.check(`16px "${f}"`, 'Ab')); } return out; }, newFams);
  ok(loaded.every(Boolean), `${tag} the 8 new look-alike families load on screen (${loaded.filter(Boolean).length}/8)`);
  const menu0 = await p.evaluate(() => { const s = document.createElement('select'); window.__pdfstudio.state.fontOptions(s, 'pagella'); return { groups: [...s.querySelectorAll('optgroup')].map(g => g.label), add: [...s.options].some(o => o.value === '__add-font'), labels: [...s.options].map(o => o.textContent) }; });
  ok(menu0.groups[0] === 'Your fonts' && menu0.add && menu0.labels.includes('Pagella (Palatino widths)') && menu0.labels.includes('Source Sans 3 (Myriad style)'), `${tag} font menu: ${menu0.groups.join(' / ')}; “＋ Add a font…” offered; labels say what each stands in for`);

  // 2) Edit → Your fonts: add a batch with good and bad files
  await pick('edit', '@fonts');
  await p.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelector('.uf'));
  ok(/No fonts added yet/.test(await p.textContent('.uf-list')), `${tag} Your fonts opens (empty)`);
  await p.setInputFiles('.uf input[type=file]', ['DejaVuSerif.ttf', 'DejaVuSerif-Bold.ttf', 'DejaVuSerif-Italic.woff', 'texgyreheros-regular.otf', 'DejaVuSerif-BoldItalic.woff2', 'fake.ttc', 'locked.ttf', 'notes.txt'].map(f => `${OUT}/${f}`));
  await p.waitForFunction(() => /Added/.test(document.querySelector('.uf-status')?.textContent || ''), null, { timeout: 20000 });
  const st = await p.textContent('.uf-status');
  ok(/Added DejaVu Serif Regular, DejaVu Serif Bold, DejaVu Serif Italic, TeX Gyre Heros Regular/.test(st), `${tag} 4 good files added: “${st.slice(0, 120)}…”`);
  ok(/WOFF2/.test(st) && /\.ttc/.test(st) && /licence doesn’t allow embedding/.test(st) && /notes\.txt isn’t a font file/.test(st), `${tag} refused with a reason each: woff2, ttc, no-embedding licence, not a font`);
  const rows = await p.$$eval('.uf-fam', rs => rs.map(r => r.querySelector('.uf-name').textContent + ': ' + [...r.querySelectorAll('.uf-face > span:first-child')].map(s => s.textContent).join(', ')));
  ok(rows.length === 2 && rows.includes('DejaVu Serif: Regular, Bold, Italic') && rows.includes('TeX Gyre Heros: Regular'), `${tag} list: ${rows.join(' | ')}`);
  await tap('#modalActions .primary'); await p.waitForTimeout(200);
  const fam = await p.evaluate(() => { const F = window.__pdfstudio.state.FAMILIES['u-dejavuserif']; return F && { has: F.has, css: F.css, label: F.label, group: F.group }; });
  ok(fam && fam.has.join() === 'true,true,true,false' && fam.group === 'user', `${tag} DejaVu Serif family: faces ${fam?.has}`);
  const drawn = await p.evaluate(async () => { const F = window.__pdfstudio.state.FAMILIES; const out = []; for (const [k, w, s] of [['u-dejavuserif', 400, 'normal'], ['u-dejavuserif', 700, 'normal'], ['u-dejavuserif', 400, 'italic'], ['u-texgyreheros', 400, 'normal']]) { const f = `${s} ${w} 16px "${F[k].css}"`; await document.fonts.load(f, 'Ab'); out.push(document.fonts.check(f, 'Ab')); } return out; });
  ok(drawn.every(Boolean), `${tag} your fonts draw on screen (${drawn.filter(Boolean).length}/4 faces)`);
  const menu1 = await p.evaluate(() => { const s = document.createElement('select'); window.__pdfstudio.state.fontOptions(s, 'sans'); const g = s.querySelector('optgroup'); return [g.label, ...[...g.children].map(o => o.textContent)]; });
  ok(menu1.join('|') === 'Your fonts|DejaVu Serif|TeX Gyre Heros|＋ Add a font…', `${tag} menu group: ${menu1.join(' · ')}`);

  // 3) text set in your fonts is matched first, exactly
  for (const i of [10, 11]) {
    const [name, , , kind, fm] = CASES[i]; const got = await idLine(i);
    ok(got && got.kind === kind && got.fam === fm && /your font: exact match/.test(got.note), `${tag} ${name} → ${got ? `${got.kind}, ${got.fam}: “${got.note}”` : 'no box'}`);
  }
  // 4) "＋ Add a font…" from the font menu of a selected text box picks the new font for it
  await pick('edit', 'text');
  const at = await p.evaluate(() => { const { S, V } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); V.scroller.scrollTop = pv.el.offsetTop + pv.el.offsetHeight * 0.95 - V.scroller.clientHeight / 2; const r = pv.el.getBoundingClientRect(); return [r.left + r.width * 0.5, r.top + r.height * 0.95]; });
  if (mobile) await p.touchscreen.tap(...at); else await p.mouse.click(...at);
  await p.waitForSelector('.inl-ed', { timeout: 3000 }); await p.keyboard.type('Freely typed'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  const tid = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'text')?.id);
  ok(!!tid, `${tag} a new text box to try the menu on`);
  if (!(await p.$('#propbar:not([hidden]) select[aria-label="Font"]'))) { // select it with a tap on it
    const c = await p.evaluate((id) => { const r = document.querySelector(`g[data-id="${id}"]`).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, tid);
    await pick('edit', 'select'); if (mobile) await p.touchscreen.tap(...c); else await p.mouse.click(...c); await p.waitForTimeout(300);
  }
  await p.evaluate(() => document.querySelector('.pb-more[aria-expanded="false"]')?.click()); // (on a phone under •••)
  const sel = await p.$('#propbar select[aria-label="Font"]');
  ok(!!sel, `${tag} the selected text shows a font menu`);
  if (sel) {
    await sel.selectOption('__add-font');
    await p.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelector('.uf'));
    ok((await p.$$('.uf-fam [data-act="uf-use"]')).length === 2, `${tag} “＋ Add a font…” opens Your fonts with a Use button per family`);
    await p.setInputFiles('.uf input[type=file]', `${OUT}/FreeSerif.ttf`);
    await p.waitForFunction(() => document.querySelector('#modal').hidden, null, { timeout: 20000 });
    await p.waitForTimeout(400);
    const f2 = await p.evaluate((id) => window.__pdfstudio.S.pages[0].objs.find(o => o.id === id)?.family, tid);
    const shown = await p.evaluate(() => document.querySelector('#propbar select[aria-label="Font"]')?.value);
    ok(f2 === 'u-freeserif' && shown === 'u-freeserif', `${tag} adding from the menu picks it for the text (${f2}, menu shows ${shown})`);
  }
  // 5) save: your fonts are embedded (TrueType subset; the CFF one whole), text extracts, file is clean
  await p.evaluate(() => { window.__pdfstudio.setTool('select'); });
  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 30000 });
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const out = `${OUT}/saved-${mobile ? 'touch' : 'desk'}.pdf`; await dl.saveAs(out);
  const pf = sh('pdffonts', [out]).stdout;
  ok(/DejaVuSerif\S*\s+CID TrueType/.test(pf) && /FreeSerif\S*\s+CID TrueType/.test(pf) && /TeXGyreHeros\S*\s+CID Type 0C/.test(pf), `${tag} saved PDF embeds DejaVu Serif, FreeSerif (TrueType) and TeX Gyre Heros (CFF):\n${pf.split('\n').filter(l => /DejaVuSerif|FreeSerif|Heros/.test(l)).join('\n')}`);
  // each retyped line is written in its font (read per font: the original glyphs stay underneath)
  const per = JSON.parse(execFileSync('python3', ['-c', `
import json, sys
from pypdf import PdfReader
runs = {}
def v(text, cm, tm, fd, fs):
    if fd and text.strip(): runs.setdefault(str(fd.get('/BaseFont', '?')).lstrip('/').split('+')[-1], []).append(text.strip())
PdfReader(sys.argv[1]).pages[0].extract_text(visitor_text=v)
print(json.dumps({k: ' '.join(x) for k, x in runs.items()}))`, out]).toString());
  const inFont = (re, t) => Object.entries(per).some(([f, x]) => re.test(f) && x.includes(t));
  const wantRuns = [[/^DejaVuSerif-\d/, 'Line 11 set in this font'], [/^TeXGyreHeros-Regular-\d/, 'Line 12 set in this font'], [/^FreeSerif/, 'Freely typed'], [/^PagellaPS-Regular/, 'Line 1 set in this font'], [/^Anton-Regular/, 'Line 6 set in this font'], [/^Selawik-Regular/, 'Line 8 set in this font']];
  const miss = wantRuns.filter(([re, t]) => !inFont(re, t)).map(([re, t]) => `${t} in ${re}`);
  ok(!miss.length, `${tag} each line is written in its font${miss.length ? ' – missing: ' + miss.join('; ') + ' (fonts: ' + Object.keys(per).join(', ') + ')' : ''}`);
  const chk = sh('qpdf', ['--check', out]).stdout, rend = sh('pdftoppm', ['-r', '40', '-png', out, `${OUT}/r-${mobile ? 't' : 'd'}`]);
  const look = ['PagellaPS', 'BonumPS', 'ScholaPS', 'AdventorPS', 'DejaVuSans', 'Anton', 'Cabin', 'Selawik', 'Inconsolata'];
  ok(look.every(n => new RegExp(n + '\\S*\\s+CID TrueType').test(pf)), `${tag} the retyped lines embed their look-alikes: ${look.filter(n => !new RegExp(n + '\\S*\\s+CID TrueType').test(pf)).join(', ') || 'all 9'}`);
  ok(/No syntax or stream encoding errors/.test(chk) && !(rend.stderr || '').trim(), `${tag} qpdf --check clean, renders with no font errors or warnings ${rend.stderr || ''}`);
  if (sh('which', ['gs']).status === 0) {
    const gs = sh('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=png16m', '-r40', `-sOutputFile=${OUT}/gs-${mobile ? 't' : 'd'}.png`, out]);
    ok(gs.status === 0 && !/error|warning/i.test((gs.stderr || '') + (gs.stdout || '')), `${tag} Ghostscript (a second reader) renders it cleanly ${((gs.stderr || '') + (gs.stdout || '')).slice(0, 200)}`);
  } else console.log('SKIP Ghostscript not installed (second-reader check)');

  // 6) survives a reload; Remove takes it out (and out of storage)
  await p.evaluate(() => { window.__pdfstudio.S.dirty = false; });
  await p.reload(); await p.waitForSelector('.tile');
  await p.waitForFunction(() => window.__pdfstudio?.UserFonts?.list().length >= 5, null, { timeout: 10000 }).catch(() => { });
  const after = await p.evaluate(() => window.__pdfstudio.UserFonts.list().map(r => r.family + ' ' + r.slot).sort());
  ok(after.length === 5, `${tag} after a reload your fonts are still there (${after.join(', ')})`);
  await p.evaluate(() => { window.__pdfstudio.Panels.action('fonts'); });
  await p.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelectorAll('.uf-fam').length === 3);
  await tap('.uf-fam[data-key="u-texgyreheros"] [data-act="uf-remove"]');
  await p.waitForFunction(() => !document.querySelector('.uf-fam[data-key="u-texgyreheros"]'));
  const said = await p.textContent('.uf-status');
  ok(/Removed TeX Gyre Heros Regular\. Text set in it now uses the default font\./.test(said), `${tag} Remove: “${said}”`);
  await tap('#modalActions .primary');
  await p.reload(); await p.waitForSelector('.tile'); await p.waitForTimeout(800);
  const after2 = await p.evaluate(() => ({ n: window.__pdfstudio.UserFonts.list().length, fam: !!window.__pdfstudio.state.FAMILIES['u-texgyreheros'] }));
  ok(after2.n === 4 && !after2.fam, `${tag} removed for good (${after2.n} files left)`);
  // clean storage for the next run
  await p.evaluate(async () => { for (const r of window.__pdfstudio.UserFonts.list()) await window.__pdfstudio.UserFonts.remove(r.id); });
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
console.log(`\nuserfonts: ${results.filter(Boolean).length}/${results.length} passed`);
