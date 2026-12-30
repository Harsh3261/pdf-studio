# Invented inputs for audit-convert.mjs: python3 tests/audit-convert-fixture.py <folder>
# (needs python-docx, openpyxl, reportlab, pikepdf, Pillow, gs and pdftoppm)
import sys, os, io, re, zipfile, random, subprocess
import docx, openpyxl, pikepdf
from docx.shared import Pt, Inches
from docx.enum.section import WD_SECTION, WD_ORIENT
from docx.enum.text import WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import parse_xml
from openpyxl.styles import Alignment, PatternFill, Font, Border, Side
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.worksheet.properties import PageSetupProperties
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter, A4, landscape
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image, ImageDraw
O = sys.argv[1].rstrip('/') + '/'; os.makedirs(O, exist_ok=True); W, H = letter
pdfmetrics.registerFont(TTFont('DV', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../fonts/LiberationSans-Regular.ttf')))

# ---- Word ----
NS = ' '.join(f'xmlns:{k}="{v}"' for k, v in dict(w='http://schemas.openxmlformats.org/wordprocessingml/2006/main', r='http://schemas.openxmlformats.org/officeDocument/2006/relationships', wp='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', a='http://schemas.openxmlformats.org/drawingml/2006/main', mc='http://schemas.openxmlformats.org/markup-compatibility/2006', wps='http://schemas.microsoft.com/office/word/2010/wordprocessingShape').items())
X = lambda s: parse_xml(re.sub(r'^<([\w:]+)', lambda m: f'<{m.group(1)} {NS}', s.strip(), count=1))
def add(d, s): b = d.element.body; b.insert(len(b) - 1, X(s))
def rezip(src, dst, f, more={}):
    zi = zipfile.ZipFile(src); zo = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
    for i in zi.infolist():
        n, b, kind = f(i.filename, zi.read(i.filename)); zo.writestr(n, b, kind)
    for k, v in more.items(): zo.writestr(k, v)
    zo.close(); zi.close(); os.remove(src)
Z = zipfile.ZIP_DEFLATED; new = docx.Document
P = lambda t: f'<w:p><w:r><w:t>{t}</w:t></w:r></w:p>'
C = lambda t, w=3000: f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/></w:tcPr>{P(t)}</w:tc>'
TBL = lambda g, rows: f'<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>{"".join(f"""<w:gridCol w:w="{x}"/>""" for x in g)}</w:tblGrid>{rows}</w:tbl>'
# a row longer than a page
d = new(); t = d.add_table(2, 2); t.style = 'Table Grid'; t.cell(0, 0).text = 'Step'; t.cell(0, 1).text = 'What to do'; t.cell(1, 0).text = '1'; c = t.cell(1, 1); c.text = 'TALLSTART'
for i in range(80): c.add_paragraph(f'Tall line {i:02d} of the procedure')
c.add_paragraph('TALLEND'); d.add_paragraph('AFTERTABLE'); d.save(O + 'tallrow.docx')
# content controls, custom XML, a grid of token widths, Symbol signs
d = new(); add(d, TBL([3000] * 3, f'<w:tr>{C("Part no.")}<w:sdt><w:sdtPr/><w:sdtContent>{C("SDTCELL-778")}</w:sdtContent></w:sdt>{C("THIRD")}</w:tr><w:sdt><w:sdtPr/><w:sdtContent><w:tr>{C("SDTROW1")}{C("x")}{C("y")}</w:tr></w:sdtContent></w:sdt>'))
add(d, f'<w:customXml w:uri="x" w:element="e">{P("CUSTOMXMLBLOCK")}</w:customXml>'); d.add_paragraph('')
add(d, TBL([100] * 3, ''.join('<w:tr>' + ''.join(C(f'Characteristic {r}{k}') for k in range(3)) + '</w:tr>' for r in range(2))))
p = d.add_paragraph('Roughness 25 ')
def sym(p, f, c): p._p.append(X(f'<w:r><w:sym w:font="{f}" w:char="{c}"/></w:r>'))
sym(p, 'Symbol', 'F06D'); p.add_run('m, angle 45'); sym(p, 'Symbol', 'F0B0'); p.add_run(', less '); sym(p, 'Symbol', 'F0A3'); p.add_run(' 5 '); sym(p, 'Wingdings', 'F0FE')
add(d, '<w:p><w:r><w:t xml:space="preserve">Checked: </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:checkBox><w:sizeAuto/><w:default w:val="1"/></w:checkBox></w:ffData></w:fldChar></w:r><w:r><w:instrText xml:space="preserve"> FORMCHECKBOX </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> Pass</w:t></w:r></w:p>')
rid = d.part.relate_to('https://example.com/spec', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', is_external=True); add(d, f'<w:p><w:hyperlink r:id="{rid}"><w:r><w:t>LINKTEXT</w:t></w:r></w:hyperlink></w:p>')
d.save(O + 'parts.docx')
# sections, headers, tab stops, notes, a box with words in the header, the main part called document2.xml, a stored JPEG
BOX = '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="2000000" cy="500000"/><wp:docPr id="1" name="B"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>' + P('HEADERBOXTEXT') + '</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice></mc:AlternateContent></w:r>'
d = new(); s = d.sections[0]; s.different_first_page_header_footer = True; s.first_page_header.paragraphs[0].text = 'FIRSTPAGEHEADER'; s.header.paragraphs[0].text = 'Quality manual\tRev C\tDoc 4711'; s._sectPr.append(X('<w:pgNumType w:start="7"/>'))
f = s.footer.paragraphs[0]; f.add_run('Page '); f._p.append(X('<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>')); f._p.append(X(BOX))
p = d.add_paragraph('Scope\t3'); p.paragraph_format.tab_stops.add_tab_stop(Inches(6), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)
p = d.add_paragraph('Words with a note'); p._p.append(X('<w:r><w:endnoteReference w:id="2"/></w:r>')); b = io.BytesIO(); Image.new('RGB', (80, 60), (200, 60, 40)).save(b, 'JPEG'); b.seek(0); d.add_picture(b, width=Inches(1))
s = d.add_section(WD_SECTION.NEW_PAGE); s.orientation = WD_ORIENT.LANDSCAPE; s.page_width, s.page_height = s.page_height, s.page_width; s.different_first_page_header_footer = False; e = s._sectPr.xpath('./w:pgNumType')[0]; s._sectPr.remove(e); d.add_paragraph('LANDSCAPETWO')
s = d.add_section(WD_SECTION.NEW_PAGE); s.orientation = WD_ORIENT.PORTRAIT; s.page_width, s.page_height = s.page_height, s.page_width; d.add_paragraph('PORTRAITTHREE'); d.save(O + '_s.docx')
def f(n, b):
    if n == '[Content_Types].xml': b = b.replace(b'word/document.xml', b'word/document2.xml').replace(b'</Types>', b'<Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/></Types>')
    if n == '_rels/.rels': b = b.replace(b'word/document.xml', b'word/document2.xml')
    if n == 'word/_rels/document.xml.rels': b = b.replace(b'</Relationships>', b'<Relationship Id="rIdEN" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes" Target="endnotes.xml"/></Relationships>')
    return n.replace('word/document.xml', 'word/document2.xml').replace('word/_rels/document.xml.rels', 'word/_rels/document2.xml.rels'), b, zipfile.ZIP_STORED if n.endswith(('.jpg', '.jpeg')) else Z
rezip(O + '_s.docx', O + 'sections.docx', f, {'word/endnotes.xml': f'<w:endnotes {NS}><w:endnote w:id="2">{P("ENDNOTETEXT is here")}</w:endnote></w:endnotes>'})
# numbering that goes on and starts at 5; a table head repeated on every page
d = new(); n = d.part.numbering_part.element; n.insert(0, X('<w:abstractNum w:abstractNumId="90"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="432" w:hanging="432"/></w:pPr></w:lvl></w:abstractNum>'))
for i, o in ((90, ''), (91, '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/></w:lvlOverride>'), (92, '')): n.append(X(f'<w:num w:numId="{i}"><w:abstractNumId w:val="90"/>{o}</w:num>'))
for t, i in (('one', 90), ('two', 90), ('five override', 91), ('six', 91), ('cont other', 92)): p = d.add_paragraph(t); p._p.get_or_add_pPr().append(X(f'<w:numPr><w:ilvl w:val="0"/><w:numId w:val="{i}"/></w:numPr>'))
t = d.add_table(1, 2); t.style = 'Table Grid'; t.cell(0, 0).text = 'HDRNO'; t.cell(0, 1).text = 'HDRNAME'; t.rows[0]._tr.get_or_add_trPr().append(X('<w:tblHeader/>'))
for i in range(90): r = t.add_row().cells; r[0].text = str(i + 1); r[1].text = f'Characteristic {i + 1}'
d.save(O + 'numbers.docx')

# ---- Excel ----
wb = openpyxl.Workbook
w = wb(); s = w.active; s.title = 'Areas'
for r in range(1, 41):
    for c in range(1, 9): s.cell(r, c, f'r{r}c{c}')
s.print_area = 'A1:C10,E20:G30'; s.oddHeader.right.text = 'Page &P of &N'; s2 = w.create_sheet('Whole columns')
for r in range(1, 5):
    for c in range(1, 9): s2.cell(r, c, f'q{r}c{c}')
s2.print_area = 'A1:C99'; s2.oddHeader.right.text = 'Page &P of &N'; w.save(O + '_a.xlsx')
rezip(O + '_a.xlsx', O + 'areas.xlsx', lambda n, b: (n, b.replace(b'$A$1:$C$99', b'$A:$C'), Z))
w = wb(); s = w.active; s.title = 'Remarks'; s['A1'] = 'Inspection of the coordinate measuring machine'
for r in range(3, 7): s.cell(r, 1, r - 2); s.cell(r, 2, 25 + r / 100); s.cell(r, 3, 'checked')
s['C6'] = 'measured a second time in the afternoon'; s['B7'] = 'line1\nline2 nowrap'; w.save(O + 'remarks.xlsx')
im = Image.new('RGB', (120, 60), (20, 90, 200)); im.save(O + '_i.png'); w = wb(); s = w.active; s.title = 'Looks'
for r in range(1, 7): s.cell(r, 1, r * 2)
s.conditional_formatting.add('A1:A6', CellIsRule(operator='greaterThan', formula=['8'], fill=PatternFill('solid', bgColor='FF6464'))); s.conditional_formatting.add('B1:B6', FormulaRule(formula=['A1>3'], fill=PatternFill('solid', bgColor='00FF00'))); s['B1'] = 'x'
s.add_image(openpyxl.drawing.image.Image(O + '_i.png'), 'D3'); w.save(O + 'looks.xlsx'); os.remove(O + '_i.png')
w = wb(); s = w.active; s['A1'] = 'PREFIXED'; s['B2'] = 3.5; w.save(O + '_p.xlsx'); M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
def f(n, b):
    if n.startswith('xl/') and n.endswith('.xml') and 'theme' not in n: b = re.sub(r'<(/?)(?![?!])([a-zA-Z])', r'<\1x:\2', b.decode()).replace(f' xmlns="{M}"', f' xmlns:x="{M}"').encode()
    return n, b, Z
rezip(O + '_p.xlsx', O + 'prefix.xlsx', f)
open(O + 'ansi.csv', 'wb').write('Feature,Nominal,Tol\nØ bore,25.0,±0.05\nAngle,45°,±1°\n'.encode('cp1252'))

# ---- PDF to convert ----
def tab(c, rows, x0, y0, xs, h=18):
    c.setFont('DV', 10)
    for i, r in enumerate(rows):
        for j, t in enumerate(r): c.drawString(x0 + xs[j] + 4, y0 - i * h, t)
    e = [x0 + x for x in xs] + [x0 + xs[-1] + 90]
    for i in range(len(rows) + 1): c.line(e[0], y0 + 13 - i * h, e[-1], y0 + 13 - i * h)
    for x in e: c.line(x, y0 + 13, x, y0 + 13 - len(rows) * h)
c = canvas.Canvas(O + 'comma.pdf', pagesize=A4); tab(c, [['Merkmal', 'Soll', 'Ist', 'Abw.'], ['Bohrung', '25,000', '25,012', '0,012'], ['Länge', '120,50', '120,48', '-0,02'], ['Dicke', '8,0', '8,1', '0,1'], ['Rz', '0,125', '0,130', '0,005']], 60, 740, [0, 120, 220, 320]); c.save()
c = canvas.Canvas(O + 'rot90.pdf', pagesize=letter); c.setPageRotation(90); c.translate(W, 0); c.rotate(90); c.setFont('DV', 14); c.drawString(60, W - 60, 'Turned inspection sheet'); tab(c, [['No', 'Feature', 'Nominal', 'Actual'], ['1', 'Bore', '25.00', '25.01'], ['2', 'Length', '120.5', '120.48'], ['3', 'Width', '60.0', '59.97']], 60, W - 100, [0, 60, 200, 300]); c.save()
c = canvas.Canvas(O + 'mixed.pdf', pagesize=letter); c.setFont('DV', 12)
for i in range(9): c.drawString(72, 720 - i * 18, f'Portrait line {i} with some words about the valve')
c.saveState(); c.translate(40, 300); c.rotate(90); c.drawString(0, 0, 'SIDEWAYS margin label ZX-55'); c.restoreState(); c.showPage(); c.setPageSize(landscape(letter)); c.setFont('DV', 12)
for i in range(9): c.drawString(72, 540 - i * 18, f'Landscape line {i} with some words about the valve and a longer sentence that runs right across the wide page')
c.save()
c = canvas.Canvas(O + 'lists.pdf', pagesize=letter); c.setFont('DV', 11); y = 740
for t in ('Work steps of the first shift', '3. Clean the seat of the valve', '4. Measure the bore', '5. Write the value down', 'The steps go on after the break', '7. Fit the seal', '8. Raise the pressure', 'Marks', 'a) red tag', 'b) green tag', 'c) no tag'): c.drawString(90 if re.match(r'\w+[.)] ', t) else 72, y, t); y -= 18
c.save()
S = getSampleStyleSheet()['Normal']; G = [('GRID', (0, 0), (-1, -1), .5, colors.black), ('SPAN', (0, 0), (1, 0)), ('ALIGN', (2, 1), (-1, -1), 'RIGHT'), ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1F4E78')), ('TEXTCOLOR', (0, 0), (-1, 0), colors.white)]
SimpleDocTemplate(O + 'table.pdf', pagesize=letter).build([Paragraph('Dimensions of the first piece', S), Table([['Merged head', '', 'Nominal', 'Actual'], ['1', 'Bore', '25.00', '25.01'], ['2', '', '120.50', ''], ['3', Paragraph('A long description that wraps over two or three lines in its cell', S), '60.00', '59.97'], ['4', 'Depth', '', '7.5']], colWidths=[40, 140, 80, 80], style=TableStyle(G))])

# ---- PDF to compare ----
def rep(name, ch={}, move=False, mark=False, swap=False):
    c = canvas.Canvas(O + name, pagesize=letter)
    for p in (1, 2):
        c.setFont('DV', 14); c.drawString(60, H - 60, f'Inspection report, sheet {p}'); c.setFont('DV', 10)
        if mark and p == 2: c.setFillColorRGB(1, 1, .4); c.rect(60, H - 104, 200, 14, fill=1, stroke=0); c.setFillColorRGB(0, 0, 0)
        L = [f'Sheet {p}: The valve body {p}{p}7 is held in the fixture while the pressure is raised.', 'The gauge must read the test value for two minutes and the seal must stay dry.', 'Any part that leaks is marked with a red tag and moved to the hold area.']
        if move and p == 1: L = [L[0], L[2], L[1]]
        for i, t in enumerate(L): c.drawString(60, H - 100 - i * 30, t)
        r = random.Random(p); rows = [['No', 'Nominal', 'Actual']]
        for i in range(9): n = r.uniform(5, 90); rows.append([str(i + 1), f'{n:.2f}', f'{n + r.uniform(-.05, .05):.2f}'])
        if p == 2:
            if swap: rows[4][2], rows[5][2] = rows[5][2], rows[4][2]
            for (i, j), t in ch.items(): rows[i][j] = t(rows[i][j])
        tab(c, rows, 60, H - 220, [0, 60, 160]); c.showPage()
    c.save()
other = lambda v: v[:-1] + {'3': '8', '8': '3', '0': '6', '6': '0', '5': '6', '9': '8', '1': '7', '7': '1', '2': '7', '4': '9'}[v[-1]]
rep('a.pdf'); rep('num.pdf', {(5, 2): other}); rep('swap.pdf', swap=True); rep('moved.pdf', move=True); rep('mark.pdf', mark=True)
gs = lambda n: subprocess.run(['gs', '-q', '-o', O + n + '-drawn.pdf', '-sDEVICE=pdfwrite', '-dNoOutputFonts', O + n + '.pdf'], check=True)
for n in ('a', 'num'):
    gs(n); subprocess.run(['pdftoppm', '-r', '200', '-gray', O + n + '.pdf', O + '_' + n], check=True); im = [Image.open(f'{O}_{n}-{i}.pgm') for i in (1, 2)]; im[0].save(O + n + '-scan.pdf', save_all=True, append_images=im[1:], resolution=200)
    for i in (1, 2): os.remove(f'{O}_{n}-{i}.pgm')
def form(name, v):
    c = canvas.Canvas(O + name, pagesize=letter); c.setFont('Helvetica', 12); c.drawString(60, 700, 'Measured value:'); c.acroForm.textfield(name='mv', value=v, x=180, y=692, width=100, height=20, borderWidth=1); c.save()
form('form1.pdf', '25.01'); form('form2.pdf', '25.07')
def note(name, t):
    p = pikepdf.open(O + 'a.pdf'); D = pikepdf.Dictionary; p.pages[0].Annots = p.make_indirect(pikepdf.Array([p.make_indirect(D(Type=pikepdf.Name.Annot, Subtype=pikepdf.Name.FreeText, Rect=[300, 740, 500, 760], Contents=t, DA='/Helv 12 Tf 0 g'))])); p.save(O + name)
note('note1.pdf', 'Limit 5.0 bar'); note('note2.pdf', 'Limit 9.0 bar')
for n, v in (('a1', '10.05'), ('a1b', '10.08')):
    c = canvas.Canvas(O + n + '.pdf', pagesize=(2384, 1684)); c.setFont('DV', 10)
    for i in range(40): c.rect(100 + i * 50, 200 + i * 20, 300, 200)
    for i in range(60): c.drawString(100 + (i % 10) * 220, 100 + (i // 10) * 260, f'{i * 3.7 + 5:.2f}')
    c.drawString(1200, 800, v); c.save(); gs(n)
