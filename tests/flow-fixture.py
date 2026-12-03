# Fixture for tests/flow.mjs: a work instruction page (python3 flow-fixture.py OUT.pdf)
import sys
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_JUSTIFY, TA_LEFT
from reportlab.lib import colors
H = ParagraphStyle('h', fontName='Helvetica-Bold', fontSize=15, leading=19, spaceAfter=8)
B = ParagraphStyle('b', fontName='Helvetica', fontSize=11, leading=14.5, spaceAfter=9, alignment=TA_LEFT)
J = ParagraphStyle('j', fontName='Times-Roman', fontSize=11.5, leading=15, spaceAfter=9, alignment=TA_JUSTIFY, firstLineIndent=18)
def footer(c, d):
    c.setFont('Helvetica', 8); c.drawString(72, 30, 'WI-104 Rev C   Page 1 of 1')
doc = SimpleDocTemplate(sys.argv[1], pagesize=letter, leftMargin=72, rightMargin=72, topMargin=60, bottomMargin=60, title='Flow fixture')
story = [Paragraph('Bore Inspection Procedure', H),
  Paragraph('Measure the bore diameter at three depths with the calibrated bore gauge. Record each reading on the inspection sheet together with the gauge number and the operator initials before releasing the part to assembly.', B),
  Paragraph('Parts that read outside the drawing limits are held in the quarantine area and tagged red. The quality engineer reviews every held part within one shift and decides the disposition: rework, use as is with a deviation, or scrap. Nothing leaves quarantine without a signed disposition record.', J),
  Paragraph('Clean the gauge after use and return it to the crib.', B),
  Spacer(1, 6),
  Table([['Step', 'Check', 'Limit'], ['1', 'Bore', '25.000 / 25.021'], ['2', 'Depth', '40.0 +/- 0.1']], colWidths=[60, 150, 150], style=TableStyle([('GRID', (0, 0), (-1, -1), 0.6, colors.black), ('FONT', (0, 0), (-1, -1), 'Helvetica', 10)])),
  Spacer(1, 10),
  Paragraph('Questions go to the quality office.', B),
  Paragraph('Wear <b>safety glasses</b> at the gauge bench at all times while the parts are being handled and measured by the operator.', B)]
doc.build(story, onFirstPage=footer)
