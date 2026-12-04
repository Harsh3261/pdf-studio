# Made-up pages for tests/fixes2436.mjs (2.43.6). page 1: a header, a paragraph, a ruled table and a grey picture
# under it near the bottom, a footer; page 2: the same header, body lines, a footer. page 3: a free table with its
# header written as one line over the columns.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
def head(n):
    c.setFont('Helvetica-Bold', 10); c.drawString(60, 760, 'QP-9.2 Test record'); c.setFont('Helvetica', 8); c.drawString(60, 30, f'Page {n} of 3')
head(1); c.setFont('Helvetica', 10)
y = 300
for t in ['The cylinder is filled with oil and held at the test pressure for five minutes while the',
          'gauge is watched and the rod seal, the gland and the ports are checked for any weeping',
          'oil, and the result is written in the table below with the gauge number used for the test.']:
    c.drawString(60, y, t); y -= 12
# a ruled table: 3 rows x 3 columns
x0, x1, top = 60, 360, 250; cols = [60, 160, 260, 360]; rows = [top, top - 16, top - 32, top - 48]
c.setLineWidth(0.8)
for yy in rows: c.line(x0, yy, x1, yy)
for xx in cols: c.line(xx, rows[0], xx, rows[-1])
for r, cells in enumerate([('Item', 'Reading', 'Result'), ('Rod seal', 'dry', 'PASS'), ('Gland', 'dry', 'PASS')]):
    for k, t in enumerate(cells): c.drawString(cols[k] + 4, rows[r] - 12, t)
# a grey picture (a filled box) under it
c.setFillGray(0.6); c.rect(60, 120, 120, 50, stroke=0, fill=1); c.setFillGray(0)
c.drawString(60, 100, 'Closing line under the picture.')
c.showPage()
head(2); c.setFont('Helvetica', 10)
for k, t in enumerate(['Second page body line A', 'Second page body line B']): c.drawString(60, 700 - k * 14, t)
c.showPage()
head(3); c.setFont('Helvetica', 9)
c.drawString(170, 700, 'Loops     Trees     Traces     Speed')
for i, (a, b, cc, d, e) in enumerate([('alpha-one', 25, 27, 290, '2.20x'), ('beta-two', 5, 8, 8, '2.86x'), ('gamma-three', 10, 125, 100, '1.18x'), ('delta-four', 0, 0, 0, '0.93x')]):
    y = 686 - i * 12; c.drawString(60, y, a)
    for x, v in ((200, b), (250, cc), (305, d)): c.drawRightString(x, y, str(v))
    c.drawRightString(360, y, e)
c.showPage(); c.save()
