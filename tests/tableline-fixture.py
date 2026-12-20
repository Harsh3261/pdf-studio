# a table as TeX sets one: no lines between its rows, one line between its halves, drawn as short pieces end to end; its font's data say nothing of how far letters reach down. All invented.
# python3 tableline-fixture.py out.pdf
import sys, os, io, pikepdf
from fontTools.ttLib import TTFont
from fontTools import subset
from pikepdf import Name, Dictionary, Array
F = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts', 'DejaVuSans.ttf')
ROWS = [('Maple', '0.6', 'Larch', '0.01'), ('Spruce', '0.02', 'Cedar', '78.6'), ('Chestnut', '< 0.01', 'Willow', '0.02'), ('Yew, gum plus Hazel', '5.1', 'Alder', '4.8'), ('Fir', '0.03', 'Juniper', '10.8'), ('Poplar', '< 0.01', 'Poplar plus the other trees', '99.9')]
f = TTFont(F); o = subset.Options(); o.hinting = False; o.layout_features = []; s = subset.Subsetter(o); s.populate(unicodes=range(32, 127)); s.subset(f); b = io.BytesIO(); f.save(b); cm = f.getBestCmap()
pdf = pikepdf.new(); pdf.add_blank_page(page_size=(612, 792)); pg = pdf.pages[0]
fd = pdf.make_indirect(Dictionary(Type=Name.FontDescriptor, FontName=Name('/ABCDEF+DejaVuSans'), Flags=32, FontBBox=Array([-200, -250, 1300, 950]), ItalicAngle=0, Ascent=759, Descent=0, CapHeight=729, StemV=80, FontFile2=pdf.make_stream(b.getvalue(), Length1=len(b.getvalue()))))
font = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.TrueType, BaseFont=Name('/ABCDEF+DejaVuSans'), Encoding=Name.WinAnsiEncoding, FirstChar=32, LastChar=126, Widths=Array([round(f['hmtx'][cm[c]][0] * 1000 / 2048) for c in range(32, 127)]), FontDescriptor=fd))
T = lambda x, y, t, z=10.91: f'BT /F0 {z} Tf {x} {y} Td ({t}) Tj ET'
ops = [T(190, 520, 'TREES OF THE TEST WOOD', 11.96)]
for i, (a, v, c, w) in enumerate(ROWS):
    y = 493.0 - i * 27.1; ops += [T(61, y, a), T(182 - (12 if v[0] == '<' else 0), y, v), T(221, y, 'wt %'), T(260, y, c), T(487 - (7 if len(w) > 4 or w[0] in '79' else 0), y, w), T(524, y, 'wt %')]
ops += [f'q 1 0 0 1 253.9 {353.6 + k * 13.55:.2f} cm 0.4 w 0 0 m 0 13.55 l S Q' for k in range(11)]
ops += [T(28, 326, 'Text under the table, set in the same letters.'), T(28, 40, 'Footer QP-1', 8)]
pg.Resources = Dictionary(Font=Dictionary(F0=font)); pg.Contents = pdf.make_stream('\n'.join(ops).encode()); pdf.save(sys.argv[1])
