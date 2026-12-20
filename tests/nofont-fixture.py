# seven embedded fonts (the first lists a space as the box too) that list an F (and j, x, z) and have none, as real PDFs do: pointed at the "no such letter" box (simple and CID), left empty, or drawn as the box (CFF);
# one lists its n twice, first as the box; two as TeX embeds them, see below. All invented.
# python3 nofont-fixture.py out.pdf
import sys, os, io, pikepdf
from fontTools.ttLib import TTFont, newTable
from fontTools import subset
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from pikepdf import Name, Dictionary, Array
F = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts', 'DejaVuSans.ttf')
LINES = ['Test piece A 0.12 mm', 'Second line B 0.34 mm', 'Third entry C 0.56 mm', 'Later sample D 0.78 mm', 'Manganese E 0.91 mm', 'Chromium plate G 0.27 mm', '035']
def cut(text):
    o = subset.Options(); o.notdef_outline = True; o.glyph_names = True; o.hinting = False; o.layout_features = []; o.recommended_glyphs = False
    f = TTFont(F); s = subset.Subsetter(o); s.populate(text=text); s.subset(f); return f
def data(f): b = io.BytesIO(); f.save(b); return b.getvalue()
def hollow(f, how):
    cm = f.getBestCmap(); g = cm[ord('F')]; gl = f['glyf']
    if how == 'box': cm = {**cm, **{ord(c): '.notdef' for c in 'Fjxz '}}
    if how == 'empty':
        for c in 'Fjxz': gl[cm[ord(c)]] = type(gl[g])()
    ts = []
    for p, e in ((1, 0), (3, 1)):
        t = CmapSubtable.newSubtable(4); t.platformID, t.platEncID, t.language, t.cmap = p, e, 0, dict(cm); ts.append(t)
    f['cmap'].tables = ts; return f
pdf = pikepdf.new(); pdf.add_blank_page(page_size=(612, 792)); pg = pdf.pages[0]; fonts = Dictionary(); ops = []
def desc(name, key, raw, **k):
    st = pdf.make_stream(raw); 
    for a, b in k.items(): st[Name('/' + a)] = b
    return pdf.make_indirect(Dictionary(Type=Name.FontDescriptor, FontName=Name('/' + name), Flags=32, FontBBox=Array([-200, -250, 1300, 950]), ItalicAngle=0, Ascent=928, Descent=-236, CapHeight=729, StemV=80, **{key: st}))
def wid(f, c): cm = f.getBestCmap(); return round(f['hmtx'][cm[c]][0] * 1000 / f['head'].unitsPerEm) if c in cm else 600
def simple(i, name, f, raw, key='FontFile2', sub='/TrueType', **k):
    fonts[Name(f'/F{i}')] = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name(sub), BaseFont=Name('/' + name), Encoding=Name.WinAnsiEncoding, FirstChar=32, LastChar=126, Widths=Array([wid(f, c) for c in range(32, 127)]), FontDescriptor=desc(name, key, raw, **k)))
for i, how in enumerate(('box', 'empty')):
    f = hollow(cut(LINES[i] + 'Fjxz'), how); simple(i, f'ABCDE{"GH"[i]}+DejaVuSans', f, data(f), Length1=1)
# CID: code = Unicode, the map sends F (and everything else it lacks) to glyph 0
def cid(i, line, name, twice=''):
    f = cut(line); cm = f.getBestCmap(); order = f.getGlyphOrder(); m = bytearray(256)
    for c in range(32, 127): g = order.index(cm[c]) if c in cm else 0; m[c * 2:c * 2 + 2] = bytes([g >> 8, g & 255])
    tu = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange ' + (f'1 beginbfchar <0003> <{ord(twice):04x}> endbfchar ' if twice else '') + '1 beginbfrange <0020> <007E> <0020> endbfrange endcmap end end'
    d = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.CIDFontType2, BaseFont=Name('/' + name), CIDSystemInfo=Dictionary(Registry=pikepdf.String('Adobe'), Ordering=pikepdf.String('Identity'), Supplement=0), DW=600, W=Array([32, Array([wid(f, c) for c in range(32, 127)])]), CIDToGIDMap=pdf.make_stream(bytes(m)), FontDescriptor=desc(name, 'FontFile2', data(f))))
    fonts[Name(f'/F{i}')] = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type0, BaseFont=Name('/' + name), Encoding=Name('/Identity-H'), DescendantFonts=Array([d]), ToUnicode=pdf.make_stream(tu.encode())))
cid(2, LINES[2], 'ABCDEI+DejaVuSans'); cid(4, LINES[4], 'ABCDEK+DejaVuSans', 'n')
# CFF, its F drawn as the box
f = cut(LINES[3] + 'Fjxz'); cm = f.getBestCmap(); gs = f.getGlyphSet(); cs = {}
from fontTools.pens.qu2cuPen import Qu2CuPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
for g in f.getGlyphOrder():
    pen = T2CharStringPen(f['hmtx'][g][0], gs); gs['.notdef' if g in [cm[ord(c)] for c in 'Fjxz'] else g].draw(Qu2CuPen(pen, 1, all_cubic=True)); cs[g] = pen.getCharString()
