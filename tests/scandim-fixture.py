# A made-up scanned drawing (2.41.4): a picture-only page (no text layer) with a dimension written sideways, a
# callout label, and a rating line with a thousands comma. node tests/scandim.mjs builds it with this.
import sys, subprocess, os, tempfile
from reportlab.pdfgen import canvas
from PIL import Image
tmp = tempfile.mkdtemp(); src = os.path.join(tmp, 's.pdf')
c = canvas.Canvas(src, pagesize=(612, 792))
c.setFont('Helvetica', 11)
c.saveState(); c.translate(200, 300); c.rotate(90); c.drawString(0, 0, '41.375 +.060 [1050.93 +1.52]'); c.restoreState()  # sideways
c.line(180, 300, 180, 520)
c.drawString(330, 600, 'FRONT BUSHING')
c.drawString(330, 420, 'MAX SUPPLY PRESSURE: 4,500 psi [31 MPa]')
c.drawString(330, 250, '(4.18 [106.17])')
c.showPage(); c.save()
subprocess.run(['pdftoppm', '-r', '200', '-gray', '-png', src, os.path.join(tmp, 'p')], check=True)
im = Image.open(os.path.join(tmp, 'p-1.png')).convert('L').point(lambda v: 255 if v > 150 else 0, '1')  # a black & white scan
im.save(sys.argv[1], 'PDF', resolution=200)
