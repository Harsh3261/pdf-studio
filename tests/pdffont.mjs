// Edit text in the PDF's own font (2.26). node tests/pdffont.mjs [base]
// Fixtures made like real files: LibreOffice (TrueType subsets, WinAnsi: FreeSerif Italic, Open Sans) and pdfLaTeX
// (a Type 1 subset: Charter). A line is tapped in Edit text: it is retyped in the font embedded in the PDF (not a
// look-alike), named as such; the saved file draws the new words with that font's own shapes and widths, keeps the
// text copyable (pdftotext), passes qpdf; a letter the subset never had comes from the look-alike, and the save says so.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/pdffont' + (new URL(BASE).port || ''); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
if (!fs.existsSync(`${OUT}/both.pdf`)) {
  fs.writeFileSync(`${OUT}/lo.html`, `<html><body>
<p style="font-family:'FreeSerif'; font-style:italic; font-size:16pt">Pressure rating 3000 PSI</p>
<p style="font-family:'Open Sans'; font-size:12pt">Measured with the depth gauge at receiving</p></body></html>`);
  sh('soffice', ['--headless', '--convert-to', 'pdf:writer_pdf_Export', 'lo.html'], { cwd: OUT, timeout: 120000 });
  fs.writeFileSync(`${OUT}/tex.tex`, '\\documentclass{article}\\usepackage[T1]{fontenc}\\usepackage{charter}\\pagestyle{empty}\n\\begin{document}\\Large Torque spec 45 Nm checked\\end{document}\n');
  sh('pdflatex', ['-interaction=batchmode', 'tex.tex'], { cwd: OUT, timeout: 120000 });
  // (some LibreOffice versions put an empty page first: the one with the words)
  const pg = [1, 2, 3].find(n => (sh('pdftotext', ['-f', `${n}`, '-l', `${n}`, 'lo.pdf', '-'], { cwd: OUT }).stdout || '').includes('Pressure')) || 1;
  sh('qpdf', ['--empty', '--pages', 'lo.pdf', `${pg}`, 'tex.pdf', '--', 'both.pdf'], { cwd: OUT });
}
const words = (f, pg) => [...sh('pdftotext', ['-bbox', '-f', String(pg), '-l', String(pg), f, '-']).stdout.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(m => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: m[5] }));
const W0 = [words(`${OUT}/both.pdf`, 1), words(`${OUT}/both.pdf`, 2)];
const wid = (W, t) => { const w = W.filter(w => w.t === t).at(-1); return w ? w.x1 - w.x0 : NaN; };

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE); await p.waitForSelector('.tile');
  await p.setInputFiles('#fileOpen', `${OUT}/both.pdf`);
  await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(800);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext'));
  // tap the line starting with `start` on page pi; type `text`
  const edit = async (pi, start, text, wait = 700) => {
    const pt = await p.evaluate(async ([pi, start]) => {
      const { S, V, state } = window.__pdfstudio; const e = S.pages[pi], pv = V.views.get(e.key);
      const L = (await state.textLines(e)).find(l => l.str.startsWith(start)); if (!L) return null;
      const [x, y] = pv.vp.convertToViewportPoint(L.x + 4, L.y + L.size * 0.3);
      V.scroller.scrollTop = pv.el.offsetTop + y - V.scroller.clientHeight / 2;
      const r = pv.el.getBoundingClientRect(); return [r.left + x, r.top + y];
    }, [pi, start]);
    if (!pt) return null;
    await p.waitForTimeout(wait); // the page's text boxes – and its fonts – get ready
    const pt2 = await p.evaluate(async ([pi, start]) => { const { S, V, state } = window.__pdfstudio; const e = S.pages[pi], pv = V.views.get(e.key); const L = (await state.textLines(e)).find(l => l.str.startsWith(start)); const [x, y] = pv.vp.convertToViewportPoint(L.x + 4, L.y + L.size * 0.3); const r = pv.el.getBoundingClientRect(); return [r.left + x, r.top + y]; }, [pi, start]);
    if (mobile) await p.touchscreen.tap(...pt2); else await p.mouse.click(...pt2);
    await p.waitForSelector('textarea', { timeout: 5000 });
    const o = await p.evaluate(([pi, start]) => { const o = window.__pdfstudio.S.pages[pi].objs.find(o => o.type === 'textedit' && o.orig.startsWith(start)); return o && { family: o.family, kind: o.srcFont.kind, short: o.srcFont.short, note: o.srcFont.note, css: getComputedStyle(document.querySelector('textarea')).fontFamily }; }, [pi, start]);
    if (!wait) { await p.waitForTimeout(1500); o.after = await p.evaluate(([pi, start]) => window.__pdfstudio.S.pages[pi].objs.find(o => o.type === 'textedit' && o.orig.startsWith(start))?.family, [pi, start]); }
    await p.fill('textarea', text); await p.waitForTimeout(150);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(300);
    return o;
  };
  // tapped at once, before the font was ready: the line switches to the PDF's font as soon as it is
  await p.evaluate(async () => { const D = await import('./js/docfonts.js?v=' + window.__pdfstudio.version); D._test.reset(); D._test.delay = 900; });
  const early = await edit(0, 'Measured', 'Measured with the depth gauge at receiving: OK', 0);
  await p.evaluate(async () => { const D = await import('./js/docfonts.js?v=' + window.__pdfstudio.version); D._test.delay = 0; });
  ok(early && /^doc-/.test(early.after || ''), `${tag} a line tapped before its font was ready moves to the PDF's font when it is (${early?.family} → ${early?.after})`);
  const a = await edit(0, 'Pressure', 'PSI 3000 rating Pressure');
  ok(a && /^doc-/.test(a.family) && a.kind === 'pdf' && /FreeSerif/.test(a.short), `${tag} FreeSerif Italic line (LibreOffice, TrueType subset) → its own font: “${a?.short}” (${a?.family})`);
  ok(a && /embedded in this PDF/.test(a.note) && /PSD-/.test(a.css), `${tag} the note says so; the editor types in it (${a?.css})`);
  const c = await edit(1, 'Torque', 'Torque spec 54 Nm checked');
  ok(c && /^doc-/.test(c.family) && /Charter/.test(c.short), `${tag} Charter line (pdfLaTeX, Type 1 subset) → its own font: “${c?.short}”`);
  const m = await p.evaluate(() => { const o = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit' && o.orig.startsWith('Measured')); return o && { family: o.family, short: o.srcFont.short }; });
  ok(m && /^doc-/.test(m.family) && /OpenSans/.test(m.short.replace(/\s/g, '')), `${tag} Open Sans line → its own font: “${m?.short}” (the “:” and “K” it never used will come from the look-alike)`);
  const menu = await p.evaluate(() => { const s = document.createElement('select'); window.__pdfstudio.state.fontOptions(s, 'sans'); return [...s.querySelectorAll('optgroup')].map(g => g.label + ':' + g.children.length); });
  ok(menu[0].startsWith('This PDF’s fonts:') && +menu[0].split(':')[1] >= 3, `${tag} font menu lists this PDF's fonts first (${menu.join(', ')})`);

  await p.click('#btnSave'); await p.waitForSelector('.save-status.ok, .save-status.err', { timeout: 60000 });
  const st = await p.textContent('.save-status'), warn = await p.evaluate(() => document.querySelector('#sheet').textContent);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]);
  const f = `${OUT}/saved-${mobile ? 't' : 'd'}.pdf`; await dl.saveAs(f);
  ok(/Ready|Saved to Recents/.test(st) && /has only the letters the PDF used – “[^”]+” (was|were) saved in /i.test(warn), `${tag} saved; the save names the letters missing from the PDF font and the font used instead (${warn.slice(0, 90)})`);
  const fonts = sh('pdffonts', [f]).stdout;
  ok(/No syntax or stream encoding errors/.test(sh('qpdf', ['--check', f]).stdout), `${tag} qpdf: clean`);
  const txt1 = sh('pdftotext', ['-f', '1', '-l', '1', f, '-']).stdout, txt2 = sh('pdftotext', ['-f', '2', '-l', '2', f, '-']).stdout;
  // (the old words stay in the file under the cover, so check the new words by place: the new line starts with them)
  const nw = (W, y, list) => { const L = W.filter(w => Math.abs(w.y1 - y) < 1.5); return list.every(t => L.some(w => w.t === t)); };
  const y1 = W0[0].find(w => w.t === 'Pressure').y1, y2 = W0[0].find(w => w.t === 'Measured').y1, y3 = W0[1].find(w => w.t === 'Torque').y1;
  const W1x = [words(f, 1), words(f, 2)];
  ok(nw(W1x[0], y1, ['PSI', '3000', 'rating', 'Pressure']) && nw(W1x[0], y2, ['receiving:', 'OK']) && nw(W1x[1], y3, ['54']) && /receiving: OK/.test(txt1), `${tag} new text is real, copyable text (pdftotext finds “receiving: OK”, “54”…)`);
  const W1 = [words(f, 1), words(f, 2)];
  const wP = wid(W1[0], 'Pressure'), wP0 = wid(W0[0], 'Pressure'), wT = wid(W1[1], 'Torque'), wT0 = wid(W0[1], 'Torque'), wM = wid(W1[0], 'Measured'), wM0 = wid(W0[0], 'Measured');
  ok(Math.abs(wP - wP0) < 0.3 && Math.abs(wT - wT0) < wT0 * 0.04 && Math.abs(wM - wM0) < 0.3, `${tag} retyped words as wide as the PDF's own (LaTeX's “Torque” is kerned T–o, ours is not) (Pressure ${wP.toFixed(2)}/${wP0.toFixed(2)}, Torque ${wT.toFixed(2)}/${wT0.toFixed(2)}, Measured ${wM.toFixed(2)}/${wM0.toFixed(2)})`);
  // the same shapes: the new “Pressure” (now last on its line) rendered next to the original's
  const r = sh('python3', ['-c', `
import subprocess
from PIL import Image, ImageChops
def png(src, name):
    subprocess.run(['pdftoppm','-r','288','-f','1','-l','1','-png','-singlefile',src,'${OUT}/'+name]); return Image.open('${OUT}/'+name+'.png').convert('L')
a = png('${OUT}/both.pdf','o'); b = png('${f}','n'); k = 4
def crop(im, w): return im.crop((int(w[0]*k)-2, int(w[1]*k)-2, int(w[2]*k)+2, int(w[3]*k)+2))
o = crop(a, (${['x0', 'y0', 'x1', 'y1'].map(k => W0[0].find(w => w.t === 'Pressure')[k]).join(',')})); n = crop(b, (${['x0', 'y0', 'x1', 'y1'].map(k => W1[0].filter(w => w.t === 'Pressure').at(-1)[k]).join(',')}))
n = n.resize(o.size)
d = ImageChops.difference(o, n); print(sum(1 for v in d.getdata() if v > 96), o.size[0]*o.size[1])`]).stdout.trim().split(' ').map(Number);
  ok(r.length === 2 && r[0] < r[1] * 0.06, `${tag} the retyped “Pressure” has the PDF's own letter shapes (${r[0]} of ${r[1]} pixels differ)`);
  ok(/FreeSerif/i.test(fonts) && /Charter/i.test(fonts), `${tag} the saved file embeds the PDF's fonts for the new text:\n${fonts.split('\n').filter(l => /FreeSerif|Charter|OpenSans/i.test(l)).join('\n')}`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\npdffont: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
