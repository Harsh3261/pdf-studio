# A made-up scanned page for tests/fixes2432.mjs (2.43.2): picture only (no text layer) – a rating line with a
# thousands comma, a length in inches, a part number, a surface finish, a check with no number, a stroke in inches.
import sys, subprocess, os, tempfile
from reportlab.pdfgen import canvas
from PIL import Image
tmp = tempfile.mkdtemp(); src = os.path.join(tmp, 's.pdf')
c = canvas.Canvas(src, pagesize=(612, 792)); c.setFont('Helvetica', 11)
c.drawString(100, 650, 'MAX RETRACT PRESSURE: 3,000 psi [21 MPa]')
c.drawString(100, 560, 'Rod diameter 2.250 inch')
c.drawString(100, 470, 'Part number KB-3307')
c.drawString(100, 380, 'Surface finish Ra 0.8')
c.drawString(100, 290, 'Visual check PASS')
c.drawString(100, 200, 'Stroke length 12.000 in')
c.showPage(); c.save()
subprocess.run(['pdftoppm', '-r', '200', '-gray', '-png', src, os.path.join(tmp, 'p')], check=True)
im = Image.open(os.path.join(tmp, 'p-1.png')).convert('L').point(lambda v: 255 if v > 150 else 0, '1')
im.save(sys.argv[1], 'PDF', resolution=200)
