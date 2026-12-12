// PDF/A-2b (2.38). node tests/pdfa.mjs [base]
// Export → Save as PDF/A on: a file set in the standard fonts that are not embedded (Helvetica, Times-Bold, Courier,
// Helvetica-Oblique) with a link, a script run on opening and an attached file; the same with comments and a form
// field added here; a Word file (LibreOffice, fonts embedded); a Photo Report made here. Each copy is then checked
// OUTSIDE the app against the main PDF/A-2b rules (pikepdf / fontTools / Pillow ImageCms / qpdf / poppler):
// header and binary line, ID, no encryption, an sRGB output intent whose ICC profile loads (v2, display, RGB), XMP
// (unfiltered) saying part 2 / conformance B and agreeing with the document information, every font embedded and
// every simple TrueType font's widths equal to its embedded program's, no JavaScript / attachments / extra actions,
// comments printable and visible with their own appearance, no CMYK, no interpolation; it looks the same (pixels)
// and reads the same (pdftotext). A CMYK file is converted and ZapfDingbats / Symbol embedded (2.47.1).
// (veraPDF itself cannot be installed in this workspace; this is the "main rules" check the app promises.)
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/pdfatest'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
let r = sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
import pikepdf
c=canvas.Canvas('${OUT}/std.pdf',pagesize=letter); c.setTitle('Inspection plan'); c.setAuthor('H. Test')
c.setFont('Helvetica',12); c.drawString(72,720,'Helvetica: Bore \\u00d825.00 \\u00b10.02 mm \\u2013 \\u201cquoted\\u201d caf\\u00e9')
c.setFont('Times-Bold',14); c.drawString(72,690,'Times Bold heading')
c.setFont('Courier',10); c.drawString(72,660,'Courier: M12x1.5-6g')
c.setFont('Helvetica-Oblique',11); c.drawString(72,630,'Helvetica Oblique note')
for i in range(20): c.setFont('Helvetica',10); c.drawString(72,600-i*14,f'Line {i+1}: measured 25.0{i%10} mm, within tolerance')
c.setFillColorRGB(0.8,0.1,0.1); c.rect(400,560,100,40,fill=1)
c.linkURL('https://example.com',(72,620,200,640)); c.save()
p=pikepdf.open('${OUT}/std.pdf')
p.Root.OpenAction=p.make_indirect(pikepdf.Dictionary(S=pikepdf.Name.JavaScript, JS=pikepdf.String('app.alert(1)')))
p.attachments['notes.txt']=pikepdf.AttachedFileSpec(p, b'hello', mime_type='text/plain'); p.save('${OUT}/stdjs.pdf')
c=canvas.Canvas('${OUT}/cmyk.pdf'); c.setFillColorCMYK(0,1,1,0); c.rect(72,600,100,100,fill=1); c.setFont('Helvetica',12); c.drawString(72,560,'CMYK red'); c.save()
c=canvas.Canvas('${OUT}/sym.pdf'); c.setFont('ZapfDingbats',14); c.drawString(72,700,'4 5 6'); c.save()
from docx import Document
d=Document(); d.add_heading('Supplier audit',1); d.add_paragraph('Findings were documented and closed. Bore \\u00d825 checked.')
t=d.add_table(rows=3,cols=3); t.style='Table Grid'
for i in range(3):
    for j in range(3): t.cell(i,j).text=f'R{i}C{j}'
d.save('${OUT}/audit.docx')
from PIL import Image
Image.new('RGB',(800,600),(120,160,200)).save('${OUT}/photo.jpg')
# an old-style file: its page content LZW-compressed (PDF/A does not allow LZW)
def lzw(data):
    d={bytes([i]):i for i in range(256)}; nxt=258; bits=9; out=0; nb=0; res=bytearray()
    def emit(code):
        nonlocal out, nb
        out=(out<<bits)|code; nb+=bits
        while nb>=8: nb-=8; res.append((out>>nb)&255)
    emit(256); w=b''
    for ch in data:
        c=bytes([ch]); wc=w+c
        if wc in d: w=wc; continue
        emit(d[w]); d[wc]=nxt; nxt+=1
        if nxt+1 > (1<<bits) and bits<12: bits+=1
        if nxt>=4094: emit(256); d={bytes([i]):i for i in range(256)}; nxt=258; bits=9
        w=c
    if w: emit(d[w])
    emit(257)
    if nb: res.append((out<<(8-nb))&255)
    return bytes(res)
