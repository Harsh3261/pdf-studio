# Files for audit-pages.mjs, all invented.  python3 audit-pages-fixture.py make <folder>  |  read <file.pdf>  (→ what is in it, as JSON)
import pikepdf, io, sys, json, re
from pikepdf import Name, Dictionary, Array, String
def make(D):
    from reportlab.pdfgen import canvas
    D = D.rstrip('/') + '/'
    def simple(fn, n, tag, sizes=((612, 792),)):
        c = canvas.Canvas(D + fn)
        for i in range(n):
            w, h = sizes[i % len(sizes)]; c.setPageSize((w, h)); c.setFont('Helvetica-Bold', 40); c.drawString(72, h * .63, f'{tag}{i + 1}'); c.setFont('Helvetica', 12); c.drawString(72, h * .57, f'Body text of page {tag}{i + 1} for testing'); c.showPage()
        c.save()
    simple('a5.pdf', 5, 'A'); simple('b3.pdf', 3, 'B'); simple('n12.pdf', 12, 'N'); simple('c4.pdf', 4, 'C', ((612, 792), (792, 612), (420, 595), (842, 1191)))
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (800, 1000), '#cfe3ee'); d = ImageDraw.Draw(im); d.rectangle((100, 100, 700, 900), outline='#204060', width=12); im.save(D + 'photo.jpg', quality=85)
    # turned, cropped, shifted pages and one with a unit of its own
    simple('geo0.pdf', 6, 'G'); p = pikepdf.open(D + 'geo0.pdf')
    p.pages[1].Rotate = 90; p.pages[2].Rotate = 180; p.pages[3].Rotate = 270; p.pages[4].CropBox = Array([60, 100, 520, 700]); p.pages[5].MediaBox = Array([0, 0, 306, 396]); p.pages[5].UserUnit = 2; p.save(D + 'geo.pdf')
    p = pikepdf.open(D + 'b3.pdf'); p.save(D + 'enc.pdf', encryption=pikepdf.Encryption(user='test123', owner='own', R=6))
    # page names, a bookmark, keywords
    p = pikepdf.open(D + 'a5.pdf'); p.Root.PageLabels = Dictionary(Nums=Array([0, Dictionary(S=Name.r), 2, Dictionary(S=Name.D, P=String('A-'))])); p.docinfo['/Keywords'] = 'pump seal, torque table; O-ring'; p.docinfo['/Title'] = 'Old title'
    p.pages[0].Annots = Array([p.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Link, Rect=Array([72, 300, 200, 320]), A=Dictionary(S=Name.GoToR, F=String('other.pdf'), D=Array([0, Name.Fit]))))]); p.save(D + 'names.pdf')
    forms(D); annots(D)
