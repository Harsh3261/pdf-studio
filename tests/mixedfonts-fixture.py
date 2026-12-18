# lines and a paragraph that mix fonts, sizes and colours, as a real PDF does. python3 mixedfonts-fixture.py out.pdf
import sys, os
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
F = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'fonts', '')
for n, f in (('S', 'LiberationSans-Regular'), ('B', 'LiberationSans-Bold'), ('R', 'LiberationSerif-Regular'), ('M', 'LiberationMono-Regular'), ('RI', 'LiberationSerif-Italic')): pdfmetrics.registerFont(TTFont(n, F + f + '.ttf'))
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792)); K = (0.07, 0.07, 0.07); RED = (0.8, 0.1, 0.1)
def line(y, parts, x=72):
    for f, s, col, t in parts: c.setFont(f, s); c.setFillColorRGB(*col); c.drawString(x, y, t); x += c.stringWidth(t, f, s)
line(752, [('S', 12, K, 'A full plain line that only sets how wide this column of the page is for the lines below it.')])
line(700, [('S', 12, K, 'Part number '), ('M', 12, K, 'HD-4417-B'), ('S', 12, K, ' must be '), ('B', 12, RED, 'inspected'), ('S', 12, K, ' before use.')])
line(660, [('R', 16, K, 'Section 4'), ('S', 12, K, ' Torque limits '), ('RI', 12, K, 'see drawing')])
line(620, [('S', 12, K, 'A plain line in one font only, nothing to keep apart here.')])
P = [[('S', 11, K, 'The seal kit '), ('M', 11, K, 'SK-90210'), ('S', 11, K, ' is fitted to every cylinder that leaves the')],
     [('S', 11, K, 'assembly cell, and its lot number is written on the '), ('RI', 11, K, 'traveller'), ('S', 11, K, ' by the')],
     [('S', 11, K, 'operator. Kits without a label are '), ('B', 11, K, 'returned'), ('S', 11, K, ' to the crib the same day.')]]
for i, l in enumerate(P): line(560 - i * 16, l)
line(480, [('S', 12, K, 'The line under the paragraph.')])
for i, l in enumerate(P): line(96 - i * 16, l)
c.showPage(); line(720, [('S', 12, K, 'Second page.')]); c.save()