pz=pikepdf.new(); pg=pz.add_blank_page(page_size=(612,792))
font=pz.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Font,Subtype=pikepdf.Name.Type1,BaseFont=pikepdf.Name.Helvetica,Encoding=pikepdf.Name.WinAnsiEncoding))
pg.Resources=pikepdf.Dictionary(Font=pikepdf.Dictionary(F1=font))
content=b'BT /F1 18 Tf 72 700 Td (LZW compressed page text) Tj ET'
st=pikepdf.Stream(pz, lzw(content)); st.Filter=pikepdf.Name.LZWDecode
pg.Contents=pz.make_indirect(st); pz.save('${OUT}/lzw.pdf', compress_streams=False)
# a file that already has a filled-in form (two fields), a sticky note with no flags, a highlight and a link
from reportlab.lib.colors import white
c=canvas.Canvas('${OUT}/formfile.pdf',pagesize=letter); c.setFont('Helvetica',12); c.drawString(72,720,'Name:'); c.drawString(72,680,'Date:')
c.acroForm.textfield(name='name',value='Harsh Patel',x=130,y=712,width=200,height=20,fontName='Helvetica',fontSize=11)
c.acroForm.textfield(name='date',value='2026-12-03',x=130,y=672,width=120,height=20,fontName='Helvetica-Bold',fontSize=11)
c.drawString(72,600,'Highlighted words here'); c.linkURL('https://example.com',(72,560,200,580)); c.drawString(72,565,'a link'); c.save()
pf=pikepdf.open('${OUT}/formfile.pdf', allow_overwriting_input=True); pg=pf.pages[0]
note=pf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Annot,Subtype=pikepdf.Name.Text,Rect=[400,700,420,720],Contents=pikepdf.String('Check this'),C=[1,0.8,0]))
hl=pf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Annot,Subtype=pikepdf.Name.Highlight,Rect=[70,595,230,615],QuadPoints=[70,615,230,615,70,595,230,595],C=[1,1,0]))
pg.Annots.append(note); pg.Annots.append(hl); pf.save('${OUT}/formfile.pdf')
# Differences names: one shown (onesuperior), one never shown (an unknown name); a font set directly in the page's
# resources (not an object of its own); pictures asking to be smoothed, as objects and inline in the page text
pd=pikepdf.new(); pg=pd.add_blank_page(page_size=(612,792))
enc=pikepdf.Dictionary(Type=pikepdf.Name.Encoding,BaseEncoding=pikepdf.Name.WinAnsiEncoding,Differences=pikepdf.Array([185,pikepdf.Name('/onesuperior'),200,pikepdf.Name('/zzunknownglyph'),201,pikepdf.Name('/fi')]))
f1=pd.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Font,Subtype=pikepdf.Name.Type1,BaseFont=pikepdf.Name.Helvetica,Encoding=enc))
f2=pikepdf.Dictionary(Type=pikepdf.Name.Font,Subtype=pikepdf.Name.Type1,BaseFont=pikepdf.Name('/Helvetica-Bold'),Encoding=pikepdf.Name.WinAnsiEncoding)
xo={}
for i in range(3):
    im=pikepdf.Stream(pd, bytes([(i*80+j)%256 for j in range(8*8*3)])); im.Type=pikepdf.Name.XObject; im.Subtype=pikepdf.Name.Image; im.Width=8; im.Height=8; im.ColorSpace=pikepdf.Name.DeviceRGB; im.BitsPerComponent=8; im.Interpolate=True
    xo['/Im%d'%i]=pd.make_indirect(im)
