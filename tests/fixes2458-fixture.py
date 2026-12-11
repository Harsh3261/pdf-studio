# Fixture for tests/fixes2458.mjs (python3 fixes2458-fixture.py OUT.pdf): a two-line paragraph, 12 pt apart, then a
# 16 pt gap and a capitals paragraph in the same font; below, label rows ("Alpha® is a mark of …").
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792)); c.setFont('Times-Roman', 10)
c.drawString(72, 700, 'Copies of this handbook may be made for use inside the plant, in print or on screen, by')
c.drawString(72, 688, 'any team member with the approval of the quality office.')
for k, s in enumerate(['THE OFFICE GIVES NO PROMISE ABOUT THIS BOOK,', 'WRITTEN OR SPOKEN, AND HANDS IT OUT AS IT STANDS', 'FOR USE ON THE SHOP FLOOR ONLY.']):
    c.drawString(72, 672 - 12 * k, s)
rows = [('Alpha®', 'is a registered mark of Alpha Group.'), ('Beta®', 'is a registered mark of Beta Works.'), ('Gamma®', 'is a registered mark of Gamma Tools.')]
for k, (a, b) in enumerate(rows):
    y = 560 - 10 * k; c.setFont('Times-Bold', 10); c.drawString(72, y, a); c.setFont('Times-Roman', 10); c.drawString(72 + c.stringWidth(a, 'Times-Bold', 10) + 22, y, b)
c.save()
