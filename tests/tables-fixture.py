# Made-up table fixture (2.41.1): rows written as one string padded with spaces, and rows whose columns sit just over
# a word space apart; no rules between rows. Neither must be taken as a paragraph.
import sys
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
c = canvas.Canvas(sys.argv[1], pagesize=letter)
c.setFont('Helvetica-Bold', 10); c.drawString(40, 720, 'Section A')
c.setFont('Helvetica', 9)
rows = [('Alpha', '5.8', '4.0 - 11.0', 'x U/L'), ('Bravo', '4.92', '4.50 - 6.00', 'x U/L'), ('Charlie', '140', '135 - 175', 'g/L'),
        ('Delta', '0.427', '0.400 - 0.500', 'L/L'), ('Echo', '87', '80 - 100', 'fL'), ('Foxtrot', '28.5', '27.5 - 33.0', 'pg')]
y = 700
for r in rows:  # one string, columns made with runs of spaces
    c.drawString(60, y, f'{r[0]:<34}{r[1]:<12}{r[2]:<18}{r[3]}'); y -= 13
y -= 20; c.setFont('Helvetica-Bold', 10); c.drawString(40, y, 'Section B'); y -= 20; c.setFont('Helvetica', 9)
cols, x = [], 60  # separate strings in aligned columns, each just over a word space past the widest cell before it
for k in range(4):
    cols.append(x); x += max(c.stringWidth(r[k], 'Helvetica', 9) for r in rows) + 11
for r in rows:
    for k, s in enumerate(r): c.drawString(cols[k], y, s)
    y -= 13
y -= 20
para = ['This is an ordinary paragraph of running text that wraps across several lines so that the editor can still',
        'recognise it as a paragraph and reflow it when words are added or removed, which must keep working after',
        'the change that keeps tables out of paragraph editing in this release of the application.']
for s in para: c.drawString(60, y, s); y -= 12
# Section C: each row's cells in one TJ, the column gaps written as large kerns (the common report-generator layout)
# Section D: a paragraph in an embedded font (a PDF's own font, regular face only)
from reportlab.pdfbase.ttfonts import TTFont
pdfmetrics.registerFont(TTFont('LibSans', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'))
c.setFont('LibSans', 9); yd = 400
for s in ['Embedded font paragraph with enough running words to wrap over more than one line so it is',
          'taken as a paragraph, and a word in it can be set bold or italic though the font has no bold.']:
    c.drawString(60, yd, s); yd -= 12
fn = '/FC'  # a Helvetica with its widths written out (added below, as embedded fonts carry them)
yy = 700
for r in rows:
    esc = lambda t: t.replace('(', '\\(').replace(')', '\\)')
    c._code.append(f'BT {fn} 9 Tf 1 0 0 1 330 {yy} Tm [({esc(r[0])}) -{9000 - 500 * len(r[0])} ({esc(r[1])}) -4000 ({esc(r[2])}) -3000 ({esc(r[3])})] TJ ET')
    yy -= 13
c.setFont('Helvetica', 9); c.drawString(60, 200, 'Left note'); c.drawString(300, 200, 'Right column text')  # (two columns, one row: not a table)
c.setFillGray(0.85); c.rect(0, 0, 612, 57, stroke=0, fill=1)  # a footer band reaching just above the bottom margin
c.setFillGray(0); c.drawString(60, 30, 'Footer line')
c.showPage(); c.save()
import pikepdf
from reportlab.pdfbase import pdfmetrics
pdf = pikepdf.open(sys.argv[1], allow_overwriting_input=True); pg = pdf.pages[0]
ws = pdfmetrics.getFont('Helvetica').widths
pg.Resources.Font.FC = pdf.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.Helvetica,
    Encoding=pikepdf.Name.WinAnsiEncoding, FirstChar=32, LastChar=126, Widths=pikepdf.Array([int(w) for w in ws[32:127]])))
pdf.save(sys.argv[1])