pg.Resources=pikepdf.Dictionary(Font=pikepdf.Dictionary(F1=f1,F2=f2),XObject=pikepdf.Dictionary(xo))
inl=b'q 40 0 0 40 300 500 cm BI /W 2 /H 2 /CS /G /BPC 8 /I true ID \\x00\\xff\\xff\\x00 EI Q\\nq 40 0 0 40 360 500 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /Interpolate true ID ' + bytes(range(12)) + b' EI Q\\n'
draws=b''.join(b'q 60 0 0 60 %d 600 cm /Im%d Do Q ' % (72+i*80, i) for i in range(3))
pg.Contents=pd.make_indirect(pikepdf.Stream(pd, b'BT /F1 16 Tf 72 720 Td (Area 25 mm\\xb9 and \\xc9le) Tj ET BT /F2 14 Tf 72 690 Td (Bold heading set directly) Tj ET ' + draws + inl))
pd.save('${OUT}/diffs.pdf')
# the same, but the unknown name is shown: refused, naming it
pg.Contents=pd.make_indirect(pikepdf.Stream(pd, b'BT /F1 16 Tf 72 720 Td (Shown: \\xc8) Tj ET'))
pd.save('${OUT}/diffbad.pdf')
`]);
if (r.status) { console.log(r.stderr); process.exit(1); }
sh('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', OUT, `${OUT}/audit.docx`], { timeout: 120000 });

// the outside check (Python): prints JSON {ok: [...], bad: [...]}
const CHECK = `
import sys, json, re, io, xml.etree.ElementTree as ET
import pikepdf
from fontTools.ttLib import TTFont
from PIL import ImageCms
f=sys.argv[1]; ok=[]; bad=[]
def c(cond, what): (ok if cond else bad).append(what)
raw=open(f,'rb').read()
c(re.match(rb'%PDF-1\\.[0-7]\\r?\\n%[\\x80-\\xff]{4}', raw) is not None, 'header + binary line')
p=pikepdf.open(f)
c(not p.is_encrypted, 'not encrypted')
c('/ID' in p.trailer and len(p.trailer.ID)==2, 'trailer ID')
oi=p.Root.get('/OutputIntents')
prof=None
try:
    o=oi[0]; prof=ImageCms.ImageCmsProfile(io.BytesIO(o.DestOutputProfile.read_bytes())); hdr=o.DestOutputProfile.read_bytes()[:40]
    c(str(o.S)=='/GTS_PDFA1' and hdr[12:16]==b'mntr' and hdr[16:20]==b'RGB ' and hdr[8]<=4 and int(o.DestOutputProfile.N)==3, 'sRGB output intent, ICC profile loads (display, RGB, v%d)' % hdr[8])
except Exception as e: c(False, 'output intent: %s' % e)
md=p.Root.get('/Metadata')
c(md is not None and '/Filter' not in md, 'XMP metadata stream, not filtered')
x=md.read_bytes().decode('utf-8') if md is not None else ''
ns={'rdf':'http://www.w3.org/1999/02/22-rdf-syntax-ns#','pdfaid':'http://www.aiim.org/pdfa/ns/id/','dc':'http://purl.org/dc/elements/1.1/','pdf':'http://ns.adobe.com/pdf/1.3/','xmp':'http://ns.adobe.com/xap/1.0/'}
root=ET.fromstring(x[x.index('<x:xmpmeta'):x.index('</x:xmpmeta>')+12]) if '<x:xmpmeta' in x else ET.Element('none')
def one(path):
    e=root.find('.//'+path, ns); return e.text if e is not None else None
