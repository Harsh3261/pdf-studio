// Saving, redaction, protection, Compress and PDF/A (3.13.0): one check or more for every fault of the save audit (B1 … B28).
// node tests/audit-save.mjs [base]     needs qpdf, pdftotext, pdftoppm and python3 with Pillow + pikepdf (for four pictures)
// Every input is made here, with invented words. Against 3.12.0 / Vista 1.18.0 most lines fail.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const PL = await import(process.env.PDFLIB || '/home/claude/deps/node_modules/pdf-lib/cjs/index.js').then(m => m.default || m);
const BASE = process.argv[2] || 'http://localhost:8080/', OUT = `/tmp/audit-save-${process.pid}`; fs.mkdirSync(OUT, { recursive: true });
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const N = PL.PDFName.of, sh = (c, ...a) => spawnSync(c, a, { encoding: 'utf8' }), F = (f) => `${OUT}/${f}`;
const text = (f, ...a) => sh('pdftotext', ...a, F(f), '-').stdout, sound = (f, ...a) => sh('qpdf', ...a, '--check', F(f)).status === 0;

// ---------- the inputs ----------
// a PDF from its objects { number: 'text' }, as plain as it gets (what a writer library would tidy away stays)
const stream = (d, s) => `<<${d}/Length ${s.length}>>\nstream\n${s}\nendstream`;
const raw = (name, o, trailer = '/Root 1 0 R') => {
  let s = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'; const at = {}, top = Math.max(...Object.keys(o)) + 1;
  for (const [k, v] of Object.entries(o)) { at[k] = s.length; s += `${k} 0 obj\n${v}\nendobj\n`; }
  const x = s.length; s += `xref\n0 ${top}\n`; for (let i = 0; i < top; i++) s += at[i] ? `${String(at[i]).padStart(10, '0')} 00000 n \n` : `0000000000 ${i ? '00000' : '65535'} f \n`;
  fs.writeFileSync(F(name), Buffer.from(`${s}trailer\n<</Size ${top}${trailer}>>\nstartxref\n${x}\n%%EOF\n`, 'latin1'));
};
const HELV = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', FR = '/Resources<</Font<</F1 9 0 R>>>>', BOX = '/MediaBox[0 0 612 792]';
const line = (x, y, s, z = 14) => `BT /F1 ${z} Tf ${x} ${y} Td (${s}) Tj ET\n`;
// a plain file: pages of content, extra catalog entries and objects (from 20 on)
const plain = (name, contents, { cat = '', page = () => '', more = {}, trailer, res = '' } = {}) => {
  const kids = contents.map((_, i) => `${100 + i * 2} 0 R`), o = { 1: `<</Type/Catalog/Pages 2 0 R${cat}>>`, 2: `<</Type/Pages/Kids[${kids.join(' ')}]/Count ${kids.length}>>`, 9: HELV, ...more };
  contents.forEach((c, i) => { o[100 + i * 2] = `<</Type/Page/Parent 2 0 R${BOX}/Resources<</Font<</F1 9 0 R>>${res}>>/Contents ${101 + i * 2} 0 R${page(i)}>>`; o[101 + i * 2] = stream('', c); }); raw(name, o, trailer);
};
raw('inherit.pdf', { 1: '<</Type/Catalog/Pages 2 0 R>>', 2: '<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2/MediaBox[0 0 500 700]/Rotate 90/Resources<</Font<</F1 9 0 R>>>>>>', 3: '<</Type/Pages/Parent 2 0 R/Kids[5 0 R]/Count 1>>', 4: '<</Type/Pages/Parent 2 0 R/Kids[7 0 R]/Count 1/Rotate 0>>', 5: '<</Type/Page/Parent 3 0 R/Contents 6 0 R>>', 6: stream('', line(72, 600, 'Inherited words')), 7: '<</Type/Page/Parent 4 0 R/Contents 8 0 R>>', 8: stream('', line(72, 600, 'Second words')), 9: HELV });
plain('tail.pdf', [line(72, 700, 'Table words stay') + '2 w 100 500 m 200 511.25 l 230 523.75 l 420 505 l S 60 400 m 560 400 l S\n']);
plain('marks.pdf', [line(72, 700, 'Reed Ltd, account 12') + line(72, 650, 'Terms agreed'), line(72, 700, 'Second page')], { cat: '/Outlines 20 0 R', trailer: '/Root 1 0 R/Info 30 0 R', more: { 20: '<</Type/Outlines/First 21 0 R/Last 24 0 R/Count 4>>', 21: '<</Title(What was agreed)/Parent 20 0 R/Next 22 0 R/Dest[100 0 R/Fit]/C[1 0 0]/F 2>>', 22: '<</Title(Offer to Reed Ltd)/Parent 20 0 R/Prev 21 0 R/Next 23 0 R/Dest[102 0 R/XYZ 72 700 0]>>', 23: '<</Title(Next one)/Parent 20 0 R/Prev 22 0 R/Next 24 0 R/A<</S/Named/N/NextPage>>>>', 24: '<</Title(Heading only)/Parent 20 0 R/Prev 23 0 R>>', 30: '<</Title(Terms agreed with Reed)>>' } });
raw('notype.pdf', { 1: '<</Pages 2 0 R>>', 2: '<</Kids[3 0 R]/Count 1>>', 3: `<</Parent 2 0 R${BOX}${FR}/Contents 4 0 R>>`, 4: stream('', line(72, 700, 'No type entries')), 9: HELV });
raw('empty.pdf', { 1: '<</Type/Catalog/Pages 2 0 R>>', 2: '<</Type/Pages/Kids[]/Count 0>>' });
plain('names.pdf', [line(72, 700, 'Sent to Maple Harrison on Monday, and later again to Maple') + line(72, 684, 'Harrison at the works.') + line(72, 640, 'Mapleton Harrisons are others.')]);
{ // hidden data everywhere: own properties, page and picture XMP, private data, and a photo's EXIF
  const jpg = fs.readFileSync(new URL('./files/photo-card.jpg', import.meta.url)).toString('latin1'), exif = 'Exif\0\0GPSHIDDEN', a1 = '\xff\xe1' + String.fromCharCode((exif.length + 2) >> 8, (exif.length + 2) & 255) + exif; let w = 0, h = 0;
  for (let i = 2; i < jpg.length;) { const m = jpg.charCodeAt(i + 1), l = jpg.charCodeAt(i + 2) << 8 | jpg.charCodeAt(i + 3); if (m >= 0xc0 && m <= 0xc2) { h = jpg.charCodeAt(i + 5) << 8 | jpg.charCodeAt(i + 6); w = jpg.charCodeAt(i + 7) << 8 | jpg.charCodeAt(i + 8); break; } i += 2 + l; }
  plain('hidden.pdf', [line(72, 700, 'Plain words') + 'q 200 0 0 150 72 400 cm /P Do Q\n'], { trailer: '/Root 1 0 R/Info 30 0 R', res: '/XObject<</P 31 0 R>>', page: () => '/Metadata 32 0 R/PieceInfo<</Maker<</Private(PIECEHIDDEN)>>>>/LastModified(D:20200101)', more: { 30: '<</Title(TITLEHIDDEN)/Company(COMPANYHIDDEN)/SourceModified(D:20200101)>>', 31: stream(`/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Metadata 32 0 R`, jpg.slice(0, 2) + a1 + jpg.slice(2)), 32: stream('/Type/Metadata/Subtype/XML', '<x>XMPHIDDEN</x>') } });
}
plain('second.pdf', [line(72, 700, 'Contents of the second') + '/OC /L1 BDC ' + line(72, 500, 'SWITCHED OFF', 40) + 'EMC\n', line(72, 700, 'Its chapter')], { cat: '/OCProperties<</OCGs[40 0 R]/D<</OFF[40 0 R]/Order[40 0 R]>>>>/Names<</Dests<</Names[(chap)[102 0 R/Fit]]>>/EmbeddedFiles<</Names[(note.txt)41 0 R]>>>>', res: '/Properties<</L1 40 0 R>>', page: (i) => i ? '' : '/Annots[43 0 R 44 0 R]',
  more: { 40: '<</Type/OCG/Name(Hidden layer)>>', 41: '<</Type/Filespec/F(note.txt)/UF(note.txt)/EF<</F 42 0 R>>>>', 42: stream('/Type/EmbeddedFile', 'attached words\n'), 43: '<</Type/Annot/Subtype/Link/Rect[72 690 200 712]/Dest[102 0 R/Fit]>>', 44: '<</Type/Annot/Subtype/Link/Rect[72 660 200 680]/A<</S/GoTo/D(chap)>>>>' } });
