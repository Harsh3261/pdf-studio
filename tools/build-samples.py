# The sample files of "Try a sample" (samples/). Run from the repository: python3 tools/build-samples.py (reportlab, python-docx)
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor as C
from docx import Document
from docx.shared import Pt, RGBColor
INK, BLUE, RED, GREEN, HEAD = map(C, ('#222222', '#1f4fbf', '#b3261e', '#1a7a4a', '#1d3fd0'))
T = ['Sample document', 'Colours and styles', 'A small table', 'Two lists', 'The last page']
c = canvas.Canvas('samples/sample-text.pdf', pagesize=(612, 792), invariant=1); c.setTitle('PDF Studio sample'); c.setAuthor('PDF Studio')
for i, t in enumerate(T):
    c.bookmarkPage(f'p{i}'); c.addOutlineEntry(t, f'p{i}')
    c.setFillColor(HEAD); c.rect(0, 772, 612, 20, stroke=0, fill=1); c.setFont('Helvetica-Bold', 24); c.drawString(72, 700, t); c.setFillColor(INK); c.setFont('Helvetica', 12)
    if i == 0:
        for k, s in enumerate(['This file is part of PDF Studio. Change anything you like: it is only a copy.', 'Choose Edit, then Edit text, and tap a line to retype it.', 'Go to the last page for the summary.']): c.drawString(72, 660 - 24 * k, s)
    if i == 1:
        for k, (s, col, f) in enumerate([('Blue text in Times', BLUE, 'Times-Roman'), ('Red bold text in Helvetica', RED, 'Helvetica-Bold'), ('Green slanted text', GREEN, 'Helvetica-Oblique'), ('Text in Courier', INK, 'Courier')]): c.setFillColor(col); c.setFont(f, 14); c.drawString(72, 660 - 30 * k, s)
    if i == 2:
        c.setLineWidth(.6)
        for r, row in enumerate([('Part', 'Quantity', 'Price'), ('Bracket', '12', '4.50'), ('Spacer', '40', '0.85'), ('Cover', '3', '18.20')]):
            for k, s in enumerate(row): c.setFont('Helvetica-Bold' if not r else 'Helvetica', 12); c.rect(72 + 140 * k, 640 - 24 * r, 140, 24, fill=0); c.drawString(80 + 140 * k, 648 - 24 * r, s)
    if i == 3:
        for k, s in enumerate(['\u2022 First point', '\u2022 Second point', '\u2022 Third point', '1. Open a file', '2. Make a change', '3. Save it']): c.drawString(72, 660 - 22 * k - (14 if k > 2 else 0), s)
    if i == 4: c.drawString(72, 660, 'Summary: this is page five, the end of the sample.')
    c.setFont('Helvetica', 9); c.drawCentredString(306, 40, f'Page {i + 1} of 5'); c.showPage()
c.save()
c = canvas.Canvas('samples/sample-form.pdf', pagesize=(612, 792), invariant=1); c.setTitle('PDF Studio sample form'); f = c.acroForm
c.setFillColor(HEAD); c.setFont('Helvetica-Bold', 22); c.drawString(72, 710, 'Sample form'); c.setFillColor(INK); c.setFont('Helvetica', 12)
for k, (l, n) in enumerate([('Name', 'name'), ('Company', 'company'), ('Date', 'date')]): c.drawString(72, 660 - 40 * k, l); f.textfield(name=n, tooltip=l, x=170, y=652 - 40 * k, width=300, height=24, borderWidth=1, fontSize=12, forceBorder=True)
c.drawString(72, 540, 'Delivery'); f.choice(name='delivery', tooltip='Delivery', value='Standard', options=['Standard', 'Express', 'Pick-up'], x=170, y=532, width=160, height=24, borderWidth=1, fontSize=12, forceBorder=True)
for k, (l, n) in enumerate([('I have read the terms', 'terms'), ('Send me a copy', 'copy')]): f.checkbox(name=n, tooltip=l, x=72, y=488 - 30 * k, size=16, borderWidth=1); c.setFillColor(INK); c.drawString(98, 491 - 30 * k, l)
c.drawString(72, 410, 'Notes'); f.textfield(name='notes', tooltip='Notes', x=170, y=340, width=370, height=84, borderWidth=1, fontSize=12, fieldFlags='multiline', forceBorder=True); c.save()
d = Document(); d.core_properties.author = 'PDF Studio'; d.core_properties.title = 'PDF Studio sample'; d.add_heading('Sample Word file', 0)
p = d.add_paragraph('This file opens in PDF Studio as a PDF. It has '); p.add_run('bold').bold = True; p.add_run(', '); p.add_run('italic').italic = True; p.add_run(' and '); r = p.add_run('coloured'); r.font.color.rgb = RGBColor(0x1f, 0x4f, 0xbf); p.add_run(' words.')
d.add_heading('A list', 1); [d.add_paragraph(s, style='List Bullet') for s in ('First point', 'Second point', 'Third point')]
d.add_heading('A table', 1); t = d.add_table(rows=0, cols=3); t.style = 'Table Grid'
for row in (('Part', 'Quantity', 'Price'), ('Bracket', '12', '4.50'), ('Spacer', '40', '0.85')):
    for cell, s in zip(t.add_row().cells, row): cell.text = s
d.save('samples/sample-word.docx')
