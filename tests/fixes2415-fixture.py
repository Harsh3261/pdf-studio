# Made-up drawing notes for 2.41.5's balloon readings: a dimension with its unit as a word, a part number, a note
# line with no number next to a dimension line.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792)); c.setFont('Helvetica', 10)
c.drawString(60, 700, 'Bore diameter 4.500 inch')
c.drawString(60, 680, 'Part number HC-2041')
c.drawString(60, 660, 'Visual check: no burrs on the rod end')
c.drawString(60, 640, 'Stroke length 12.00 +/-0.03')
c.showPage(); c.save()
