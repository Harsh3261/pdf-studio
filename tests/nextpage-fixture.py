# Made-up two pages for tests/nextpage.mjs (2.43.0): page 1 – a header, a paragraph near the bottom, two lines under
# it, a footer; page 2 – the same header, body lines, a footer.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
tall = len(sys.argv) > 2 and sys.argv[2] == 'tall'
def head(n):
    c.setFont('Helvetica-Bold', 10); c.drawString(60, 760, 'QP-7.5 Work instruction'); c.setFont('Helvetica', 8); c.drawString(60, 30, f'Page {n} of 2')
    if tall:  # a tall header repeated on every page (a report's patient block and its table's title bar)
        c.setFont('Helvetica', 9)
        for k, t in enumerate(['Part: HX-100 Cylinder', 'Lot: 2041-A', 'Customer: Example Co.', 'Inspector: J. Smith', 'Date: Dec 01 2026']):
            c.drawString(60, 740 - k * 13, t)
        c.setFillGray(0.85); c.rect(50, 660, 500, 12, stroke=0, fill=1); c.setFillGray(0); c.drawString(60, 663, 'Test     Result     Limits')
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
    c.drawString(60, (640 if tall else 700) - k * 14, t)
c.showPage(); c.save()
