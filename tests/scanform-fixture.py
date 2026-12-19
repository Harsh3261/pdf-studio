# A made-up form as a scan app saves it: a picture of the page, and over it the invisible words one by one, each a hair higher or lower than the
# last. Two fonts, bold and slanted words, labels set to the right, a black band, letters in boxes, check boxes. python3 scanform-fixture.py out.pdf
import sys, os, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from reportlab.pdfgen import canvas
F = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts', ''); random.seed(5); K = 300 / 72; W, H = 612, 776
import glob
def font(n, s): return ImageFont.truetype(F + n + '.ttf', round(s * K))
SR, SB, SI = 'LiberationSans-Regular', 'LiberationSans-Bold', 'LiberationSans-Italic'
im = Image.new('RGB', (round(W * K), round(H * K)), (252, 252, 251)); g = ImageDraw.Draw(im); words = []
def put(x, y, parts, fill=(22, 22, 24), end=None):  # parts: [(font, size, text)]; y: base line from the bottom, points
    if end is not None: x = end - sum(g.textlength(t, font=font(f, s)) for f, s, t in parts) / K
    for f, s, t in parts:
        fo = font(f, s); g.text((x * K, (H - y) * K), t, font=fo, fill=fill, anchor='ls'); u = x
        for w in t.split(' '):
            ww = g.textlength(w, font=fo) / K
            if w: words.append((u, y + random.uniform(-0.45, 0.45), s * random.choice((1, 1, 1.05)), w, ww))
            u += ww + g.textlength(' ', font=fo) / K
        x += g.textlength(t, font=fo) / K
put(60, 730, [(SB, 13, 'Notice about the (Tenant) Workshop (TWB)')])
g.rectangle([50 * K, 70 * K, 560 * K, 100 * K], fill=(14, 14, 16)); put(64, 776 - 89, [(SB, 13, 'This is a plain notice that could lead to you being moved to another bench.')], fill=(250, 250, 250))
for y, a in ((650, 'Tenant is'), (638, 'entitled to'), (626, 'another bench')): put(0, y, [(SB, 10.5, a)], end=122)
put(140, 650, [(SR, 10.5, 'The shop must give you a new key, and at least '), (SB, 10.5, '10 days'), (SR, 10.5, ' to move your tools.')])
put(140, 638, [(SR, 10.5, 'You must use the Tenant Form N9 '), (SI, 10.5, "Tenant's Notice to Leave the Bench"), (SR, 10.5, ' for it.')])
put(140, 626, [(SR, 10.5, 'For more information about this notice or your key, you can call the desk.')])
for i, t in enumerate(('My own bench', 'A shared bench')): g.rectangle([60 * K, (H - 590 + i * 20 - 9) * K, 70 * K, (H - 590 + i * 20 + 1) * K], outline=(40, 40, 44), width=3); put(78, 590 - i * 20, [(SB, 10.5, t)])
def boxes(x, y, n, text, p=13.6, h=18.5, seen=True):
    for i in range(n + 1): g.line([(x + i * p) * K, (H - y - h) * K, (x + i * p) * K, (H - y) * K], fill=(38, 38, 46), width=4)
    for q in (y, y + h): g.line([x * K, (H - q) * K, (x + n * p) * K, (H - q) * K], fill=(38, 38, 46), width=4)
    for i, c in enumerate(text): g.text(((x + (i + .5) * p) * K, (H - y - 5.6) * K), c, font=font(SR, 11), fill=(26, 26, 30), anchor='ms')
    if seen: words.append((x, y + 5, 24, 'I' + 'I'.join(text) + 'I', len(text) * p))
put(60, 528, [(SR, 8.5, 'First name')]); boxes(60, 505, 30, 'Martina')
put(60, 490, [(SR, 8.5, 'Phone number')]); boxes(60, 467, 13, '(555)010-4477', seen=False)
put(60, 430, [(SR, 10.5, 'The last line of the form, which must stay where it is.')])
im = im.rotate(0.12, resample=Image.BICUBIC, fillcolor=(252, 252, 251)).filter(ImageFilter.GaussianBlur(0.8)); n = Image.effect_noise(im.size, 7).convert('L'); im = Image.merge('RGB', [Image.composite(c, c.point(lambda v: max(0, v - 5)), n.point(lambda v: 255 if v > 124 else 0)) for c in im.split()])
im.save('/tmp/scanform.jpg', quality=88); c = canvas.Canvas(sys.argv[1], pagesize=(W, H)); c.drawImage('/tmp/scanform.jpg', 0, 0, W, H)
for x, y, s, w, ww in words:
    t = c.beginText(); t.setTextRenderMode(3); t.setFont('Helvetica', s); t.setHorizScale(100 * ww / max(0.1, c.stringWidth(w, 'Helvetica', s))); t.setTextOrigin(x, y); t.textLine(w); c.drawText(t)
c.save()