def forms(D):
    def base(n):
        p = pikepdf.new()
        for _ in range(n): p.add_blank_page(page_size=(612, 792))
        for g in p.pages: g.Annots = Array()
        return p
    def form(fn, fields, n=1):
        p = base(n); helv = p.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica, Encoding=Name.WinAnsiEncoding)); zadb = p.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.ZapfDingbats)); roots = Array()
        def look(w, h, extra=b''): return p.make_stream(b'0.5 G 0.5 0.5 %d %d re S ' % (w - 1, h - 1) + extra, Dictionary(Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, w, h]), Resources=Dictionary(Font=Dictionary(ZaDb=zadb, Helv=helv))))
        for f in fields:
            t = f['t']; d = dict(FT={'Tx': Name.Tx, 'Ch': Name.Ch}.get(t, Name.Btn), T=String(f['n']))
            for k, key in (('ff', 'Ff'), ('max', 'MaxLen')):
                if k in f: d[key] = f[k]
            if 'v' in f and t in ('Tx', 'Ch'): d['V'] = String(f['v']) if isinstance(f['v'], str) else Array([String(x) for x in f['v']])
            if 'opt' in f: d['Opt'] = Array([String(o) if isinstance(o, str) else Array([String(o[0]), String(o[1])]) for o in f['opt']])
            if 'aa' in f: d['AA'] = Dictionary(**{k: Dictionary(S=Name.JavaScript, JS=String(v)) for k, v in f['aa'].items()})
            if 'rv' in f: d['RV'] = String(f['rv'])
            if t in ('Tx', 'Ch'): d['DA'] = String('/Helv 0 Tf 0 g')
            o = p.make_indirect(Dictionary(**d)); kids = Array(); roots.append(o)
            for pg, x, y, on in f['w']:
                btn = t not in ('Tx', 'Ch'); w, h = (16, 16) if btn else (160, f.get('h', 20)); k = Dictionary(Type=Name.Annot, Subtype=Name.Widget, Parent=o, Rect=Array([x, y, x + w, y + h]), F=f.get('f', 4), P=p.pages[pg].obj)
                if btn:
                    ap = Dictionary(); ap[Name('/' + on)] = look(w, h, b'q BT /ZaDb 12 Tf 0 g 2 3 Td (4) Tj ET Q'); ap[Name.Off] = look(w, h); k.AP = Dictionary(N=ap); k.AS = Name('/' + on) if f.get('v') == on else Name.Off
                elif not f.get('noap'): k.AP = Dictionary(N=look(w, h, b'/Tx BMC BT /Helv 10 Tf 0 g 2 4 Td (%s) Tj ET EMC' % f['v'].encode('latin1') if isinstance(f.get('v'), str) else b''))
                k = p.make_indirect(k); kids.append(k); p.pages[pg].Annots.append(k)
            o.Kids = kids
            if t not in ('Tx', 'Ch'): o.V = Name('/' + f['v']) if 'v' in f else Name.Off
        p.Root.AcroForm = p.make_indirect(Dictionary(Fields=roots, DR=Dictionary(Font=Dictionary(Helv=helv, ZaDb=zadb)), DA=String('/Helv 0 Tf 0 g'), CO=Array([r for r in roots if '/AA' in r and '/C' in r.AA]))); p.save(D + fn)
    form('forms.pdf', [dict(t='Tx', n='plain', v='old value', w=[(0, 40, 740, 0)]), dict(t='Tx', n='pass', ff=1 << 13, w=[(0, 230, 740, 0)]), dict(t='Tx', n='rich', ff=1 << 25, v='rich one', rv='<body><p>rich one</p></body>', w=[(0, 420, 740, 0)]),
        dict(t='Tx', n='secret', v='hidden words', f=2, w=[(0, 40, 690, 0)]), dict(t='Tx', n='unseen', v='noview words', f=36, w=[(0, 230, 690, 0)]), dict(t='Tx', n='bare', v='no look yet', noap=True, w=[(0, 420, 690, 0)]),
        dict(t='Ck', n='pair', w=[(0, 40, 640, 'Ja'), (0, 140, 640, 'Nein')]), dict(t='Ch', n='drop', ff=1 << 17, opt=[('1', 'First'), ('2', 'Second')], v='1', w=[(0, 230, 640, 0)]), dict(t='Ch', n='own', ff=(1 << 17) | (1 << 18), opt=['Red', 'Blue'], w=[(0, 420, 640, 0)]),
        dict(t='Ch', n='many', ff=1 << 21, h=60, opt=['M1', 'M2', 'M3', 'M4'], v=['M1', 'M3'], w=[(0, 40, 560, 0)]), dict(t='Tx', n='shared', w=[(0, 230, 560, 0), (1, 40, 740, 0)])], 2)
    num = 'AFNumber_Format(2,0,0,0,"$",true);'
    form('calc.pdf', [dict(t='Tx', n='qty', v='2', w=[(0, 40, 700, 0)]), dict(t='Tx', n='price', v='10.00', aa={'F': num}, w=[(0, 230, 700, 0)]), dict(t='Tx', n='net', v='20.00', aa={'C': 'AFSimple_Calculate("PRD", new Array("qty","price"));', 'F': num}, w=[(0, 420, 700, 0)]),
        dict(t='Tx', n='sum', v='20.00', aa={'C': 'AFSimple_Calculate("SUM", "net, extra");', 'F': 'AFNumber_Format(2,0,0,0,"",true);'}, w=[(0, 420, 650, 0)]), dict(t='Tx', n='extra', w=[(0, 230, 650, 0)]), dict(t='Tx', n='day', aa={'F': 'AFDate_FormatEx("dd/mm/yyyy");'}, w=[(0, 40, 650, 0)]), dict(t='Tx', n='tax', v='3.00', aa={'C': 'event.value = this.getField("net").value * 0.15;'}, w=[(0, 40, 600, 0)])])
    for fn, nm in (('formA.pdf', 'Alice'), ('formB.pdf', 'Bob')): form(fn, [dict(t='Tx', n='name', v=nm, w=[(0, 40, 700, 0)]), dict(t='Ck', n='agree', v='Yes', w=[(0, 40, 650, 'Yes')])])
