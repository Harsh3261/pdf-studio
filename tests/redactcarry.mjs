// Redacted text that an edit had pushed on to the next page must be gone from the WHOLE saved file (1.6.11: a copy stayed
// in the catalog's /VistaCarry). Also: ?gdrive_client_id= asks first; tiles left-aligned.
// node tests/redactcarry.mjs [base]
import fs from 'node:fs';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = '/tmp/redactcarry'; fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const SECRET = 'SECRET-4471';
// every object and decoded stream of the file, strings as text
async function everything(path) {
  const d = await PL.PDFDocument.load(fs.readFileSync(path), { updateMetadata: false }); let t = '';
  for (const [, o] of d.context.enumerateIndirectObjects()) {
    t += o.toString() + '\n';
    const walk = (x) => { if (x instanceof PL.PDFHexString || x instanceof PL.PDFString) { try { t += x.decodeText() + '\n'; } catch { } } else if (x instanceof PL.PDFArray) x.asArray().forEach(walk); else if (x instanceof PL.PDFDict) x.values().forEach(walk); else if (x?.dict) walk(x.dict); };
    walk(o);
    if (o instanceof PL.PDFRawStream) { try { const s = Buffer.from(PL.decodePDFRawStream(o).decode()).toString('latin1'); t += s + s.replace(/<([0-9a-fA-F]+)>/g, (_, h) => Buffer.from(h, 'hex').toString('latin1')); } catch { } }
  }
  return { t, carry: !!d.catalog.get(PL.PDFName.of('VistaCarry')) };
}
const d = await PL.PDFDocument.create(), f = await d.embedFont(PL.StandardFonts.Helvetica);
for (let p = 0; p < 2; p++) { const g = d.addPage([612, 792]); for (let i = 0; i < (p ? 12 : 46); i++) g.drawText(`Paragraph text page ${p + 1} line ${i + 1} with ordinary words that fill the width of this page`, { x: 72, y: 720 - 14 * i, size: 11, font: f }); }
fs.writeFileSync(`${OUT}/in.pdf`, await d.save());

