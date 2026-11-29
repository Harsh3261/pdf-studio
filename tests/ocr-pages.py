# Synthetic pages for tests/ocr.mjs: invented sentences drawn with a real font, every word's box recorded (pixels of a
# 1700 × 2200 page image = 200 dpi Letter). Variants: clean scan, phone-photo look (soft, grey, slight noise), and a
# sideways copy (to be turned upright in the app). python3 tests/ocr-pages.py OUTDIR
import json, random, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np
out = sys.argv[1]; W, H = 1700, 2200
LINES = [
  'Quarterly calibration summary for bench gauges',
  'All seven micrometers passed the morning check.',
  'Thread plug gauge M12 showed slight wear on the go end.',
  'Surface plate flatness verified with the electronic level.',
  'Next review is scheduled after the holiday shutdown.',
  'Prepared by the quality laboratory team.',
]
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 46)
def page(lines):
    im = Image.new('L', (W, H), 250); d = ImageDraw.Draw(im); words = []
    y = 220
    for li, line in enumerate(lines):
        x = 150
        for w in line.split(' '):
            bb = d.textbbox((x, y), w, font=F); d.text((x, y), w, font=F, fill=25)
            words.append({'t': w, 'box': bb, 'line': li}); x = bb[2] + d.textlength(' ', font=F)
        y += 120
    return im, words
clean, words = page(LINES)
clean.convert('RGB').save(f'{out}/clean.png')
photo = np.asarray(clean.filter(ImageFilter.GaussianBlur(1.1))).astype(np.float32) * 0.86 + 18
photo += np.random.default_rng(3).normal(0, 6, photo.shape)
Image.fromarray(np.clip(photo, 0, 255).astype(np.uint8)).convert('RGB').save(f'{out}/photo.jpg', quality=85)
clean.rotate(90, expand=True).convert('RGB').save(f'{out}/sideways.png')  # turned 90° counter-clockwise: needs turning right
json.dump({'size': [W, H], 'words': words}, open(f'{out}/truth.json', 'w'))
print(len(words), 'words')
