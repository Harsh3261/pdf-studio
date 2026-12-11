# Fixture for tests/fixes2462.mjs (python3 fixes2462-fixture.py OUT.pdf): a text page, a blank page with printer's
# marks outside its crop box, and a picture page (a photo of printed words, no text layer).
import sys, io
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
img = Image.new('L', (1275, 1650), 255); d = ImageDraw.Draw(img)
try: f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf', 44)
except Exception: f = ImageFont.load_default()
for k, s in enumerate(['Bore gauge check sheet', 'Gauge number 4410 checked', 'against the master ring', 'before the first shift.']):
    d.text((150, 200 + 90 * k), s, fill=0, font=f)
buf = io.BytesIO(); img.save(buf, 'PNG'); buf.seek(0)
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792)); c.setFont('Times-Roman', 12)
c.drawString(72, 700, 'A page of ordinary text, read from the file.'); c.showPage()
c.setCropBox((108, 90, 504, 702)); c.setLineWidth(0.5)
for x0, x1 in ((63, 99), (513, 549)): c.line(x0, 702, x1, 702); c.line(x0, 90, x1, 90)
c.showPage()
c.drawImage(ImageReader(buf), 0, 0, 612, 792); c.showPage(); c.save()
