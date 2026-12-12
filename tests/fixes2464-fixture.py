# Fixture for tests/fixes2464.mjs (python3 fixes2464-fixture.py OUT.pdf): a "searchable scan" – a picture of printed
# lines with the same words as an invisible text layer (render mode 3) on top, as scanners and OCR tools make them.
import sys, io
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
LINES = ['Inspection record for the bore gauge room', 'All seven gauges were checked against their masters', 'The long plug gauge showed slight wear on its go end', 'Next review is due at the end of the quarter']
DPI = 200; k = DPI / 72
img = Image.new('L', (int(612 * k), int(792 * k)), 246); d = ImageDraw.Draw(img)
f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf', int(14 * k))
for i, s in enumerate(LINES): d.text((72 * k, (792 - 650 + 48 * i - 14) * k), s, fill=20, font=f)
buf = io.BytesIO(); img.save(buf, 'JPEG', quality=85); buf.seek(0)
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
c.drawImage(ImageReader(buf), 0, 0, 612, 792)
for i, s in enumerate(LINES):
    t = c.beginText(72, 650 - 48 * i - 1); t.setTextRenderMode(3); t.setFont('Times-Roman', 14)
    t.setHorizScale(100 * f.getlength(s) / k / c.stringWidth(s, 'Times-Roman', 14)); t.textLine(s); c.drawText(t)
c.save()
