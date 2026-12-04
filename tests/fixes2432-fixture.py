# Made-up pages for tests/fixes2432.mjs (2.43.2). page 1: two columns of running text whose lines sit 0.6 pt apart
# (a paper's two columns – the free-table finder looped for ever on them); page 2: a table of right-aligned numbers
# with a header line over its columns, and a short line near the right margin.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
words = ('the bore is honed to size after the tube is cut and deburred then washed and dried before it is measured at '
         'three heights with the air gauge set to the master ring and the readings are written on the traveller ').split()
def col(x, y0, n, off):
    c.setFont('Times-Roman', 10); k = 0
    for i in range(n):
        line = ' '.join(words[(k + j) % len(words)] for j in range(9)); k += 9
        c.drawString(x, y0 - i * 12 + off, line)
col(60, 720, 40, 0); col(320, 720, 40, 0.6)
c.showPage()
c.setFont('Helvetica', 9)
c.drawString(60, 720, 'Bench results'); c.line(60, 712, 420, 712)
c.drawString(170, 700, 'Loops     Trees     Traces     Speed')
rows = [('alpha-one', 25, 27, 290, '2.20x'), ('beta-two', 5, 8, 8, '2.86x'), ('gamma-three', 10, 125, 100, '1.18x'), ('delta-four', 0, 0, 0, '0.93x'), ('epsilon', 34, 57, 24, '2.20x')]
for i, (a, b, cc, d, e) in enumerate(rows):
    y = 686 - i * 12; c.drawString(60, y, a)
    for x, v in ((200, b), (250, cc), (305, d)): c.drawRightString(x, y, str(v))
    c.drawRightString(360, y, e)
c.line(60, 620, 420, 620)
c.drawString(60, 560, 'A short note line under the table for the page edge check.')
c.showPage(); c.save()
