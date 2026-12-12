// 2.46.9: superscript and subscript – the small raised “th” of 4th, the 2 of H₂O. Read from the PDF as part of their
// line (not a stray line of their own), kept when the line is edited and saved, and typed with x² / x₂ on the letters
// chosen. A word in two looks wraps whole. node tests/fixes2469b.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2469b'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
sh('python3', ['-c', `
from reportlab.pdfgen import canvas
c = canvas.Canvas('${OUT}/s.pdf', pagesize=(612, 792))
def run(x, y, parts):
    for t, sz, rise in parts:
        c.setFont('Helvetica', sz); c.drawString(x, y + rise, t); x += c.stringWidth(t, 'Helvetica', sz)
run(72, 700, [('Inspection due on the 4', 12, 0), ('th', 7.4, 4.1), (' of May at 2 pm.', 12, 0)])
run(72, 660, [('Coolant is H', 12, 0), ('2', 7.4, -1.7), ('O with 5 % glycol.', 12, 0)])
run(72, 620, [('A plain line with nothing raised.', 12, 0)])
c.setFont('Helvetica', 7.4); c.drawString(72 + c.stringWidth('Brand', 'Helvetica', 12), 584.1, 'TM')  # the mark written first
c.setFont('Helvetica', 12); c.drawString(72, 580, 'Brand')
c.save()
`]);
const words = (f) => { const x = sh('python3', ['-c', `import pdfplumber,json
p=pdfplumber.open('${f}').pages[0]
print(json.dumps([[c['text'],round(c['size'],1),round(792-c['y0'] - 0, 1)] for c in p.chars]))`]).stdout; return JSON.parse(x || '[]'); };
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true, serviceWorkers: 'block' });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', `${OUT}/s.pdf`);
await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 1); await p.waitForTimeout(600);
await p.evaluate(() => { window.__pdfstudio.setTab('edit'); window.__pdfstudio.setTool('edittext'); });
await p.waitForFunction(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key)?.lines?.length; }, null, { timeout: 20000 });
const lines = await p.evaluate(() => { const { S, V } = window.__pdfstudio; return V.views.get(S.pages[0].key).lines.map(l => l.str); });
ok(lines[3] === 'BrandTM', `a mark written before its word joins it (${lines[3]})`);
ok(lines.length === 4 && lines[0] === 'Inspection due on the 4th of May at 2 pm.' && lines[1] === 'Coolant is H2O with 5 % glycol.', `the raised “th” and lowered “2” read as part of their lines (${JSON.stringify(lines)})`);

// edit the 4th line: the “th” stays raised and small
const sp = await p.evaluate(async () => { const { S, V, Panels } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key);
  Panels.editLine(pv, pv.lines[0]); await new Promise(r => setTimeout(r, 400)); const x = S.pages[0].objs.find(o => o.type === 'textedit'); return x.spans; });
