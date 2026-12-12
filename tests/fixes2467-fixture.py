# Fixture for tests/fixes2467.mjs (python3 fixes2467-fixture.py OUT.pdf): a scan saved as a PDF with a shadow over
# its left side (a picture only – no text in the file).
import sys, io
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
W, H = 1275, 1650
img = Image.new('L', (W, H), 250); d = ImageDraw.Draw(img); f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 34)
for i, s in enumerate(['Gauge room inspection notes', 'All seven micrometers passed the morning check', 'Next calibration review is due at quarter end']): d.text((140, 330 + i * 120), s, fill=25, font=f)
shade = Image.linear_gradient('L').rotate(90).resize((W, H))
img = Image.composite(img, img.point(lambda v: int(v * 0.62)), shade)  # left side darker
buf = io.BytesIO(); img.convert('RGB').save(buf, 'JPEG', quality=88); buf.seek(0)
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792)); c.drawImage(ImageReader(buf), 0, 0, 612, 792); c.save()
