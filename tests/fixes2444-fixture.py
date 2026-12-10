# a made-up lab-style form for reading tests: ruled table, grey header bands, small labels, tick boxes.
# python3 tests/fixes2444-fixture.py out.png  →  prints the label words, one per line, to out.png.txt
import sys
from PIL import Image, ImageDraw, ImageFont
W, H = 1280, 1660
im = Image.new('RGB', (W, H), (250, 250, 248)); d = ImageDraw.Draw(im)
F = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'; FB = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
f, fb, ft = ImageFont.truetype(F, 14), ImageFont.truetype(FB, 15), ImageFont.truetype(FB, 22)
d.text((60, 40), 'Sample Workshop Request Form', font=ft, fill=(20, 20, 20))
cols = [(60, 470, 'Measurements', ['Bore diameter', 'Rod diameter', 'Stroke length', 'Seal groove', 'Thread pitch', 'Surface finish', 'Flatness', 'Runout', 'Hardness', 'Coating thickness', 'Weld size', 'Port position', 'Mounting holes', 'Overall length']),
        (470, 860, 'Inspections', ['Visual check', 'Pressure test', 'Leak test', 'Dye penetrant', 'Magnetic particle', 'Salt spray', 'Torque audit', 'Cleanliness', 'Packaging', 'Labelling', 'Paint adhesion', 'Burr removal', 'Chamfer check', 'Final release']),
        (860, 1220, 'Materials', ['Carbon steel', 'Stainless steel', 'Aluminium', 'Bronze bushing', 'Nitrile seal', 'Urethane seal', 'Chrome plating', 'Zinc plating', 'Nickel plating', 'Anodizing', 'Cast iron', 'Ductile iron', 'Brass fitting', 'Copper washer'])]
words = []
top = 120; rh = 34
d.rectangle((60, top, 1220, top + rh * 15), outline=(30, 30, 30), width=2)
for x0, x1, head, rows in cols:
    d.rectangle((x0, top, x1, top + rh), fill=(205, 205, 205), outline=(30, 30, 30), width=1)
    d.text((x0 + 40, top + 8), head, font=fb, fill=(15, 15, 15)); words += head.split()
    d.line((x0, top, x0, top + rh * 15), fill=(30, 30, 30), width=2)
    d.line((x0 + 28, top + rh, x0 + 28, top + rh * 15), fill=(30, 30, 30), width=1)
    for i, r in enumerate(rows):
        y = top + rh * (i + 1)
        d.line((x0, y, x1, y), fill=(60, 60, 60), width=1)
        d.text((x0 + 40, y + 9), r, font=f, fill=(25, 25, 25)); words += r.split()
        if i % 4 == 1: d.line((x0 + 8, y + 10, x0 + 20, y + 24), fill=(0, 0, 0), width=2); d.line((x0 + 20, y + 10, x0 + 8, y + 24), fill=(0, 0, 0), width=2)
im.save(sys.argv[1]); open(sys.argv[1] + '.txt', 'w').write('\n'.join(words))
