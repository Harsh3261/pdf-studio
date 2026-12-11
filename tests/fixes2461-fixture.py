# Fixture for tests/fixes2461.mjs (python3 fixes2461-fixture.py OUT.pdf): two justified columns 22 pt apart whose lines share
# baselines, a paragraph in each.
import sys
from reportlab.pdfgen import canvas
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792)); c.setFont('Times-Roman', 10)
L = ['The left column keeps its own paragraph of text that runs down', 'the page beside the other one, line for line on the same', 'baselines, with only a narrow gutter between the two of them', 'so a reader can follow either column without trouble at all.']
R = ['Right column paragraph opens here and it also runs for a', 'few lines, each set on the same baseline as the line to its', 'left across the gutter, which is only ten points wide on this', 'page, and it ends with this short closing line.']
from reportlab.pdfbase.pdfmetrics import stringWidth
def line(x, y, s, w, last):  # justified like a typeset column (word spacing), the last line left as it is
    t = c.beginText(x, y); t.setFont('Times-Roman', 10)
    if not last: t.setWordSpace((w - stringWidth(s, 'Times-Roman', 10)) / max(1, s.count(' ')))
    t.textLine(s); c.drawText(t)
for k in range(4):
    line(54, 600 - 12 * k, L[k], 264, k == 3); line(340, 600 - 12 * k, R[k], 264, k == 3)
c.save()