ok(sp && sp.some(z => z.t === 'th' && z.sup) && !sp.some(z => z.sup && z.t !== 'th'), `editing the line keeps “th” as superscript (${JSON.stringify(sp)})`);
// type at the end: “ and 21st”, then make “st” superscript with x²
await p.evaluate(() => { const ta = document.querySelector('textarea'); ta.focus(); ta.setSelectionRange(ta.value.length - 1, ta.value.length - 1); });
await p.keyboard.type(' and the 21st');
const after = await p.evaluate(() => { const x = window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit'); return { text: x.text, sp: x.spans }; });
ok(after.text === 'Inspection due on the 4th of May at 2 pm and the 21st.' && !after.sp.some(z => z.sup && /and|21/.test(z.t)), `text typed after it is plain (${JSON.stringify(after.sp)})`);
await p.evaluate(() => { const ta = document.querySelector('textarea'); const i = ta.value.indexOf('21st') + 2; ta.focus(); ta.setSelectionRange(i, i + 2); ta.dispatchEvent(new Event('select')); document.dispatchEvent(new Event('selectionchange')); });
await p.waitForTimeout(200);
const btn = await p.$('#propbar [data-act="text-sup"]');
ok(!!btn, 'the text bar has x² (superscript) and x₂ (subscript)');
if (btn) { await p.evaluate(() => document.querySelector('#propbar [data-act="text-sup"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))); await p.evaluate(() => document.querySelector('#propbar [data-act="text-sup"]').click()); await p.waitForTimeout(250); }
const sp2 = await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.find(o => o.type === 'textedit').spans);
ok(sp2.some(z => z.t === 'st' && z.sup) && sp2.some(z => z.t === 'th' && z.sup), `x² on “st” makes it superscript (${JSON.stringify(sp2)})`);
// on screen: the raised letters are a smaller tspan moved up
const scr = await p.evaluate(() => { const ts = [...document.querySelectorAll('.page svg tspan')].find(t => t.textContent === 'st'); return ts ? { fs: +ts.getAttribute('font-size'), dy: +ts.getAttribute('dy') } : null; });
ok(scr && scr.fs < 9 && scr.dy < -3, `shown smaller and raised on the page (${JSON.stringify(scr)})`);
await p.keyboard.press('Escape'); await p.waitForTimeout(400);

// the H2O line: edit and save untouched words – the 2 stays lowered
await p.evaluate(async () => { const { S, V, Panels } = window.__pdfstudio; const pv = V.views.get(S.pages[0].key); Panels.editLine(pv, pv.lines.find(l => /Coolant/.test(l.str))); await new Promise(r => setTimeout(r, 400)); });
await p.evaluate(() => { const ta = document.querySelector('textarea'); ta.focus(); ta.setSelectionRange(ta.value.indexOf('5'), ta.value.indexOf('5') + 1); });
await p.keyboard.type('7'); await p.keyboard.press('Escape'); await p.waitForTimeout(400);
await p.click('#btnSave'); await p.waitForSelector('.save-status.ok', { timeout: 60000 });
const [d] = await Promise.all([p.waitForEvent('download'), p.click('.save-actions .btn:has-text("Download")')]); await d.saveAs(`${OUT}/out.pdf`);
const ch = words(`${OUT}/out.pdf`);
const at = (s, k = 0) => { const t = ch.map(c => c[0]).join(''); let i = -1; for (let n = 0; n <= k; n++) i = t.indexOf(s, i + 1); return i < 0 ? null : ch.slice(i, i + s.length); };
const four = at('4th'), th = four && four.slice(1), two = at('H2O');
const base = (c) => c[2]; // (from the top of the page to the letter's foot)
ok(th && th[0][1] < 9 && four[0][1] > 11 && base(th[0]) < base(four[0]) - 2.5, `saved: “th” small (${th?.[0][1]} pt) and raised above the 4 (${four && th ? (base(four[0]) - base(th[0])).toFixed(1) : '?'} pt)`);
const stc = ch.findIndex((c, i) => c[0] === 's' && ch[i + 1]?.[0] === 't' && ch[i - 1]?.[0] === '1');
ok(stc > 0 && ch[stc][1] < 9 && base(ch[stc]) < base(ch[stc - 1]) - 2.5, `saved: the typed “st” of 21st small and raised`);
ok(two && two[1][1] < 9 && base(two[1]) > base(two[0]) + 0.4 && /with 7 % glycol/.test(sh('pdftotext', [`${OUT}/out.pdf`, '-']).stdout), `saved: H₂O keeps its lowered 2 after an edit elsewhere in the line`);
const txt = sh('pdftotext', [`${OUT}/out.pdf`, '-']).stdout;
ok((txt.match(/Inspection/g) || []).length === 1 && !/5 % glycol/.test(txt), 'the old lines are gone from the saved page (no doubled text)');

// a new text box: type 2nd, choose “nd”, x² — and a narrow box wraps “2nd” whole
const nb = await p.evaluate(async () => { const S2 = window.__pdfstudio.state;
  const o = { type: 'text', text: 'Due the 22nd', size: 12, family: 'sans', color: '#000000', wrapW: 0 };
  S2.styleRange(o, 10, 12, 'sup', true); const one = JSON.stringify(o.spans);
  o.text = 'aaaa bbbb cccc 22nd'; o.spans = null; S2.styleRange(o, 17, 19, 'sup', true); o.wrapW = S2.measure('aaaa bbbb cccc 22', o) - 2;
  const L = S2.layoutRich(o).map(l => l.segs.map(s => s.t).join(''));
  S2.styleRange(o, 17, 19, 'sub', true); const swap = JSON.stringify(o.spans);
  return { one, L, swap };
}).catch(e => ({ err: e.message }));
ok(nb.one === '[{"t":"Due the 22"},{"t":"nd","sup":true}]', `x² on letters of a text box (${nb.one || nb.err})`);
ok(JSON.stringify(nb.L) === '["aaaa bbbb cccc","22nd"]', `a word in two looks wraps whole (${JSON.stringify(nb.L)})`);
ok(/"nd","sub":true/.test(nb.swap) && !/"sup"/.test(nb.swap), 'superscript and subscript replace each other');
// Save as Word: Word's own superscript / subscript runs
{
  const b64 = fs.readFileSync(`${OUT}/s.pdf`).toString('base64');
  const out = await p.evaluate(async (b64) => { const { pdfToDocx } = await import('./js/word.js?v=' + window.__pdfstudio.version); const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); const d = await pdfToDocx(u); const a = new Uint8Array(await d.blob.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); }, b64);
  fs.writeFileSync(`${OUT}/w.docx`, Buffer.from(out, 'base64'));
  const x = sh('python3', ['-c', `import docx
d=docx.Document('${OUT}/w.docx')
print('|'.join(f"{r.text}:{'sup' if r.font.superscript else 'sub' if r.font.subscript else ''}" for p in d.paragraphs for r in p.runs if r.text.strip()))`]).stdout.trim();
  ok(/(^|\|)th:sup/.test(x) && /(^|\|)2:sub/.test(x) && /Inspection due on the 4:/.test(x), `Save as Word: “th” is a Word superscript, the 2 of H₂O a subscript (${x.slice(0, 160)})`);
}
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); if (!results.some(r => !r)) fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(r => !r).length; console.log(`fixes2469b: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
