# Made-up two pages for tests/nextpage.mjs (2.43.0): page 1 – a header, a paragraph near the bottom, two lines under
# it, a footer; page 2 – the same header, body lines, a footer.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
def head(n):
    c.setFont('Helvetica-Bold', 10); c.drawString(60, 760, 'QP-7.5 Work instruction'); c.setFont('Helvetica', 8); c.drawString(60, 30, f'Page {n} of 2')
head(1); c.setFont('Helvetica', 10)
y = 150
for t in ['The bore is honed to size after the tube is cut and deburred, then washed and dried before',
          'it is measured at three heights with the air gauge set to the master ring for this size, and the',
          'readings are written on the traveller before the tube goes on to assembly at the next station.']:
    c.drawString(60, y, t); y -= 12
c.drawString(60, 82, 'After line one'); c.drawString(60, 68, 'After line two')
c.showPage()
head(2); c.setFont('Helvetica', 10)
for k, t in enumerate(['Second page body line A', 'Second page body line B', 'Second page body line C']):
    c.drawString(60, 700 - k * 14, t)
c.showPage(); c.save()