plain('form.pdf', [line(72, 740, 'A form')], { cat: '/AcroForm<</Fields[50 0 R 51 0 R]/DR<</Font<</Helv 9 0 R>>>>/DA(/Helv 12 Tf 0 g)>>', page: () => '/Annots[50 0 R 51 0 R]', more: { 50: '<</Type/Annot/Subtype/Widget/FT/Tx/T(gap)/Rect[72 700 300 720]/P 100 0 R/F 4>>', 51: '<</Type/Annot/Subtype/Widget/FT/Tx/T(name)/Rect[72 660 300 680]/P 100 0 R/F 4>>' } });
{ const s = line(72, 700, 'Upstream pressure and downstream flow'); raw('upstream.pdf', { 1: '<</Type/Catalog/Pages 2 0 R>>', 2: '<</Type/Pages/Kids[3 0 R]/Count 1>>', 3: `<</Type/Page/Parent 2 0 R${BOX}${FR}/Contents 4 0 R>>`, 4: `<</Length 5 0 R>>\nstream\n${s}\nendstream`, 5: String(s.length), 9: HELV }); }
// the look of an Adobe file: a CMYK colour space named by the page group only; a gradient in CMYK; old date; a Print button; a control code in the title
plain('adobe.pdf', ['1 0 0 rg 72 500 100 100 re f\n' + line(72, 700, 'Black words') + 'q 200 500 200 60 re W n /G1 sh Q\n'], { trailer: '/Root 1 0 R/Info 30 0 R', res: '/Shading<</G1 33 0 R>>', page: () => '/Group<</S/Transparency/CS/DeviceCMYK>>/Annots[34 0 R]', cat: '/Requirements[<</S/EnableJavaScripts>>]', more: { 30: '<</Title(Valve\x02 list)/CreationDate(D:20190304050607Z)>>', 33: '<</ShadingType 2/ColorSpace/DeviceCMYK/Coords[200 0 400 0]/Function<</FunctionType 2/Domain[0 1]/C0[0 0 0 0]/C1[0 1 1 0]/N 1>>>>', 34: '<</Type/Annot/Subtype/Link/Rect[72 690 200 712]/A<</S/Named/N/Print>>>>' } });
{ // four pictures: soft edges, turned by its camera mark, with a colour profile, and a print (CMYK) photo
  const r = sh('python3', '-c', `
import pikepdf as P, io
from pikepdf import Name as N, Dictionary as D, Array as A
from PIL import Image, ImageDraw, ImageCms, ImageFilter, ImageChops
import zlib
W,H=1500,1000
im=Image.effect_noise((W,H),40).convert('RGB'); d=ImageDraw.Draw(im); d.rectangle([0,0,500,400],fill=(210,20,20)); d.rectangle([900,500,1500,1000],fill=(20,60,200))
b=lambda i,**k:(lambda o:(i.save(o,'JPEG',quality=95,**k),o.getvalue())[1])(io.BytesIO())
def one(name,data,cs=N.DeviceRGB,mask=None,**k):
    p=P.new(); x=p.make_stream(data,Type=N.XObject,Subtype=N.Image,Width=W,Height=H,ColorSpace=cs(p) if callable(cs) else cs,BitsPerComponent=8,Filter=N.DCTDecode,**k)
    if mask: x.SMask=p.make_stream(zlib.compress(mask.tobytes()),Type=N.XObject,Subtype=N.Image,Width=W,Height=H,ColorSpace=N.DeviceGray,BitsPerComponent=8,Filter=N.FlateDecode)
    g=p.add_blank_page(page_size=(612,792)); g.obj.Resources=D(XObject=D(I=x)); g.obj.Contents=p.make_stream(b'0.2 0.7 0.3 rg 0 0 612 792 re f q 540 0 0 360 36 400 cm /I Do Q'); p.save('${OUT}/'+name)
m=Image.new('L',(W,H),0); ImageDraw.Draw(m).ellipse([100,100,W-100,H-100],fill=255); m=m.filter(ImageFilter.GaussianBlur(30))
one('soft.pdf',b(im),mask=m)
e=Image.Exif(); e[0x0112]=6; one('turned.pdf',b(im,exif=e))
prof=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes(); one('profile.pdf',b(im),cs=lambda p:A([N.ICCBased,p.make_stream(prof,N=3)]))
one('print.pdf',b(ImageChops.invert(im.convert('CMYK'))),cs=N.DeviceCMYK)
`); if (r.status) { console.error(r.stderr); process.exit(2); }
}

