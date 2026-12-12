# Fixture for tests/fixes2465.mjs (python3 fixes2465-fixture.py OUT.pdf): a phone scan's look – printed lines turned
# 2° (a crooked shot), a shadow across the page (darker to the right), paper grain – as an image-only PDF.
import sys, io, random
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
random.seed(3)
W, H = 1275, 1650
img = Image.new('L', (W, H), 255); d = ImageDraw.Draw(img)
f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 34)
for i, s in enumerate(['Gauge room inspection notes', 'The thread plug gauge showed slight wear on its go end', 'All seven micrometers passed the morning check', 'Next calibration review is due at quarter end']):
    d.text((140, 330 + i * 120), s, fill=25, font=f)
img = img.rotate(2.0, resample=Image.BICUBIC, fillcolor=255)
shade = Image.linear_gradient('L').rotate(90).resize((W, H))  # 0 on the left … 255 on the right
img = Image.eval(Image.merge('L', [img]), lambda v: v)
px, sp = img.load(), shade.load()
for y in range(0, H):
    for x in range(0, W):
        px[x, y] = max(0, min(255, int(px[x, y] * (1 - 0.32 * (255 - sp[x, y]) / 255) + random.gauss(0, 4))))
buf = io.BytesIO(); img.convert('RGB').save(buf, 'JPEG', quality=88); buf.seek(0)
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792)); c.drawImage(ImageReader(buf), 0, 0, 612, 792); c.save()