c(one('pdfaid:part')=='2' and one('pdfaid:conformance')=='B', 'pdfaid part 2, conformance B')
info=p.trailer.get('/Info', pikepdf.Dictionary())
tt=one('dc:title/rdf:Alt/rdf:li'); c(str(info.get('/Title',''))==(tt or ''), 'Title = dc:title (%s)' % tt)
c(str(info.get('/Producer',''))==(one('pdf:Producer') or ''), 'Producer = pdf:Producer')
cd=str(info.get('/CreationDate','')); xc=one('xmp:CreateDate') or ''
c(cd[2:14]==re.sub(r'[-:T]','',xc)[:12], 'CreationDate = xmp:CreateDate')
win=[ord(bytes([i]).decode('cp1252','replace')) if i>=32 else 0 for i in range(256)]
fonts=0; emb=True; wbad=[]
seen=set()
def nested(o, seen):
    if isinstance(o, (pikepdf.Dictionary, pikepdf.Stream)):
        if o.is_indirect:
            k=o.objgen
            if k in seen: return
            seen.add(k)
        yield o
        for kk in list(o.keys()): yield from nested(o.get(kk), seen)
    elif isinstance(o, pikepdf.Array):
        for x in o: yield from nested(x, seen)
alld=[]; sn=set()
for obj in p.objects: alld.extend(nested(obj, sn))
interp=0
for obj in alld:
    if obj.get('/Subtype')=='/Image' and bool(obj.get('/Interpolate', False)): interp+=1
for pg in p.pages:
    for ins in pikepdf.parse_content_stream(pg):
        if str(ins.operator)=='INLINE IMAGE':
            iim=ins.operands[0]
            if bool(iim.obj.get('/I', False)) or bool(iim.obj.get('/Interpolate', False)): interp+=1
for obj in alld:
    if not isinstance(obj, (pikepdf.Dictionary, pikepdf.Stream)): continue
    t=obj.get('/Type'); st=obj.get('/Subtype')
    if t=='/Font' and st not in ('/Type3','/CIDFontType0','/CIDFontType2'):
        fonts+=1
        fd=obj.get('/FontDescriptor') if st!='/Type0' else obj.DescendantFonts[0].get('/FontDescriptor')
        if fd is None or not any(k in fd for k in ('/FontFile','/FontFile2','/FontFile3')): emb=False; continue
        if st=='/TrueType' and '/FontFile2' in fd and '/Widths' in obj:
            tf=TTFont(io.BytesIO(fd.FontFile2.read_bytes())); cmap=tf.getBestCmap(); hm=tf['hmtx'].metrics; upm=tf['head'].unitsPerEm
            uni=list(win); e=obj.get('/Encoding')
            if isinstance(e, pikepdf.Dictionary) and '/Differences' in e:
                from fontTools import agl
                code=0
                for v in e.Differences:
                    if isinstance(v,int): code=v
                    else: uni[code]=agl.AGL2UV.get(str(v)[1:],0); code+=1
            fc=int(obj.FirstChar); W=[float(w) for w in obj.Widths]
            for i,w in enumerate(W):
                u=uni[fc+i]
                if w and u and u in cmap and abs(hm[cmap[u]][0]*1000/upm - w) > 1: wbad.append((str(obj.BaseFont), fc+i, w))
c(emb and fonts>0, 'every font embedded (%d)' % fonts)
c(not wbad, 'simple TrueType widths match their embedded fonts %s' % wbad[:3])
txt=raw.decode('latin-1')
c('/JavaScript' not in txt and '/JS ' not in txt and '/JS(' not in txt, 'no JavaScript')
c('/EmbeddedFiles' not in txt and '/EmbeddedFile' not in txt, 'no attached files')
c('/DeviceCMYK' not in txt, 'no CMYK')
c('/Interpolate true' not in txt and not interp, 'no image interpolation (objects and inline pictures: %d)' % interp)
c('/AA' not in txt, 'no additional actions')
c('/LZWDecode' not in txt and '/FFilter' not in txt, 'no LZW, no external streams')
aok=True; na=0
for pg in p.pages:
    for a in pg.get('/Annots', []):
        na+=1
        if a.get('/Subtype')=='/Popup': continue
        fl=int(a.get('/F',0))
        if not fl & 4 or fl & (1|2|32|256): aok=False
        if a.get('/Subtype')!='/Link' and ('/AP' not in a or '/N' not in a.AP): aok=False
        if '/AP' in a and set(a.AP.keys())-{'/N'}: aok=False