// ---------- the app ----------
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] }), errs = [];
const start = async (o = {}) => { const c = await b.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, serviceWorkers: 'block', ...o }), p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(BASE); await p.waitForFunction(() => window.__pdfstudio?.S); return p; };
const open = async (f, o) => { const p = await start(o); await p.setInputFiles('#fileOpen', F(f)); await p.waitForFunction(() => window.__pdfstudio.S.pages.length > 0, null, { timeout: 30000 }); await p.waitForFunction(() => document.querySelector('#busy')?.hidden !== false); return p; };
const shut = (p) => p.context().close();
// the file as Save makes it; { error } when it could not be written
const build = async (p, out, opts = {}) => { const r = await p.evaluate(async (o) => { try { await window.__pdfstudio.Flow.settled(); const r = await window.__pdfstudio.save.buildPdf(o); let t = ''; for (const c of r.bytes) t += String.fromCharCode(c); return { b: btoa(t), warnings: r.warnings }; } catch (e) { return { error: String(e?.message || e) }; } }, opts); if (r.b) fs.writeFileSync(F(out), Buffer.from(r.b, 'base64')); return r; };
const put = (p, i, ...objs) => p.evaluate(([i, objs]) => { const e = window.__pdfstudio.S.pages[i]; objs.forEach((o, k) => e.objs.push({ id: 't' + i + k + e.objs.length, ...o })); }, [i, objs]);
const RECT = { type: 'shape', sub: 'rect', rect: [330, 330, 390, 370], color: '#e5383b', width: 2, opacity: 1 }, mark = (...rect) => ({ type: 'redact', rect });
const load = (f) => PL.PDFDocument.load(fs.readFileSync(F(f)), { updateMetadata: false });
// every object and unpacked stream of a file, as text
const everything = async (f) => { const d = await load(f); let t = ''; const walk = (x) => { if (x instanceof PL.PDFHexString || x instanceof PL.PDFString) { try { t += x.decodeText() + '\n'; } catch { } } else if (x instanceof PL.PDFArray) x.asArray().forEach(walk); else if (x instanceof PL.PDFDict) x.values().forEach(walk); }; walk(d.context.lookup(d.context.trailerInfo.Info)); for (const [, o] of d.context.enumerateIndirectObjects()) { walk(o); if (o instanceof PL.PDFStream) walk(o.dict); if (o instanceof PL.PDFRawStream) { t += Buffer.from(o.contents).toString('latin1') + '\n'; try { t += Buffer.from(PL.decodePDFRawStream(o).decode()).toString('latin1') + '\n'; } catch { } } } return t; };
const marksOf = (d) => { const out = [], go = (it) => { for (let i = 0; it && i < 50; i++) { out.push(it); go(it.lookupMaybe(N('First'), PL.PDFDict)); it = it.lookupMaybe(N('Next'), PL.PDFDict); } }; go(d.catalog.lookupMaybe(N('Outlines'), PL.PDFDict)?.lookupMaybe(N('First'), PL.PDFDict)); return out; };
const titles = (d) => marksOf(d).map(x => x.lookup(N('Title')).decodeText());
const status = (p) => p.innerText('.save-status'), can = (p, sel = '[data-act="save-download"]') => p.waitForFunction((s) => { const x = document.querySelector(s); return x && !x.disabled; }, sel, { timeout: 40000 });
const take = async (p, out) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('[data-act="save-download"]')]); await d.saveAs(F(out)); return d.suggestedFilename(); };
const step = async (what, fn) => { try { await fn(); } catch (e) { ok(false, `${what}: ${String(e?.message || e).split('\n')[0].slice(0, 200)}`); } };

