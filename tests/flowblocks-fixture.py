# Fixture for tests/flowblocks.mjs: a page with a frame, a paragraph, a picture, a rule, a table and a footer
import sys
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from PIL import Image
out = sys.argv[1]
Image.new('RGB', (120, 80), (40, 110, 180)).save(out + '.png')
c = canvas.Canvas(out, pagesize=letter)
c.setLineWidth(1); c.rect(36, 36, 540, 720)                     # the page frame: stays
c.setFont('Helvetica', 11)
y = 700
for t in ['Receiving inspection of the bore housings follows this procedure for every lot that',
          'arrives from the supplier. Each lot is sampled and measured before release to stock.']:
    c.drawString(72, y, t); y -= 14
c.drawImage(out + '.png', 72, 560, width=120, height=80)        # a picture
c.setFont('Helvetica', 9); c.drawString(200, 600, 'Figure 1 - housing')
c.setLineWidth(0.8); c.line(72, 540, 540, 540)                  # a rule
c.setFont('Helvetica', 10)
for r in range(3):                                              # a table
    for k, x in enumerate([72, 200, 360]):
        c.rect(x, 480 - r * 20, [128, 160, 180][k], 20)
        c.drawString(x + 4, 486 - r * 20, [['Lot', 'Bore', 'Result'], ['A1', '25.004', 'OK'], ['A2', '25.019', 'OK']][r][k])
c.setFont('Helvetica', 8); c.drawString(72, 44, 'QP-7.1 Rev B')   # footer
c.save()