def annots(D):
    p = pikepdf.new(); p.add_blank_page(page_size=(612, 792)); ind = lambda **k: p.make_indirect(Dictionary(Type=Name.Annot, **k)); L = p.pages[0].Annots = Array()
    look = lambda w, h, c: p.make_stream(c, Dictionary(Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, w, h])))
    L.append(ind(Subtype=Name.Square, Rect=Array([72, 700, 172, 740]), C=Array([0, .4, .8]), Contents=String('first box'), F=4, AP=Dictionary(N=look(100, 40, b'0 .4 .8 RG 2 w 1 1 98 38 re S'))))
    note = ind(Subtype=Name.Text, Rect=Array([300, 700, 320, 720]), C=Array([1, .8, .2]), Contents=String('note with an answer'), T=String('Bo'), F=28, AP=Dictionary(N=look(20, 20, b'1 .8 .2 rg 0 0 20 20 re f'))); pop = ind(Subtype=Name.Popup, Rect=Array([330, 600, 500, 700]), Parent=note); note.Popup = pop; L.append(note); L.append(pop)
    L.append(ind(Subtype=Name.Text, Rect=Array([300, 700, 320, 720]), C=Array([1, 0, 0]), IRT=note, Contents=String('the answer'), T=String('Cy'), F=28))
    L.append(Dictionary(Type=Name.Annot, Subtype=Name.Square, Rect=Array([72, 600, 172, 640]), C=Array([1, 0, 0]), Contents=String('written in the page'), T=String('Dee'), F=4, AP=Dictionary(N=look(100, 40, b'1 0 0 RG 2 w 1 1 98 38 re S'))))
    L.append(ind(Subtype=Name.Polygon, Rect=Array([72, 500, 172, 560]), Vertices=Array([72, 500, 172, 510, 120, 560]), C=Array([1, 0, 1]), Contents=String('no look'), F=4)); p.save(D + 'annots.pdf')
def read(f):
    p = pikepdf.open(f); af = p.Root.get('/AcroForm'); out = dict(fields={}, pages=[], annots=[], info={k[1:]: str(v) for k, v in p.docinfo.items()}, marks='/PDFStudioMarks' in p.Root); inform = set()
    s = lambda v: None if v is None else [str(x) for x in v] if isinstance(v, Array) else str(v)
    def ids(x):
        inform.add(x.objgen)
        for k in x.get('/Kids', []): ids(k)
    if af is not None:
        for x in af.Fields: ids(x); kids = x.get('/Kids', [x]); out['fields'].setdefault(str(x.get('/T', '')), []).append(dict(v=s(x.get('/V')), on=[str(k.get('/AS', '')) for k in kids], rv='/RV' in x, i=[int(n) for n in x.get('/I', [])], r=[int(k.get('/MK', {}).get('/R', 0)) for k in kids]))
    for i, g in enumerate(p.pages):
        A = g.get('/Annots', []); w = [a for a in A if a.get('/Subtype') == Name.Widget]; b = [float(x) for x in g.cropbox]; u = float(g.get('/UserUnit', 1)); out['pages'].append(dict(size=[round((b[2] - b[0]) * u), round((b[3] - b[1]) * u)], crop=[round(x) for x in b], unit=u, fields=len(w), stray=sum(a.objgen not in inform for a in w)))
        for a in A:
            if a.get('/Subtype') not in (Name.Widget, Name.Link): out['annots'].append(dict(page=i + 1, type=str(a.Subtype)[1:], text=str(a.get('/Contents', '')), rect=[float(x) for x in a.Rect], box=[float(x) for x in a.AP.N.BBox] if '/AP' in a else None))
    n = p.Root.get('/PageLabels'); lab = []
    if n is not None:
        N = list(n.Nums); rng = [(int(N[i]), N[i + 1]) for i in range(0, len(N), 2)]
        rom = lambda k: ''.join(('', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x')[k])
        for i in range(len(p.pages)):
            a, d = [r for r in rng if r[0] <= i][-1]; k = i - a + int(d.get('/St', 1)); st = d.get('/S'); lab.append(str(d.get('/P', '')) + ('' if st is None else rom(k) if st == Name.r else str(k)))
    out['labels'] = lab; q = io.BytesIO(); p.save(q, qdf=True, object_stream_mode=pikepdf.ObjectStreamMode.disable); out['raw'] = [t for t in ('note with an answer', 'the answer', 'first box') if t.encode() in q.getvalue()]
    print(json.dumps(out, ensure_ascii=False))
(make if sys.argv[1] == 'make' else read)(sys.argv[2])