await step('B1', async () => {
  const p = await open('inherit.pdf'); await put(p, 0, RECT); await build(p, 'o.pdf'); await shut(p);
  const g = (await load('o.pdf')).getPages();
  ok(text('o.pdf').includes('Inherited words') && g[0].getWidth() === 500 && g[0].getHeight() === 700 && g[0].getRotation().angle === 90 && g[1].getRotation().angle === 0, `B1 pages keep the font, size and rotation that stand on a branch of the page tree (${g.map(x => [x.getWidth(), x.getHeight(), x.getRotation().angle].join('×')).join(', ')})`);
});
await step('B2', async () => {
  for (const url of ['https://example.org/valve_(type', 'https://example.org/a)b', 'https://example.org/a\\']) {
    const p = await open('marks.pdf'); await put(p, 0, { type: 'link', rect: [72, 590, 200, 620], url }); await build(p, 'o.pdf'); await shut(p);
    ok(sound('o.pdf') && text('o.pdf').includes('Second page'), `B2 a link to ${url} leaves the file sound`);
  }
});
await step('B3', async () => {
  const p = await open('tail.pdf'); await put(p, 0, mark(150, 480, 300, 540)); await build(p, 'o.pdf'); await shut(p); const t = await everything('o.pdf');
  ok(!/511\.25|523\.75/.test(t) && /\b100 500\b/.test(t), 'B3 a line that runs out from under the mark: the points under it are gone, the rest is still drawn'); ok(text('o.pdf').includes('Table words stay'), 'B3 … and the page is still real text');
});
await step('B4 / B20', async () => {
  // a file with balloon data, as Vista saves it: two pages, one balloon each
  const p = await open('marks.pdf'), data = { v: 1, isir: { part: 'INVENTED', rows: [] }, pages: [{ i: 0, objs: [{ id: 'b1', type: 'marker', balloon: true, n: 1, rect: [300, 600, 320, 620], spec: 'Reed 10.00' }] }, { i: 1, objs: [{ id: 'b2', type: 'marker', balloon: true, n: 2, rect: [300, 600, 320, 620], spec: 'PAGETWO 5.00' }] }] };
  await p.close(); const d = await load('marks.pdf'); d.catalog.set(N('PDFStudioData'), d.context.register(d.context.flateStream(JSON.stringify(data), { Type: 'PDFStudioData' }))); fs.writeFileSync(F('balloons.pdf'), await d.save({ useObjectStreams: false }));
  const read = async (f) => { const x = await load(f), s = x.catalog.lookup(N('PDFStudioData')); return s ? Buffer.from(PL.decodePDFRawStream(s).decode()).toString() : ''; };
  const q = await open('balloons.pdf'); await put(q, 0, mark(70, 695, 104, 715)); await build(q, 'o.pdf'); const red = await read('o.pdf'); ok(!/Reed/.test(red) && !/\bReed\b/.test(await everything('o.pdf')), 'B4 the redacted word is not left in the balloon data');
  const L = await q.evaluate(async (b64) => { const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)); let t = ''; for (const c of await window.__pdfstudio.save.subsetPdf(u, [1])) t += String.fromCharCode(c); return btoa(t); }, fs.readFileSync(F('balloons.pdf')).toString('base64')); fs.writeFileSync(F('part.pdf'), Buffer.from(L, 'base64')); await shut(q);
  const part = await read('part.pdf'); ok(!/Reed/.test(part) && (!part || JSON.parse(part).pages.every(x => x.i === 0)), 'B20 Extract page 2 holds no balloon of page 1');
});
await step('B5 – B7', async () => {
  const image = async (f) => { const d = await load(f), L = d.context.enumerateIndirectObjects().map(([, o]) => o).filter(o => o instanceof PL.PDFStream && o.dict.get(N('Subtype')) === N('Image')); return { all: L, pic: L.find(o => o.dict.has(N('SMask'))) || L[0], d }; };
  let p = await open('soft.pdf'); await build(p, 'o.pdf', { compress: 'strong' }); await shut(p); let m = await image('o.pdf'); const soft = m.pic.dict.lookup(N('SMask'));
  ok(soft && soft.dict.lookup(N('ColorSpace')) === N('DeviceGray') && fs.statSync(F('o.pdf')).size < fs.statSync(F('soft.pdf')).size, 'B5 Compress: a picture with soft edges keeps its transparency, and the file is smaller');
  p = await open('turned.pdf'); await build(p, 'o.pdf', { compress: 'strong' }); await shut(p); const px = (f) => { sh('pdftoppm', '-r', '20', '-singlefile', F(f), F('px')); const u = fs.readFileSync(F('px.ppm')), w = +/^P6\s+(\d+)/.exec(u.subarray(0, 30).toString('latin1'))[1], o = u.length - w * 220 * 3; return (x, y) => [...u.subarray(o + (y * w + x) * 3, o + (y * w + x) * 3 + 3)]; };
  const at = px('o.pdf')(30, 25); ok(at[0] > 150 && at[1] < 90, `B6 Compress: a photo with a camera rotation mark stays as it lies on the page (its red corner is ${at.join(',')})`);
  p = await open('profile.pdf'); await build(p, 'o.pdf', { compress: 'strong' }); await shut(p); m = await image('o.pdf'); ok(/ICCBased/.test(String(m.pic.dict.lookup(N('ColorSpace')))), 'B7 Compress: a photo keeps its colour profile');
});
await step('B8', async () => {
  const p = await open('form.pdf'); await p.evaluate(() => { const S = window.__pdfstudio.S, s = S.sources[0].id; S.formValues[s + '|gap'] = 'Gap ≥ 5 Ω'; S.formValues[s + '|name'] = 'Willow Harrington'; }); const r = await build(p, 'o.pdf', { flattenForms: true }); await shut(p); const t = r.error || text('o.pdf');
  ok(/Gap ≥ 5 [ΩΩ]/.test(t) && t.includes('Willow Harrington'), `B8 a flattened form shows ≥ and Ω, and the other fields too (${t.replace(/\s+/g, ' ').trim()})`);
});
await step('B9', async () => {
  // a picture under the mark: the page becomes a picture, what leads to it must still lead there
  const d = await load('marks.pdf'), g = d.getPages(); g[0].drawImage(await d.embedPng(fs.readFileSync(new URL('../icons/icon-192.png', import.meta.url))), { x: 80, y: 480, width: 90, height: 90 }); g[1].node.set(N('Annots'), d.context.obj([d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, 690, 200, 712], Dest: [g[0].ref, 'Fit'] })])); fs.writeFileSync(F('picture.pdf'), await d.save());
  const p = await open('picture.pdf'); await put(p, 0, mark(70, 470, 200, 580)); await build(p, 'o.pdf'); await shut(p); const o = await load('o.pdf'), q = o.getPages(), tag = q[0].ref.tag;
  ok(marksOf(o)[0].lookup(N('Dest')).get(0).tag === tag && q[1].node.lookup(N('Annots')).lookup(0).lookup(N('Dest')).get(0).tag === tag, 'B9 a page that redaction turned into a picture is still where its bookmark and link lead');
});
await step('B10', async () => {
  const p = await open('marks.pdf'); await put(p, 0, RECT); await build(p, 'o.pdf'); await shut(p); const d = await load('o.pdf'), L = marksOf(d);
  ok(L.length === 4 && L[0].has(N('C')) && String(L[2].lookup(N('A'))).includes('NextPage'), `B10 bookmarks nobody touched stay: headings, actions and colours (${titles(d).join(' | ')})`);
});
await step('B11', async () => { const p = await open('notype.pdf'); await p.waitForTimeout(300); await p.waitForFunction(() => { const s = window.__pdfstudio.S.sources[0]; return s.encrypted === false; }, null, { timeout: 10000 }).catch(() => { }); /* (rebuilt right after it shows) */ await put(p, 0, RECT); const r = await build(p, 'o.pdf'); await shut(p); ok(!r.error && text('o.pdf').includes('No type entries'), `B11 a PDF without its /Type entries can be saved (${r.error || 'saved'})`); });
await step('B12', async () => {
  const p = await open('names.pdf'); await p.evaluate(() => window.__pdfstudio.S.pages[0].objs.push({ id: 'own', type: 'text', x: 72, y: 500, rect: [72, 480, 330, 500], w: 258, h: 20, text: 'Typed: Maple Harrison', size: 14, font: 'Helvetica', color: '#000000' }));
  await p.evaluate(() => window.__pdfstudio.Panels.action('findredact')); await p.fill('[data-fr="words"]', 'Maple Harrison'); await p.click('[data-act="fr-find"]'); await p.waitForFunction(() => /found|nothing/i.test(document.querySelector('[data-fr="status"]').textContent)); const k = await p.locator('[data-fr-hit]').count(); await shut(p);
  ok(k === 3, `B12 Find & redact finds a name in a line, over a line end and in your own text box: ${k} of 3`);
});
await step('B13 / B15', async () => {
  const p = await open('marks.pdf'); await put(p, 0, mark(70, 695, 104, 715)); const r = await build(p, 'o.pdf'); const d = await load('o.pdf'), T = [...titles(d), d.getTitle()]; ok(T[0] === 'What was agreed' && /^Offer to █+ Ltd$/.test(T[1]) && /^Terms agreed with █+$/.test(T.at(-1)), `B15 redacting “Reed” leaves “agreed” alone and blacks the name out (${T.join(' | ')})`);
  await shut(p); const c = await load('marks.pdf'); c.catalog.set(N('PageLabels'), c.context.obj({ Nums: [0, { P: PL.PDFString.of('Reed-'), S: 'D' }] })); fs.writeFileSync(F('label.pdf'), await c.save()); const q = await open('label.pdf'); await put(q, 0, mark(70, 695, 104, 715)); const s = await build(q, 'o2.pdf'); await shut(q);
  ok(!/\bReed\b/.test(await everything('o2.pdf')) || s.warnings.some(w => /page (number|label)/i.test(w)), 'B13 the word in a page number’s prefix is gone or named'); void r;
});
await step('B14', async () => {
  for (const red of [0, 1]) { const p = await open('hidden.pdf'); if (red) await put(p, 0, mark(70, 600, 200, 620)); await build(p, 'o.pdf', { sanitize: true }); await shut(p); const t = await everything('o.pdf'), left = t.match(/\w+HIDDEN/g) || []; ok(!left.length && text('o.pdf').includes('Plain words'), `B14 Sanitize${red ? ' with a redaction' : ''} leaves no hidden data (${[...new Set(left)].join(', ') || 'none'})`); }
});
await step('B16', async () => {
  const add = async (p, f, k) => { await p.setInputFiles('#fileOpen', F(f)); await p.click('#modalActions button:has-text("Add to this one")'); await p.waitForFunction((k) => window.__pdfstudio.S.pages.length === k, k, { timeout: 20000 }); await p.waitForTimeout(500); };
  let p = await open('names.pdf'); await add(p, 'second.pdf', 3); await build(p, 'o.pdf'); await shut(p); let d = await load('o.pdf'); const g = d.getPages(), A = g[1].node.lookup(N('Annots')), oc = d.catalog.lookupMaybe(N('OCProperties'), PL.PDFDict), nm = d.catalog.lookupMaybe(N('Names'), PL.PDFDict);
  sh('pdftoppm', '-r', '20', '-f', '2', '-singlefile', '-gray', F('o.pdf'), F('px')); const u = fs.readFileSync(F('px.pgm')), dark = [...u.subarray(u.length - 170 * 220).subarray(170 * 70, 170 * 90)].filter(v => v < 160).length;
  ok(oc?.lookup(N('D')).lookup(N('OFF'))?.size() === 1 && !dark, `B16 a layer that was off in the added file stays off (${dark} dark points)`);
  const to = (x) => { let v = x.lookup(N('Dest')) || x.lookup(N('A')).lookup(N('D')); if (!(v instanceof PL.PDFArray)) { const k = v.decodeText(), L = nm.lookup(N('Dests')).lookup(N('Names')); for (let i = 0; i < L.size(); i += 2) if (L.lookup(i).decodeText() === k) { v = L.lookup(i + 1); break; } if (v instanceof PL.PDFDict) v = v.lookup(N('D')); } return v.get?.(0)?.tag; };
  ok(A?.size() === 2 && [0, 1].every(i => to(A.lookup(i)) === g[2].ref.tag), 'B16 … its links lead to its own page, also by name'); ok(nm?.has(N('EmbeddedFiles')) && (await everything('o.pdf')).includes('attached words\n'), 'B16 … and its attached file came along, to the last byte');
  p = await open('form.pdf'); await add(p, 'form.pdf', 2); await p.evaluate(() => { const S = window.__pdfstudio.S; S.formValues[S.pages[0].src + '|name'] = 'First copy'; S.formValues[S.pages[1].src + '|name'] = 'Second copy'; }); await build(p, 'o.pdf'); await shut(p); d = await load('o.pdf'); const L = d.getForm().getFields().map(f => `${f.getName()}=${f.getText?.() || ''}`).sort();
  ok(L.length === 4 && L.includes('name=First copy') && L.some(x => /^name_2=Second copy$/.test(x)), `B16 two copies of a form keep their own entries (${L.join(', ')})`);
});
await step('B17 / B19 / B27', async () => {
  const p = await open('names.pdf'); await p.waitForTimeout(400);
  await p.evaluate(async () => { const { S, state } = window.__pdfstudio, u = performance.getEntriesByType('resource').map(r => r.name).find(x => /js\/marks\.js/.test(x)), M = await import(u), h = M.HF_DEF(); h.slots.fl = 'File: {file}'; S.marks = { ...(S.marks || {}), hf: h }; S.dirty = true; state.emit('all'); });
  await p.click('#btnSave'); await can(p); ok(await p.evaluate(() => window.__pdfstudio.S.dirty), 'B19 opening the Save panel does not count as saving'); await p.waitForTimeout(700); ok(/Ready/.test(await status(p)), `B19 … and it says what it did (“${(await status(p)).replace(/\s+/g, ' ')}”)`);
  await p.fill('#sheet input[aria-label="File name"]', 'WI-0001 rev B'); await p.locator('#sheet input[aria-label="File name"]').blur(); await p.waitForTimeout(900); await can(p); await take(p, 'o.pdf'); ok(/File: WI-0001 rev B/.test(text('o.pdf')), 'B17 a new name in the Save panel is also in the footer'); ok(!(await p.evaluate(() => window.__pdfstudio.S.dirty)), 'B19 after Download it is saved'); await shut(p);
});
await step('B18', async () => { const p = await start(); await p.setInputFiles('#fileOpen', F('empty.pdf')); const t = await p.waitForFunction(() => { const x = [...document.querySelectorAll('.toast, #toast')].map(e => e.innerText).join(' '); return /pages/.test(x) && x; }, null, { timeout: 8000 }).then(h => h.jsonValue()).catch(() => ''); await shut(p); ok(/no pages/.test(t), `B18 a PDF without pages says so (“${t}”)`); });
await step('B21', async () => {
  const jpg = fs.readFileSync(new URL('./files/photo-card.jpg', import.meta.url)).toString('base64'), p = await open('names.pdf');
  await p.evaluate((j) => { const S = window.__pdfstudio.S, u = Uint8Array.from(atob(j), c => c.charCodeAt(0)), blob = new Blob([u], { type: 'image/jpeg' }); for (const [id, source] of [['src', true], ['pic', false]]) S.assets.set(id, { id, blob, bytes: u, mime: 'image/jpeg', w: 1200, h: 800, source }); S.pages = [{ key: 'sc1', src: null, idx: 0, rot: 0, crop: null, scan: true, blank: { w: 595, h: 842 }, look: { src: 'src', mode: 'auto', contrast: 0, sharpen: 0, adj: null }, objs: [{ id: 'i', type: 'image', asset: 'pic', rect: [0, 0, 595, 842], rot: 0, base: true }] }]; }, jpg);
  await p.evaluate(() => window.__pdfstudio.Panels.action('compress')); await p.waitForSelector('[data-act="compress-go"], #sec-compress button.primary', { timeout: 8000 }); const go = p.locator('[data-act="compress-go"], #sec-compress button.primary').first(), dl = p.waitForEvent('download', { timeout: 30000 }); await go.click(); p.waitForSelector('#modal:not([hidden]) #modalActions button:has-text("Download")', { timeout: 20000 }).then(x => x.click()).catch(() => { }); await (await dl).saveAs(F('o.pdf')); await shut(p);
  ok(!(await everything('o.pdf')).includes('PDFStudioScan') && !(await load('o.pdf')).getPages()[0].node.has(N('PDFStudioScan')), 'B21 Compress leaves out the second, hidden picture of a scanned page');
});
await step('B22 / B26', async () => {
  const p = await open('names.pdf'), box = '#sheet input[aria-label="Password to open"]'; await p.waitForTimeout(300); await p.evaluate(() => window.__pdfstudio.Panels.action('protect')); await can(p); await p.locator(box).pressSequentially('sesame', { delay: 15 });
  ok(await p.isDisabled('[data-act="save-download"]'), 'B22 Download waits while a password is being typed'); await can(p); await take(p, 'o.pdf'); ok(sound('o.pdf', '--password=sesame') && !sound('o.pdf'), 'B22 … and the file then has the whole password');
  for (const [pw, what] of [['-secret', 'that begins with “-”'], ['a"b\'c \\ %', 'with quotes and a backslash']]) { await p.fill(box, pw); await p.waitForTimeout(150); await p.waitForFunction(() => /ok|err/.test(document.querySelector('.save-status').className)); if (await p.isDisabled('[data-act="save-download"]')) { ok(false, `B26 a password ${what}: ${await status(p)}`); continue; } await take(p, 'o.pdf'); ok(sound('o.pdf', `--password=${pw}`) && !sound('o.pdf'), `B26 a password ${what} works`); }
  await p.fill(box, 'x'.repeat(200)); await p.waitForTimeout(1500); ok(await p.isDisabled('[data-act="save-download"]'), 'B26 a password no PDF can hold is refused, not cut'); await p.fill(box, 'abc'); ok(await p.isVisible('[data-act="copy-pw"]').catch(() => false), 'a password can be copied'); await shut(p);
  const hex = Buffer.from('pässwörd', 'latin1').toString('hex'); sh('qpdf', '--allow-weak-crypto', '--password-mode=hex-bytes', '--encrypt', hex, hex, '128', '--use-aes=y', '--', F('names.pdf'), F('latin.pdf'));
  const q = await start(); await q.setInputFiles('#fileOpen', F('latin.pdf')); await q.waitForSelector('#modal:not([hidden]) input'); await q.fill('#modal input', 'pässwörd'); await q.click('#modalActions button.primary'); await q.waitForFunction(() => /protected/i.test(document.querySelector('#modal:not([hidden]) #modalTitle')?.textContent || ''), null, { timeout: 15000 }); await q.click('#modalActions button.primary');
  const un = await q.waitForFunction(() => window.__pdfstudio.S.sources[0]?.encrypted === false, null, { timeout: 8000 }).then(() => true, () => false); ok(un, 'B26 a file locked with an accented password by an older program can be unlocked');
  if (un) { await q.click('#btnSave'); await can(q); await q.locator('#sheet label', { hasText: 'Protect it again' }).click({ timeout: 5000 }); await q.waitForTimeout(300); await can(q); await take(q, 'o.pdf'); ok(!sound('o.pdf') && sound('o.pdf', '--password=pässwörd'), '… and locked again as it was with one tick'); } await shut(q);
});
await step('B23 / B24 / B28', async () => {
  const pdfa = async (f, out, title = 'x') => { const p = await open(f), r = await p.evaluate(async (title) => { const g = window.__pdfstudio, v = new URL(performance.getEntriesByType('resource').map(r => r.name).find(x => /js\/save\.js/.test(x))), P = await import(new URL('pdfa.js' + v.search, v).href); const m = (await g.S.sources[0].pdf.getMetadata()).info || {}; const b = await g.save.buildPdf({ flattenAnnots: true, flattenForms: true }); try { const o = await P.toPdfA(b.bytes, { info: { title: m.Title || title }, fontBytes: (x) => fetch(new URL(`../fonts/${x}.ttf`, v)).then(r => r.arrayBuffer()) }); let t = ''; for (const c of o.bytes) t += String.fromCharCode(c); return { b: btoa(t) }; } catch (e) { return { error: e.message }; } }, title); await shut(p); if (r.b) fs.writeFileSync(F(out), Buffer.from(r.b, 'base64')); return r; };
  const r = await pdfa('adobe.pdf', 'o.pdf'); ok(!r.error, `B23 PDF/A: a file whose page group and gradient are in CMYK is converted (${(r.error || 'made').slice(0, 90)})`);
  const s = await pdfa('hidden.pdf', 'dated.pdf'); void s;
  if (!r.error) { const d = await load('o.pdf'), t = await everything('o.pdf'); ok(d.getCreationDate()?.getUTCFullYear() === 2019, `B24 PDF/A keeps the date the file was made (${d.getCreationDate()?.toISOString().slice(0, 10)})`); ok(!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(/<dc:title>[\s\S]*?<\/dc:title>/.exec(t)?.[0] || '\x01'), 'B24 … a control code in the title does not break the archive data'); ok(![...d.context.enumerateIndirectObjects()].some(([, o]) => /\/N \/Print\b/.test(String(o))) && !d.catalog.has(N('Requirements')), 'B24 … actions and entries PDF/A does not allow are gone'); }
  else for (const w of ['the date', 'the title', 'the actions']) ok(false, `B24 PDF/A: ${w} (no file to look at)`);
  const c = await pdfa('print.pdf', 'o.pdf'); sh('pdftoppm', '-r', '20', '-singlefile', F('o.pdf'), F('px')); const u = c.error ? null : fs.readFileSync(F('px.ppm')), w = 170, o = u ? u.length - w * 220 * 3 : 0, at = (x, y) => u ? [...u.subarray(o + (y * w + x) * 3, o + (y * w + x) * 3 + 3)] : [0, 0, 0], red = at(30, 25), blue = at(140, 95);
  ok(red[0] > 150 && red[1] < 110 && blue[2] > blue[0] + 40, `B28 PDF/A: a print (CMYK) photo keeps its colours (red ${red.join(',')}, blue ${blue.join(',')})`);
});
await step('B25', async () => { const p = await open('upstream.pdf'); await put(p, 0, mark(300, 300, 320, 320)); const r = await build(p, 'o.pdf'); await shut(p); ok(!r.error && sound('o.pdf') && text('o.pdf').includes('Upstream pressure and downstream flow'), `B25 a page with the word “Upstream” in plain text can be changed (${r.error || 'saved'})`); });
await step('still in the file', async () => {
  const d = await load('marks.pdf'), g = d.getPages()[1]; g.drawText('Kept for Reed Ltd', { x: 72, y: 300, size: 12, font: await d.embedFont(PL.StandardFonts.Helvetica) }); fs.writeFileSync(F('twice.pdf'), await d.save());
  const p = await open('twice.pdf', { viewport: { width: 390, height: 844 } }); await put(p, 0, mark(70, 695, 104, 715)); await p.evaluate(() => { window.__pdfstudio.S.dirty = true; }); await p.click('#btnSave'); await can(p); const s = await p.innerText('[data-still]', { timeout: 5000 }).catch(() => ''); ok(/page 2/i.test(s), `the word on another page is named after a redaction (“${s.replace(/\s+/g, ' ').slice(0, 110)}”)`);
  if (s) { await p.click('[data-act="mark-still"]'); await p.waitForTimeout(500); ok(await p.evaluate(() => window.__pdfstudio.S.pages[1].objs.some(o => o.type === 'redact')), '… and one button marks it'); } else ok(false, '… and one button marks it'); await shut(p);
});
ok(!errs.length, 'no page errors ' + errs.join(' | ').slice(0, 300));
await b.close(); fs.rmSync(OUT, { recursive: true, force: true });
console.log(`${n - bad}/${n} passed`); process.exit(bad ? 1 : 0);
