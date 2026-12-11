# Fixture for tests/fixes2459.mjs (python3 fixes2459-fixture.py OUT.pdf): two printer's pages – a crop box inside the
# sheet, crop and registration marks outside it (one at mid-height, one near the bottom); page 1 a paragraph low on the
# page, page 2 blank inside its crop box.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
def marks():
    c.setLineWidth(0.5)
    for x0, x1 in ((63, 99), (513, 549)):
        c.line(x0, 702, x1, 702); c.line(x0, 90, x1, 90)
    for x, y in ((72, 372), (513, 372), (72, 93), (513, 93), (72, 666), (513, 666)):
        c.circle(x + 13, y + 16, 12); c.line(x, y + 16, x + 27, y + 16); c.line(x + 13, y + 2, x + 13, y + 30)
    c.setFont('Helvetica', 7); c.drawString(132, 715, 'handbook.book Page 1 print slug')
c.setCropBox((108, 90, 504, 702)); marks(); c.setFont('Times-Roman', 10)
c.drawString(144, 640, 'Section 1. Keeping the gauges')
y = 300
for k in range(4):
    c.drawString(144, y - 12 * k, ['Every gauge carries a tag with its number and the date it is due for', 'calibration. A gauge past its date is not used: it goes back to the crib', 'with a note, and the crib keeper sends it out to be checked again before', 'it is signed out.'][k])
c.drawString(144, 140, 'Crib keeper: room 12, ext. 4410.')
c.showPage()
c.setCropBox((108, 90, 504, 702)); marks()
c.showPage(); c.save()
