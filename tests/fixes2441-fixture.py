# a made-up phone-app screenshot: a dark screen, a bold light button label with an icon before it, dark words on a
# coloured button, grey words. python3 tests/fixes2441-fixture.py out.png
import sys
from PIL import Image, ImageDraw, ImageFont
W, H = 1180, 1400
im = Image.new('RGB', (W, H), (24, 27, 38)); d = ImageDraw.Draw(im)
F = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'; FB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
f, fb = ImageFont.truetype(F, 40), ImageFont.truetype(FB, 44)
d.text((60, 120), 'Gauge Check Notes', font=fb, fill=(240, 240, 240))
d.text((60, 260), 'Write the reading here before you leave', font=f, fill=(150, 150, 165))
d.rounded_rectangle((50, 420, 1130, 540), 24, fill=(128, 112, 255))
d.text((330, 455), 'Attach the drawing', font=fb, fill=(20, 18, 40))
d.rounded_rectangle((50, 620, 1130, 740), 24, outline=(60, 64, 80), width=3, fill=(30, 33, 46))
d.rectangle((230, 655, 280, 705), outline=(235, 235, 235), width=5); d.line((230, 680, 280, 680), fill=(235, 235, 235), width=5)
d.text((330, 655), 'Measure the bore again', font=fb, fill=(235, 231, 223))
d.text((60, 860), 'Pressure held at 3000 psi for ten minutes', font=f, fill=(150, 150, 165))
im.save(sys.argv[1])