const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const open = async (path) => { const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', path); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2); await p.waitForTimeout(800); return p; };
const build = async (p, name) => { const s = await p.evaluate(async () => { await window.__pdfstudio.Flow.settled(); const o = await window.__pdfstudio.save.buildPdf(); let t = ''; for (const c of o.bytes) t += String.fromCharCode(c); return btoa(t); }); fs.writeFileSync(`${OUT}/${name}`, Buffer.from(s, 'base64')); return everything(`${OUT}/${name}`); };
{
  const p = await open(`${OUT}/in.pdf`);
  await p.evaluate(() => window.__pdfstudio.setTool('edittext')); await p.waitForTimeout(1500);
  const pt = await p.evaluate(async () => { const { S, V, Flow } = window.__pdfstudio, e = S.pages[0], pv = V.views.get(e.key), L = (await Flow.pageCtx(e)).lines.find(l => l.str.includes('line 3 ')), r = pv.vpRect(L.rect), q = pv.el.getBoundingClientRect(); return [q.left + (r[0] + r[2]) / 2, q.top + (r[1] + r[3]) / 2]; });
  await p.mouse.click(...pt); await p.waitForSelector('.inl-ed');
  await p.evaluate((s) => { const ed = document.querySelector('.inl-ed'), x = ' ' + Array.from({ length: 12 }, (_, i) => `${s} SENTENCE ${i} TO MAKE THE TEXT LONGER THAN BEFORE.`).join(' '); if (ed.tagName === 'TEXTAREA') ed.value += x; else ed.innerText += x; ed.dispatchEvent(new Event('input', { bubbles: true })); }, SECRET);
  await p.keyboard.press('Escape'); await p.waitForTimeout(1200);
  const plain = await build(p, 'carried.pdf');
  ok(plain.carry && plain.t.includes(SECRET), 'without redactions the carried-text note is kept (control: the check finds the text)');
  const n = await p.evaluate(async (s) => { const { S } = window.__pdfstudio; let n = 0; for (const e of S.pages) e.objs.push({ id: 'r' + n++, type: 'redact', rect: [20, 20, 592, 772] }); return S.pages[1].objs.filter(o => o.carried && (o.text || '').includes(s)).length; }, SECRET);
  ok(n > 0, 'the secret text was carried on to page 2');
  const red = await build(p, 'redacted.pdf');
  ok(!red.carry && !red.t.includes(SECRET), 'redacted: the text is nowhere in the saved file');
  await p.close();
}
{ // saved with the note, reopened, then redacted
  const p = await open(`${OUT}/carried.pdf`);
  await p.evaluate(() => { for (const e of window.__pdfstudio.S.pages) e.objs.push({ id: 'q' + e.key, type: 'redact', rect: [20, 20, 592, 772] }); });
  const r = await build(p, 'reopened-redacted.pdf');
  ok(!r.carry && !r.t.includes(SECRET), 'saved, reopened and redacted: the text is nowhere in the saved file'); await p.close();
}
for (const kind of ['text', 'picture', 'comment']) { // ordinary redactions: the page kept as text; the page turned into a picture; a comment under the mark
  const name = `plain-${kind}.pdf`, x = await PL.PDFDocument.create(), h = await x.embedFont(PL.StandardFonts.Helvetica);
  for (let i = 0; i < 2; i++) { const g = x.addPage([612, 792]); g.drawText(i ? 'Second page KEEPME-9' : `Account ${SECRET} here`, { x: 72, y: 700, size: 12, font: h }); g.drawText(`Other line ${i}`, { x: 72, y: 300, size: 12, font: h });
    if (!i && kind === 'picture') g.drawImage(await x.embedPng(fs.readFileSync(new URL('../icons/icon-192.png', import.meta.url))), { x: 72, y: 690, width: 60, height: 60 });
    if (!i && kind === 'comment') g.node.set(PL.PDFName.of('Annots'), x.context.obj([x.context.register(x.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [80, 695, 100, 715], Contents: PL.PDFHexString.fromText(`note ${SECRET}`) }))])); }
  fs.writeFileSync(`${OUT}/${name}`, await x.save());
  ok((await everything(`${OUT}/${name}`)).t.includes(SECRET), `${kind}: the check finds the text before redaction (control)`);
  const p = await open(`${OUT}/${name}`);
  await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.push({ id: 'z', type: 'redact', rect: [60, 680, 400, 720] }));
  const r = await build(p, `out-${name}`);
  ok(!r.t.includes(SECRET), `${kind}: an ordinary redaction leaves no copy anywhere in the saved file`);
  ok(r.t.includes('KEEPME-9'), `${kind}: the other page keeps its text`); await p.close();
}
{ // Google client ID in a link
  const A = 'mine-1.apps.googleusercontent.com', B = 'other-2.apps.googleusercontent.com', ctx = await b.newContext(), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  const id = () => p.evaluate(() => localStorage.getItem('pdfstudio.gdriveClientId')), go = async (c) => { await p.goto(`${BASE}?gdrive_client_id=${c}`); await p.waitForSelector('#modal:not([hidden])'); };
  await go(A); ok(await id() === null, 'link: nothing is stored before the answer'); await p.click('#modalActions button:has-text("Use it")'); ok(await id() === A, 'link: stored after "Use it"');
  await go(B); await p.click('#modalActions button:has-text("Keep mine")'); ok(await id() === A, 'link: "Keep mine" keeps the saved ID'); ok(!p.url().includes('gdrive_client_id'), 'link: the address is tidied');
  await p.goto(`${BASE}?gdrive_client_id=junk`); await p.waitForSelector('.tile'); await p.waitForTimeout(400); ok(await id() === A, 'link: an invalid ID is ignored');
  await p.goto(`${BASE}?url=${encodeURIComponent(new URL('icons/icon-192.png', BASE).href)}&mode=photos`); await p.waitForSelector('#sheet:not([hidden])'); ok(true, 'link: ?url= still opens a file');
  ok(await p.evaluate(() => [...document.querySelectorAll('.tile .ts')].every(x => getComputedStyle(x).textAlign === 'left')), 'tile descriptions are left-aligned');
}
ok(!errs.length, 'no page errors ' + errs.join(' | '));
await b.close(); process.exit(bad ? 1 : 0);
