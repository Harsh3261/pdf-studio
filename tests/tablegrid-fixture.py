# Made-up tables for tests/tablegrid.mjs (2.42.0): a ruled table (each cell a box, as most generators draw them), a
# table with no lines (cells aligned in columns), and a line of text under each.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
c.setFont('Helvetica', 10); c.setLineWidth(0.8)
rows = [['Char.', 'Nominal', 'Result'], ['Bore', '25.004', 'OK'], ['Length', '120.00', 'OK'], ['Thread', 'M12x1.5', 'OK']]
xs, ws = [72, 172, 302], [100, 130, 120]
for r, row in enumerate(rows):
    y = 640 - r * 20
    for k, t in enumerate(row):
        c.rect(xs[k], y, ws[k], 20); c.drawString(xs[k] + 4, y + 6, t)
c.drawString(72, 540, 'Text under the ruled table.')
# no lines: cells in columns
free = [['Neutrophils', '3.2', '2.0 - 7.5', 'x E9/L'], ['Lymphocytes', '2.2', '1.0 - 3.5', 'x E9/L'], ['Monocytes', '0.3', '0.2 - 1.0', 'x E9/L']]
for r, row in enumerate(free):
    for k, t in enumerate(row): c.drawString([72, 250, 330, 430][k], 420 - r * 16, t)
c.drawString(72, 350, 'Text under the free table.')
c.setFont('Helvetica', 8); c.drawString(72, 40, 'Footer QP-1')
c.save()
