# Made-up page for tests/overlaps.mjs (2.42.1): a line beside a drawn column line, a line beside sideways text, a free
# line for a balloon, a paragraph for an added text box, and a ruled table with a picture in a lower row.
import sys
from reportlab.pdfgen import canvas
from PIL import Image
out = sys.argv[1]
Image.new('RGB', (40, 20), (200, 40, 40)).save(out + '.png')
c = canvas.Canvas(out, pagesize=(612, 792)); c.setFont('Helvetica', 10)
c.drawString(60, 720, 'Drawing note'); c.setLineWidth(1); c.line(200, 700, 200, 740)            # a drawn line to its right
c.drawString(60, 680, 'Sideways note'); c.saveState(); c.translate(210, 660); c.rotate(90); c.drawString(0, 0, 'VERTICAL'); c.restoreState()
c.drawString(60, 620, 'Balloon note')
c.drawString(60, 580, 'Body text for the added box')
xs, ws = [60, 160], [100, 140]
for r, row in enumerate([['Item', 'Value'], ['Seal', 'OK'], ['Logo', '']]):
    y = 500 - r * 24
    for k, t in enumerate(row): c.rect(xs[k], y, ws[k], 24); c.drawString(xs[k] + 4, y + 8, t)
c.drawImage(out + '.png', 170, 454, width=40, height=20)                                         # a picture in the last row
c.save()