c(aok, 'annotations printable, visible, with appearances (%d)' % na)
print(json.dumps({'ok':ok,'bad':bad}))
`;
fs.writeFileSync(`${OUT}/check.py`, CHECK);
const outside = (f) => { const x = sh('python3', [`${OUT}/check.py`, f]); try { return JSON.parse(x.stdout); } catch { return { ok: [], bad: ['checker failed: ' + x.stderr.slice(-300)] }; } };
const pixDiff = (a, b) => { sh('pdftoppm', ['-r', '50', '-png', a, `${OUT}/pa`]); sh('pdftoppm', ['-r', '50', '-png', b, `${OUT}/pb`]); return +sh('python3', ['-c', `
from PIL import Image, ImageChops, ImageStat
import glob
A=sorted(glob.glob('${OUT}/pa-*.png')); B=sorted(glob.glob('${OUT}/pb-*.png'))
if len(A)!=len(B): print(999)
else: print(max(ImageStat.Stat(ImageChops.difference(Image.open(a).convert('L'), Image.open(b).convert('L'))).mean[0] for a,b in zip(A,B)))
import os
for g in A+B: os.remove(g)`]).stdout.trim(); };
const words = (f) => sh('pdftotext', [f, '-']).stdout.replace(/\s+/g, ' ').trim();

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(150); };
  const tool = async (tab, t) => { await p.click(`.tab[data-tab="${tab}"]`); if (mobile) { if (await p.isHidden('#tray')) await p.click(`.tab[data-tab="${tab}"]`); await tap(`#tray .tool[data-t="${t}"]`); } else await tap(`#toolstrip .tool[data-t="${t}"]`); };
  const open = async (f, n) => { await p.goto(BASE); await p.waitForSelector('.tile'); await p.setInputFiles('#fileOpen', f); await p.waitForFunction((n) => window.__pdfstudio.S.pages.length >= n, n, { timeout: 30000 }); await p.waitForTimeout(700); };
  const pdfa = async (name) => {
    if (await p.evaluate(() => document.body.classList.contains('report-mode'))) { await tap('#reportbar .rb[data-t="@pdf"]'); await tap('#sheet details.more summary'); await tap('#sheet [data-act="save-pdfa"]'); } // Photo Report: Make PDF → More options
    else await tool('export', '@pdfa');
    await p.waitForSelector('#sheet[data-kind="pdfa"]:not([hidden])');
    let early = null; const onDl = (d) => { early = d; }; p.on('download', onDl);
    await tap('#sheet [data-act="pdfa-make"]');
    // 2.39.6: the Save sheet makes the copy, and its own Download button delivers it
    await p.waitForSelector('#sheet[data-kind="pdfa-save"] .save-status.ok, #sheet[data-kind="pdfa-save"] .save-status.err, #sheet[data-kind="pdfa-no"]:not([hidden])', { timeout: 90000 });
    p.off('download', onDl);
    if (early) throw new Error('a download started on its own');
    if (await p.isVisible('#sheet[data-kind="pdfa-no"]')) return { refused: (await p.$$eval('#sheet .pdfa-why li', l => l.map(x => x.textContent))) };
    const [d] = await Promise.all([p.waitForEvent('download'), tap('#sheet[data-kind="pdfa-save"] [data-act="save-download"]')]);
    const f = `${OUT}/${name}`; await d.saveAs(f); await p.waitForTimeout(300);
    return { f, name: d.suggestedFilename(), toast: (await p.textContent('#toast')).trim() };
  };
  const report = (what, res) => { const x = outside(res.f); ok(!x.bad.length && x.ok.length >= 18, `${tag} ${what}: outside check ${x.ok.length}/${x.ok.length + x.bad.length} rules${x.bad.length ? ' – FAILED: ' + x.bad.join('; ') : ''}`); ok(sh('qpdf', ['--check', res.f]).status === 0, `${tag} ${what}: qpdf --check passes`); };

  // 1) standard fonts, link, script, attachment
  await open(`${OUT}/stdjs.pdf`, 1);
  let res = await pdfa(`std-${mobile ? 't' : 'd'}.pdf`);
  ok(res.f && / - PDF-A\.pdf$/.test(res.name) && /Converted to PDF\/A-2b; checked against the main rules \(\d+ checks passed\)/.test(res.toast), `${tag} “${res.name}” – “${(res.toast || '').slice(0, 90)}…”`);
  ok(/Helvetica → LiberationSans/.test(res.toast) && /Times-Bold → LiberationSerif-Bold/.test(res.toast) && /Courier → LiberationMono/.test(res.toast) && /script run on opening/.test(res.toast) && /attached files/.test(res.toast), `${tag} it lists the font twins and what it took out`);
  report('standard fonts', res);
  const d1 = pixDiff(`${OUT}/std.pdf`, res.f);
  ok(d1 < 3, `${tag} it looks the same as before (mean pixel difference ${d1.toFixed(2)} / 255)`);
  ok(words(res.f) === words(`${OUT}/std.pdf`), `${tag} it reads the same (pdftotext: “${words(res.f).slice(0, 60)}…”)`);
  // 2) with comments and a form field added here (flattened)
  await open(`${OUT}/std.pdf`, 1);
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[0].objs.push({ id: 'n1', type: 'note', rect: [450, 700, 470, 720], color: '#ffd84d', text: 'Check the bore' }, { id: 's1', type: 'shape', sub: 'rect', rect: [70, 712, 300, 735], color: '#e5383b', width: 2, opacity: 1, fill: null }, { id: 'f1', type: 'field', sub: 'text', rect: [300, 300, 450, 320], name: 'Inspector', options: [] }); window.__pdfstudio.viewer.redrawAll(); });
  res = await pdfa(`ann-${mobile ? 't' : 'd'}.pdf`);
  report('comments + form field (flattened)', res);
  const af = sh('python3', ['-c', `import pikepdf; p=pikepdf.open('${res.f}'); print(len(p.pages[0].get('/Annots',[])), '/AcroForm' in p.Root)`]).stdout.trim();
  ok(/^\d+ False$/.test(af), `${tag} the form is flattened (no AcroForm left; annotations left: ${af.split(' ')[0]})`);
  // 3) a Word file (fonts embedded already)
  await open(`${OUT}/audit.pdf`, 1);
  res = await pdfa(`audit-${mobile ? 't' : 'd'}.pdf`);
  report('LibreOffice file', res);
  ok(pixDiff(`${OUT}/audit.pdf`, res.f) < 1.5, `${tag} the Word file looks the same`);
  // 4) a Photo Report made here
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="report"]'); await tap('.tile[data-tile="report"]'); await p.fill('#sheet input[aria-label="Report title"]', 'PDF/A report');
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), tap('#sheet [data-act="first-photo"]')]);
  await fc.setFiles(`${OUT}/photo.jpg`); await p.waitForFunction(() => window.__pdfstudio.S.pages.length === 2, null, { timeout: 15000 }); await p.waitForTimeout(600);
  await p.evaluate(() => { const { S } = window.__pdfstudio; S.pages[1].objs.find(o => o.description).text = 'Bore surface after honing'; });
  res = await pdfa(`report-${mobile ? 't' : 'd'}.pdf`);
  report('Photo Report', res);
  ok(/PDF\/A report/.test(words(res.f)) && /Bore surface after honing/.test(words(res.f)), `${tag} the report's text is all there`);
  // 4b) LZW-compressed content is unpacked and packed again with Flate
  await open(`${OUT}/lzw.pdf`, 1);
  res = await pdfa(`lzw-${mobile ? 't' : 'd'}.pdf`);
  report('LZW-compressed file', res);
  ok(/LZW compressed page text/.test(words(res.f)), `${tag} the LZW page's text is still there`);
  // 4d) a file that arrives with its own filled form, a sticky note without flags, a highlight and a link
  await open(`${OUT}/formfile.pdf`, 1);
  res = await pdfa(`formfile-${mobile ? 't' : 'd'}.pdf`);
  report('a file with its own form and comments', res);
  const ff = sh('python3', ['-c', `import pikepdf; p=pikepdf.open('${res.f}'); print('/AcroForm' in p.Root, sorted(str(a.Subtype) for a in p.pages[0].get('/Annots',[])))`]).stdout.trim();
  ok(/^False \[('\/Link')?\]$/.test(ff), `${tag} its form and comments are flattened into the page; only the link stays a link (${ff})`);
  ok(/Harsh Patel/.test(words(res.f)) && /2026-12-03/.test(words(res.f)), `${tag} the filled-in values are in the page text`);
  // 4c) the font names in an encoding that are never drawn do not matter; a font set inside the page's resources; smoothed pictures
  await open(`${OUT}/diffs.pdf`, 1);
  res = await pdfa(`diffs-${mobile ? 't' : 'd'}.pdf`);
  report('encoding names, direct font, smoothed pictures', res);
  ok(/Area 25 mm¹ and ﬁle/.test(words(res.f)) || /Area 25 mm¹ and fi?le/.test(words(res.f)), `${tag} the superscript and ligature still read right (“${words(res.f).slice(0, 40)}”)`);
  ok(/Helvetica-Bold → LiberationSans-Bold/.test(res.toast), `${tag} the font set inside the page's resources got its twin too`);
  await open(`${OUT}/diffbad.pdf`, 1);
  res = await pdfa('z.pdf');
  ok(res.refused && /zzunknownglyph/.test(res.refused.join(' ')), `${tag} a character that is shown but has no twin: refused – “${(res.refused || []).join(' ').slice(0, 110)}”`);
  await p.click('#sheet .btn.primary').catch(() => { });
  // 5) refused, with the reason
  await open(`${OUT}/cmyk.pdf`, 1);
  res = await pdfa('x.pdf');
  // (2.47.1: print colours are turned into screen colours – the archive copy is made, with no CMYK left in it)
  { const left = res.f ? JSON.parse(spawnSync('python3', ['-c', `import pikepdf,json\np=pikepdf.open('${res.f}')\nprint(json.dumps(any(b'DeviceCMYK' in repr(o).encode() or (isinstance(o,pikepdf.Stream) and o.get('/Subtype') is None and b' k' in o.read_bytes()) for o in p.objects)))`], { encoding: 'utf8' }).stdout || 'true') : true;
    ok(!res.refused && res.f && left === false, `${tag} CMYK file: made PDF/A with its colours turned into screen colours (${res.refused ? 'refused: ' + res.refused.join(' ').slice(0, 80) : 'no CMYK left'})`); }
  await p.click('#sheet .btn.primary').catch(() => { });
  await open(`${OUT}/sym.pdf`, 1);
  res = await pdfa('y.pdf');
  // (2.47.1: ZapfDingbats gets the free stand-in pdf.js uses – same widths – embedded; it looks the same)
  { let same = -1;
    if (res.f) { sh('pdftoppm', ['-r', '72', '-gray', '-singlefile', res.f, `${OUT}/syma`]); sh('pdftoppm', ['-r', '72', '-gray', '-singlefile', `${OUT}/sym.pdf`, `${OUT}/symo`]);
      same = +sh('python3', ['-c', `from PIL import Image, ImageChops\na=Image.open('${OUT}/syma.pgm'); b=Image.open('${OUT}/symo.pgm')\nd=ImageChops.difference(a,b).crop((60,70,200,110)); print(sum(1 for v in d.getdata() if v>100))`]).stdout.trim(); }
    const fonts = res.f ? sh('pdffonts', [res.f]).stdout : '';
    ok(!res.refused && /ZapfDingbats\s+Type 1C\s+\S+\s+yes/.test(fonts) && same >= 0 && same < 40, `${tag} a ZapfDingbats that is not embedded: embedded now, the marks look the same (${res.refused ? 'refused: ' + res.refused.join(' ').slice(0, 60) : same + ' pixels differ'})`); }
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\npdfa: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