fb = FontBuilder(f['head'].unitsPerEm, isTTF=False); fb.setupGlyphOrder(f.getGlyphOrder()); fb.setupCharacterMap(cm); fb.setupCFF('ABCDEJ+DejaVuSans', {}, cs, {'BlueValues': [-29, 0, 1493, 1522], 'StdHW': 150, 'StdVW': 184}); raw = fb.font['CFF '].compile(fb.font)
simple(3, 'ABCDEJ+DejaVuSans', f, raw, 'FontFile3', '/Type1', Subtype=Name('/Type1C'))
# Type 1, as TeX embeds a font: nothing in the first place, the box in the next one under the name .notdef; its encoding names every letter, the font has only those used. The last one is
# the same font a second time with digits only – all equally wide, so a reader takes it for a typewriter's (the point between them is of the first)
from fontTools.misc.eexec import encrypt
from fontTools.pens.basePen import BasePen
class T1(BasePen):
    def __init__(s, gs, w): super().__init__(gs); s.b = b''; s.p = (0, 0); s.n(0, round(w)); s.b += bytes([13])
    def n(s, *v):
        for x in v: s.b += bytes([x + 139]) if -107 <= x <= 107 else bytes([247 + (x - 108 >> 8), x - 108 & 255]) if 108 <= x <= 1131 else bytes([251 + (-x - 108 >> 8), -x - 108 & 255]) if -1131 <= x < 0 else b'\xff' + x.to_bytes(4, 'big', signed=True)
    def d(s, *q):
        for x, y in q: x, y = round(x), round(y); s.n(x - s.p[0], y - s.p[1]); s.p = (x, y)
    def _moveTo(s, q): s.d(q); s.b += bytes([21])
    def _lineTo(s, q): s.d(q); s.b += bytes([5])
    def _curveToOne(s, a, b, c): s.d(a, b, c); s.b += bytes([8])
    def _closePath(s): s.b += bytes([9])
def type1(name, text):
    from fontTools.pens.transformPen import TransformPen
    f = cut(text); cm = f.getBestCmap(); gs = f.getGlyphSet(); k = 1000 / f['head'].unitsPerEm; cs = {}
    for g in f.getGlyphOrder():
        if g != '.notdef' and g not in cm.values(): continue
        pen = T1(gs, f['hmtx'][g][0] * k); gs[g].draw(TransformPen(pen, (k, 0, 0, k, 0, 0))); cs[g] = pen.b + bytes([14])
    head = f"%!PS-AdobeFont-1.0: {name} 1.0\n11 dict begin\n/FontInfo 2 dict dup begin /isFixedPitch false def end readonly def\n/FontName /{name} def\n/PaintType 0 def\n/FontType 1 def\n/FontMatrix [0.001 0 0 0.001 0 0] readonly def\n/Encoding StandardEncoding def\n/FontBBox {{-200 -250 1300 950}} readonly def\ncurrentdict end\ncurrentfile eexec\n".encode()
    body = b'dup /Private 9 dict dup begin\n/RD {string currentfile exch readstring pop} executeonly def\n/ND {noaccess def} executeonly def\n/NP {noaccess put} executeonly def\n/BlueValues [] def\n/password 5839 def\n/lenIV 4 def\n2 index /CharStrings %d dict dup begin\n' % len(cs)
    for g, b in cs.items(): e, _ = encrypt(b'\0\0\0\0' + b, 4330); body += f'/{g} {len(e)} RD '.encode() + e + b' ND\n'
    body += b'end\nend\nreadonly put\nnoaccess put\ndup /FontName get exch definefont pop\nmark currentfile closefile\n'; body, _ = encrypt(b'\1\2\3\4' + body, 55665); tail = (b'0' * 64 + b'\n') * 8 + b'cleartomark\n'
    return f, head + body + tail, len(head), len(body), len(tail)
from fontTools.agl import UV2AGL
for i, name, flags in ((5, 'ABCDEL+NosuchSans-Roman', 4), (6, 'ABCDEL+NosuchSans-Roman', 4)):
    f, raw, n1, n2, n3 = type1(name, LINES[i]); full = TTFont(F)
    fd = desc(name, 'FontFile', raw, Length1=n1, Length2=n2, Length3=n3); fd.Flags = flags
    fonts[Name(f'/F{i}')] = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name('/' + name), FirstChar=32, LastChar=126, Widths=Array([wid(full, c) if i == 5 or chr(c) in LINES[6] else 0 for c in range(32, 127)]), FontDescriptor=fd,
        Encoding=Dictionary(Type=Name.Encoding, Differences=Array([33] + [Name('/' + UV2AGL[c]) for c in range(33, 127)]))))
for i, t in enumerate(LINES):
    s = '<' + ''.join(f'{ord(c):04x}' for c in t) + '>' if i in (2, 4) else f'({t})'
    if i in (0, 5): s = '[' + ' -318 '.join(f'({w})' for w in t.split()) + ']' # (no space in the font: the next word is only moved on)
    if i == 6: ops.append(f'BT /F6 14 Tf 72 {700 - i * 60} Td (0) Tj /F5 14 Tf (.) Tj /F6 14 Tf (35) Tj ET'); continue
    ops.append(f'BT /F{i} 14 Tf 72 {700 - i * 60} Td {s} {"TJ" if i in (0, 5) else "Tj"} ET')
pg.Resources = Dictionary(Font=fonts); pg.Contents = pdf.make_stream('\n'.join(ops).encode()); pdf.save(sys.argv[1])
