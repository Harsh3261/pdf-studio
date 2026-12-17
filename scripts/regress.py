#!/usr/bin/env python3
"""Permanent real-file end-to-end regression suite for PDF Studio.
Runs against real Parker (71 pp) and FARO (202 pp) manuals plus structured Word & dense book cascade tests.
"""
import threading, http.server, socketserver, base64, zipfile, io, os, json, tempfile
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VER = json.load(open(os.path.join(ROOT, 'version.json')))['version']
PARKER = '/tmp/real_tests/parker.pdf'
FARO = '/tmp/real_tests/faro.pdf'
TMP = tempfile.mkdtemp(prefix='pdfstudio_reg_')

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw): super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass

srv = socketserver.TCPServer(('127.0.0.1', 0), H)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()

results = {}
js_errors = []

def attach_err(pg, tag):
    pg.on('pageerror', lambda e: js_errors.append(f'[{tag}] {e}'))

with sync_playwright() as p:
    br = p.chromium.launch()

    # 1. Merge tile on Start screen
    pg_m = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg_m, 'merge')
    pg_m.goto(f'http://127.0.0.1:{port}/')
    pg_m.locator('button:has-text("Merge")').first.click()
    pg_m.wait_for_selector('#sheet:not([hidden])', timeout=5000)
    m_title = pg_m.locator('#sheetTitle').inner_text()
    results['merge_tile'] = ('Merge' in m_title, m_title)
    pg_m.close()

    # 2. FARO 202pp: Find & Replace + p.3 grow -> save -> reopen -> shrink -> save -> reopen (footer & orphan gap)
    pg1 = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg1, 'faro1')
    pg1.goto(f'http://127.0.0.1:{port}/')
    pg1.locator('#fileOpen').set_input_files(FARO)
    pg1.wait_for_function('() => window.__pdfstudio?.S?.pages?.length === 202', timeout=30000)
    pg1.wait_for_timeout(400)

    fr = pg1.evaluate("""async () => {
      const { S, state } = window.__pdfstudio;
      let hits = 0, pages = 0;
      for (const e of S.pages) {
        const ls = await state.textLines(e);
        let ph = 0;
        for (const l of ls) { const m = l.str.match(/Quantum/gi); if (m) ph += m.length; }
        if (ph) { hits += ph; pages++; }
      }
      return { hits, pages };
    }""")
    results['find_replace_faro'] = (fr['pages'] == 168 and fr['hits'] == 652, f"{fr['hits']} hits / {fr['pages']} pages")

    pg1.evaluate("() => { window.__pdfstudio.viewer.scrollToPage(2); window.__pdfstudio.setTool('edittext'); }")
    pg1.wait_for_function("() => { const { S, viewer } = window.__pdfstudio; const pv = viewer.viewFor(S.pages[2].key); return pv && pv.el.querySelectorAll('.tbox').length > 5; }", timeout=15000)
    pt = pg1.evaluate("""async () => {
      const { S, viewer, Flow } = window.__pdfstudio;
      const e3 = S.pages[2], pv = viewer.viewFor(e3.key);
      const c3 = await Flow.pageCtx(e3);
      const L = c3.lines.find(l => l.str.includes('MAKES NO WARRANTY'));
      const r = pv.vpRect(L.rect), box = pv.el.getBoundingClientRect();
      return { x: box.left + (r[0] + r[2]) / 2, y: box.top + (r[1] + r[3]) / 2 };
    }""")
    pg1.mouse.click(pt['x'], pt['y'])
    pg1.wait_for_selector('textarea.inl-ed, [contenteditable="true"]', timeout=10000)
    orig_txt = pg1.evaluate("""() => {
      const ed = document.querySelector('textarea.inl-ed, [contenteditable="true"]');
      const orig = ed.tagName === 'TEXTAREA' ? ed.value : ed.innerText;
      const extra = ' ' + Array.from({length: 14}, (_, i) => 'ADDITIONAL WARRANTY CLAUSE SENTENCE NUMBER ' + (i+1) + ' FOR REAL REFLOW VERIFICATION.').join(' ');
      if (ed.tagName === 'TEXTAREA') { ed.value = orig + extra; ed.dispatchEvent(new Event('input', { bubbles: true })); }
      else { ed.innerText = orig + extra; ed.dispatchEvent(new Event('input', { bubbles: true })); }
      return orig;
    }""")
    pg1.keyboard.press('Escape')
    pg1.wait_for_timeout(500)
    g1 = pg1.evaluate("""async () => {
      const { S, Flow, save } = window.__pdfstudio;
      await Flow.settled();
      const carriedN = S.pages[3].objs.filter(x => x.carried).length;
      const out = await save.buildPdf(); const bytes = out?.bytes || out;
      let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { carriedN, b64: btoa(bin) };
    }""")
    faro_grown = os.path.join(TMP, 'faro_grown.pdf')
    open(faro_grown, 'wb').write(base64.b64decode(g1['b64']))

    pg2 = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg2, 'faro2')
    pg2.goto(f'http://127.0.0.1:{port}/')
    pg2.locator('#fileOpen').set_input_files(faro_grown)
    pg2.wait_for_function('() => window.__pdfstudio?.S?.pages?.length === 202', timeout=30000)
    pg2.wait_for_timeout(500)
    pg2.evaluate("() => { window.__pdfstudio.viewer.scrollToPage(2); window.__pdfstudio.setTool('edittext'); }")
    pg2.wait_for_function("() => { const { S, viewer } = window.__pdfstudio; const pv = viewer.viewFor(S.pages[2].key); return pv && pv.el.querySelectorAll('.tbox').length > 5; }", timeout=15000)
    ri = pg2.evaluate("""async () => {
      const { S, viewer, Flow } = window.__pdfstudio;
      const e3 = S.pages[2], pv = viewer.viewFor(e3.key);
      const c3 = await Flow.pageCtx(e3);
      const L = c3.lines.find(l => l.str.includes('MAKES NO WARRANTY'));
      const r = pv.vpRect(L.rect), box = pv.el.getBoundingClientRect();
      return { floor: +c3.floor.toFixed(1), pt: { x: box.left + (r[0] + r[2]) / 2, y: box.top + (r[1] + r[3]) / 2 } };
    }""")
    pg2.mouse.click(ri['pt']['x'], ri['pt']['y'])
    pg2.wait_for_selector('textarea.inl-ed, [contenteditable="true"]', timeout=10000)
    pg2.evaluate("""(orig) => {
      const ed = document.querySelector('textarea.inl-ed, [contenteditable="true"]');
      if (ed.tagName === 'TEXTAREA') { ed.value = orig; ed.dispatchEvent(new Event('input', { bubbles: true })); }
      else { ed.innerText = orig; ed.dispatchEvent(new Event('input', { bubbles: true })); }
    }""", orig_txt)
    pg2.keyboard.press('Escape')
    pg2.wait_for_timeout(600)
    s1 = pg2.evaluate("""async () => {
      const { S, Flow, save } = window.__pdfstudio;
      await Flow.settled();
      const pulledN = S.pages[2].objs.filter(x => x.pulledBack).length;
      const out = await save.buildPdf(); const bytes = out?.bytes || out;
      let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { pulledN, b64: btoa(bin) };
    }""")
    faro_shrunk = os.path.join(TMP, 'faro_shrunk.pdf')
    open(faro_shrunk, 'wb').write(base64.b64decode(s1['b64']))

    pg3 = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg3, 'faro3')
    pg3.goto(f'http://127.0.0.1:{port}/')
    pg3.locator('#fileOpen').set_input_files(faro_shrunk)
    pg3.wait_for_function('() => window.__pdfstudio?.S?.pages?.length === 202', timeout=30000)
    ff = pg3.evaluate("""async () => {
      const { S, Flow } = window.__pdfstudio;
      const c3 = await Flow.pageCtx(S.pages[2]), c4 = await Flow.pageCtx(S.pages[3]);
      const lines3 = c3.lines.slice().sort((a, b) => b.y - a.y);
      const footerTop = Math.max(...lines3.filter(l => l.str.includes('Internal Control') || l.str.includes('knowledge.faro')).map(l => l.rect[3]));
      const tm = lines3.filter(l => l.str.includes('registered trademark') || l.str.includes('Wi-Fi') || l.str.includes('Intel'));
      const minTmY = tm.length ? Math.min(...tm.map(l => l.rect[1])) : 0;
      const p4Dup = c4.lines.filter(l => l.str.includes('registered trademark') || l.str.includes('Wi-Fi')).length;
      return { footerTop: +footerTop.toFixed(1), minTmY: +minTmY.toFixed(1), p4Dup };
    }""")
    results['faro_footer_shrink'] = (ri['floor'] >= 144.0 and s1['pulledN'] == g1['carriedN'] and ff['minTmY'] > ff['footerTop'] + 5 and ff['p4Dup'] == 0,
        f"reopenFloor={ri['floor']} carried={g1['carriedN']} pulled={s1['pulledN']} minTmY={ff['minTmY']}>{ff['footerTop']} p4Dup={ff['p4Dup']}")
    pg1.close(); pg2.close(); pg3.close()

    # 3. Book cascade (grow -> save -> reopen -> shrink -> save -> reopen) with wide-margin running footers
    pg_bk = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg_bk, 'book1')
    pg_bk.goto(f'http://127.0.0.1:{port}/')
    pg_bk.evaluate(f"""async () => {{
      const {{ PL }} = await import('./js/lib.js?v={VER}');
      const doc = await PL.PDFDocument.create();
      const font = await doc.embedFont(PL.StandardFonts.TimesRoman);
      const footers = ['36  FREE CULTURE', 'CREATIVITY 37', '38  FREE CULTURE'];
      for (let pi = 0; pi < 3; pi++) {{
        const pg = doc.addPage([612, 792]);
        let y = 710;
        for (let li = 0; li < 38; li++) {{
          pg.drawText(`Page ${{pi+1}} line ${{li+1}}: Dense book body text filling the column down toward the footer margin.`, {{ x: 72, y, size: 11, font }});
          y -= 14.5;
        }}
        pg.drawText(footers[pi], {{ x: 250, y: 100, size: 10, font }});
      }}
      const bytes = await doc.save();
      await window.__pdfstudio.openFiles([new File([bytes], 'book.pdf', {{ type: 'application/pdf' }})]);
    }}""")
    pg_bk.wait_for_timeout(500)
    pg_bk.evaluate("() => { window.__pdfstudio.setTool('edittext'); }")
    pg_bk.wait_for_function("() => { const { S, viewer } = window.__pdfstudio; const pv = viewer.viewFor(S.pages[0].key); return pv && pv.el.querySelectorAll('.tbox').length > 5; }", timeout=10000)
    bpt = pg_bk.evaluate("""async () => {
      const { S, viewer, Flow } = window.__pdfstudio;
      const e0 = S.pages[0], pv = viewer.viewFor(e0.key);
      const c0 = await Flow.pageCtx(e0);
      const L = c0.lines.find(l => l.str.includes('Page 1 line 1:'));
      const r = pv.vpRect(L.rect), box = pv.el.getBoundingClientRect();
      return { x: box.left + (r[0] + r[2]) / 2, y: box.top + (r[1] + r[3]) / 2 };
    }""")
    pg_bk.mouse.click(bpt['x'], bpt['y'])
    pg_bk.wait_for_selector('textarea.inl-ed, [contenteditable="true"]', timeout=8000)
    bk_orig = pg_bk.evaluate("""() => {
      const ed = document.querySelector('textarea.inl-ed, [contenteditable="true"]');
      const orig = ed.tagName === 'TEXTAREA' ? ed.value : ed.innerText;
      const extra = ' ' + Array.from({length: 12}, (_, i) => 'Extra book cascade sentence ' + (i+1) + ' pushing lines cleanly past the running footer.').join(' ');
      if (ed.tagName === 'TEXTAREA') { ed.value = orig + extra; ed.dispatchEvent(new Event('input', { bubbles: true })); }
      else { ed.innerText = orig + extra; ed.dispatchEvent(new Event('input', { bubbles: true })); }
      return orig;
    }""")
    pg_bk.keyboard.press('Escape')
    pg_bk.wait_for_timeout(700)
    bk1 = pg_bk.evaluate("""async () => {
      const { S, Flow, save } = window.__pdfstudio;
      await Flow.settled();
      const c0 = await Flow.pageCtx(S.pages[0]), c1 = await Flow.pageCtx(S.pages[1]);
      const out = await save.buildPdf(); const bytes = out?.bytes || out;
      let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return {
        floor0: +c0.floor.toFixed(1), floor1: +c1.floor.toFixed(1),
        p1Over: S.pages[0].flowOver || 0, p2Over: S.pages[1].flowOver || 0,
        p2Carried: S.pages[1].objs.filter(x => x.carried).length,
        p3Carried: S.pages[2].objs.filter(x => x.carried).length,
        b64: btoa(bin)
      };
    }""")
    bk_grown = os.path.join(TMP, 'book_grown.pdf')
    open(bk_grown, 'wb').write(base64.b64decode(bk1['b64']))
    pg_bk.close()

    # Reopen grown book & shrink back, verify p.2 pulledCover strips all carried lines cleanly
    pg_bk2 = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg_bk2, 'book2')
    pg_bk2.goto(f'http://127.0.0.1:{port}/')
    pg_bk2.locator('#fileOpen').set_input_files(bk_grown)
    pg_bk2.wait_for_function('() => window.__pdfstudio?.S?.pages?.length === 3', timeout=15000)
    pg_bk2.wait_for_timeout(400)
    pg_bk2.evaluate("() => { window.__pdfstudio.setTool('edittext'); }")
    pg_bk2.wait_for_function("() => { const { S, viewer } = window.__pdfstudio; const pv = viewer.viewFor(S.pages[0].key); return pv && pv.el.querySelectorAll('.tbox').length > 5; }", timeout=10000)
    bpt2 = pg_bk2.evaluate("""async () => {
      const { S, viewer, Flow } = window.__pdfstudio;
      const e0 = S.pages[0], pv = viewer.viewFor(e0.key);
      const c0 = await Flow.pageCtx(e0);
      const L = c0.lines.find(l => l.str.includes('Page 1 line 1:'));
      const r = pv.vpRect(L.rect), box = pv.el.getBoundingClientRect();
      return { x: box.left + (r[0] + r[2]) / 2, y: box.top + (r[1] + r[3]) / 2 };
    }""")
    pg_bk2.mouse.click(bpt2['x'], bpt2['y'])
    pg_bk2.wait_for_selector('textarea.inl-ed, [contenteditable="true"]', timeout=8000)
    pg_bk2.evaluate("""(orig) => {
      const ed = document.querySelector('textarea.inl-ed, [contenteditable="true"]');
      if (ed.tagName === 'TEXTAREA') { ed.value = orig; ed.dispatchEvent(new Event('input', { bubbles: true })); }
      else { ed.innerText = orig; ed.dispatchEvent(new Event('input', { bubbles: true })); }
    }""", bk_orig)
    pg_bk2.keyboard.press('Escape')
    pg_bk2.wait_for_timeout(700)
    bk2 = pg_bk2.evaluate("""async () => {
      const { S, Flow } = window.__pdfstudio;
      await Flow.settled();
      const pc = S.pages[1].objs.find(o => o.pulledCover);
      return { pulledCount: S.pages[0].objs.filter(o => o.pulledBack).length, coverLineIds: pc?.lineIds?.length || 0, p2Over: S.pages[1].flowOver || 0 };
    }""")
    bk_ok = (bk1['floor0'] > 105 and bk1['floor1'] > 105 and bk1['p1Over'] == 0 and bk1['p2Over'] == 0 and bk1['p2Carried'] > 0 and bk1['p3Carried'] > 0 and bk2['pulledCount'] > 0 and bk2['coverLineIds'] > 0 and bk2['p2Over'] == 0)
    results['book_cascade_shrink'] = (bk_ok, f"grow=({bk1['p1Over']},{bk1['p2Over']},{bk1['p2Carried']},{bk1['p3Carried']}) shrink={bk2}")
    pg_bk2.close()

    # 4. Word structure test (Headings, Nested Bullets, Numbered List, Underline, Bold/Italic, Table)
    pg_w = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg_w, 'word_struct')
    pg_w.goto(f'http://127.0.0.1:{port}/')
    w_b64 = pg_w.evaluate(f"""async () => {{
      const {{ PL }} = await import('./js/lib.js?v={VER}');
      const {{ pdfToDocx }} = await import('./js/word.js?v={VER}');
      const doc = await PL.PDFDocument.create();
      const pg = doc.addPage([612, 792]);
      const helv = await doc.embedFont(PL.StandardFonts.Helvetica);
      const bold = await doc.embedFont(PL.StandardFonts.HelveticaBold);
      const ital = await doc.embedFont(PL.StandardFonts.HelveticaOblique);
      pg.drawText('Main Document Title', {{ x: 72, y: 720, size: 20, font: bold }});
      pg.drawText('Section One Overview', {{ x: 72, y: 690, size: 14, font: bold }});
      pg.drawText('Body with ', {{ x: 72, y: 664, size: 11, font: helv }});
      pg.drawText('bold', {{ x: 122, y: 664, size: 11, font: bold }});
      pg.drawText(' and ', {{ x: 148, y: 664, size: 11, font: helv }});
      pg.drawText('italic', {{ x: 174, y: 664, size: 11, font: ital }});
      pg.drawText(' and ', {{ x: 202, y: 664, size: 11, font: helv }});
      pg.drawText('underlined', {{ x: 228, y: 664, size: 11, font: helv }});
      pg.drawLine({{ start: {{ x: 228, y: 662.5 }}, end: {{ x: 282, y: 662.5 }}, thickness: 0.7 }});
      pg.drawText('• Top bullet one', {{ x: 72, y: 636, size: 11, font: helv }});
      pg.drawText('- Nested child bullet', {{ x: 96, y: 618, size: 11, font: helv }});
      pg.drawText('1. First numbered step', {{ x: 72, y: 590, size: 11, font: helv }});
      pg.drawText('2. Second numbered step', {{ x: 72, y: 572, size: 11, font: helv }});
      pg.drawText('Metric', {{ x: 78, y: 530, size: 11, font: bold }});
      pg.drawText('Value', {{ x: 250, y: 530, size: 11, font: bold }});
      pg.drawText('Pressure', {{ x: 78, y: 510, size: 11, font: helv }});
      pg.drawText('350 bar', {{ x: 250, y: 510, size: 11, font: helv }});
      for (const y of [545, 523, 503]) pg.drawLine({{ start: {{ x: 72, y }}, end: {{ x: 360, y }}, thickness: 0.6 }});
      for (const x of [72, 240, 360]) pg.drawLine({{ start: {{ x, y: 503 }}, end: {{ x, y: 545 }}, thickness: 0.6 }});
      pg.drawText('Visit Example', {{ x: 72, y: 470, size: 11, font: helv }});
      const linkAnn = doc.context.register(doc.context.obj({{
        Type: 'Annot', Subtype: 'Link', Rect: [70, 466, 150, 482], Border: [0, 0, 0],
        A: {{ Type: 'Action', S: 'URI', URI: PL.PDFString.of('https://example.com') }}
      }}));
      pg.node.set(PL.PDFName.of('Annots'), doc.context.obj([linkAnn]));
      const out = await pdfToDocx(await doc.save());
      const ab = new Uint8Array(await out.blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < ab.length; i += 8192) bin += String.fromCharCode(...ab.subarray(i, i + 8192));
      return btoa(bin);
    }}""")
    zf = zipfile.ZipFile(io.BytesIO(base64.b64decode(w_b64)))
    doc_xml = zf.read('word/document.xml').decode('utf-8')
    styles_xml = zf.read('word/styles.xml').decode('utf-8')
    rels_xml = zf.read('word/_rels/document.xml.rels').decode('utf-8')
    wc = {
        'num_xml': 'word/numbering.xml' in zf.namelist(),
        'h1': 'w:pStyle w:val="Heading1"' in doc_xml and 'w:styleId="Heading1"' in styles_xml,
        'h2': 'w:pStyle w:val="Heading2"' in doc_xml and 'w:styleId="Heading2"' in styles_xml,
        'bullet': '<w:numId w:val="1"/>' in doc_xml and '• Top bullet' not in doc_xml,
        'ilvl1': '<w:ilvl w:val="1"/>' in doc_xml,
        'number': '<w:numId w:val="2"/>' in doc_xml and '1. First numbered' not in doc_xml,
        'underline': '<w:u w:val="single"/>' in doc_xml,
        'table_hdr': '<w:tbl>' in doc_xml and '<w:tblHeader/>' in doc_xml and 'w:fill="F2F2F2"' in doc_xml,
        'hyperlink': '<w:hyperlink r:id="rIdLink1">' in doc_xml and 'Target="https://example.com' in rels_xml,
    }
    results['word_structure'] = (all(wc.values()), str(wc))
    pg_w.close()

    # 5. Parker 71pp: Multi-select discoverability + Excel 3,794 + Word 71pp Letter + Link 4-way
    pg_p = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg_p, 'parker1')
    pg_p.goto(f'http://127.0.0.1:{port}/')
    pg_p.locator('#fileOpen').set_input_files(PARKER)
    pg_p.wait_for_function('() => window.__pdfstudio?.S?.pages?.length === 71', timeout=30000)
    pg_p.wait_for_timeout(400)

    pg_p.locator('#tabs button:has-text("Edit")').click()
    pg_p.wait_for_timeout(250)
    ms0 = pg_p.evaluate("""() => ({
      mt: !!document.querySelector('#propbar [data-act="multi-toggle"]'),
      sa: !!document.querySelector('#propbar [data-act="select-all-objs"]')
    })""")
    pg_p.click('#propbar [data-act="multi-toggle"]')
    pg_p.wait_for_timeout(150)
    al_n = pg_p.evaluate("() => document.querySelectorAll('#propbar [data-align]').length")
    pg_p.click('#propbar [data-act="multi-done"]')
    # Marquee drag-box multi-select & Align Left on Parker p.1
    m_pts = pg_p.evaluate("""() => {
      const { S, viewer, state } = window.__pdfstudio;
      const e0 = S.pages[0], pv = viewer.viewFor(e0.key);
      e0.objs.push(
        { id: 'mq1', type: 'shape', sub: 'rect', rect: [80, 620, 140, 660], color: '#e5383b', width: 2, opacity: 1 },
        { id: 'mq2', type: 'shape', sub: 'rect', rect: [130, 560, 190, 600], color: '#1f6bff', width: 2, opacity: 1 }
      );
      state.emit('objs', e0.key);
      const r = pv.vpRect([60, 540, 210, 680]), box = pv.el.getBoundingClientRect();
      return { x0: box.left + Math.min(r[0], r[2]), y0: box.top + Math.min(r[1], r[3]), x1: box.left + Math.max(r[0], r[2]), y1: box.top + Math.max(r[1], r[3]) };
    }""")
    pg_p.wait_for_timeout(150)
    pg_p.mouse.move(m_pts['x0'], m_pts['y0']); pg_p.mouse.down(); pg_p.mouse.move(m_pts['x1'], m_pts['y1'], steps=6); pg_p.mouse.up()
    pg_p.wait_for_timeout(200)
    mq_sel = pg_p.evaluate("() => ({ n: window.__pdfstudio.V.selIds?.size || 0, alignBtns: document.querySelectorAll('#propbar [data-align]').length })")
    pg_p.click('#propbar [data-align="left"]')
    pg_p.wait_for_timeout(150)
    mq_aligned = pg_p.evaluate("""() => {
      const e0 = window.__pdfstudio.S.pages[0];
      const a = e0.objs.find(o => o.id === 'mq1'), b = e0.objs.find(o => o.id === 'mq2');
      const ok = a && b && Math.abs(a.rect[0] - b.rect[0]) < 0.5;
      e0.objs = e0.objs.filter(o => o.id !== 'mq1' && o.id !== 'mq2');
      window.__pdfstudio.state.emit('objs', e0.key);
      return ok;
    }""")
    results['multi_select'] = (ms0['mt'] and ms0['sa'] and al_n == 6 and mq_sel['n'] == 2 and mq_sel['alignBtns'] == 6 and mq_aligned, f"{ms0} align={al_n} marquee={mq_sel} aligned={mq_aligned}")

    xl = pg_p.evaluate(f"async () => {{ const {{ pdfToXlsx }} = await import('./js/toexcel.js?v={VER}'); const o = await pdfToXlsx(window.__pdfstudio.S.sources[0].bytes, {{}}); return {{ nums: o.numbers, sheets: o.sheets }}; }}")
    results['parker_excel'] = (xl['nums'] == 3794, str(xl))

    pw = pg_p.evaluate(f"async () => {{ const {{ pdfToDocx }} = await import('./js/word.js?v={VER}'); const o = await pdfToDocx(window.__pdfstudio.S.sources[0].bytes, {{}}); return {{ pages: o.pages, pageSize: o.pageSize, tables: o.tables }}; }}")
    results['parker_word'] = (pw['pages'] == 71 and 'Letter' in pw['pageSize'], str(pw))

    san = pg_p.evaluate(f"""async () => {{
      const {{ PL }} = await import('./js/lib.js?v={VER}');
      const out = await window.__pdfstudio.save.buildPdf({{ sanitize: true }});
      const doc = await PL.PDFDocument.load(out.bytes, {{ updateMetadata: false }});
      return {{
        title: doc.getTitle() || '', author: doc.getAuthor() || '',
        creator: doc.getCreator() || '', producer: doc.getProducer() || '',
        hasXmp: !!doc.catalog.get(PL.PDFName.of('Metadata'))
      }};
    }}""")
    results['sanitize_pdf'] = (not san['title'] and not san['author'] and not san['creator'] and not san['producer'] and not san['hasXmp'], str(san))

    pg_p.evaluate("() => { window.__pdfstudio.viewer.scrollToPage(0); window.__pdfstudio.setTool('link'); }")
    pg_p.wait_for_timeout(400)
    hb = pg_p.evaluate("""async () => {
      const { S, viewer, Flow } = window.__pdfstudio;
      const e0 = S.pages[0], pv = viewer.viewFor(e0.key);
      const c0 = await Flow.pageCtx(e0);
      const L = c0.lines.find(l => l.str.includes('Bodies and Cavities'));
      const r = pv.vpRect(L.rect), box = pv.el.getBoundingClientRect();
      return { x0: box.left + r[0] + 4, y0: box.top + (r[1] + r[3]) / 2, x1: box.left + r[2] - 4, y1: box.top + (r[1] + r[3]) / 2, cx: box.left + (r[0] + r[2]) / 2, cy: box.top + (r[1] + r[3]) / 2 };
    }""")
    pg_p.mouse.move(hb['x0'], hb['y0']); pg_p.mouse.down(); pg_p.mouse.move(hb['x1'], hb['y1'], steps=6); pg_p.mouse.up()
    pg_p.wait_for_selector('#modal:not([hidden]) input', timeout=8000)
    pg_p.fill('#modal input', '5'); pg_p.keyboard.press('Enter'); pg_p.wait_for_timeout(400)
    pg_p.mouse.click(hb['cx'], hb['cy']); pg_p.wait_for_timeout(450)
    n1 = pg_p.evaluate("() => window.__pdfstudio.V.current + 1")
    pg_p.evaluate("() => { window.__pdfstudio.viewer.scrollToPage(0); window.__pdfstudio.setTool('hand'); }"); pg_p.wait_for_timeout(450)
    pg_p.mouse.click(hb['cx'], hb['cy']); pg_p.wait_for_timeout(450)
    n2 = pg_p.evaluate("() => window.__pdfstudio.V.current + 1")
    pb64 = pg_p.evaluate("""async () => { const out = await window.__pdfstudio.save.buildPdf(); const b = out?.bytes || out; let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); }""")
    p_saved = os.path.join(TMP, 'parker_link.pdf')
    open(p_saved, 'wb').write(base64.b64decode(pb64))

    pg_p2 = br.new_page(viewport={'width': 1280, 'height': 900})
    attach_err(pg_p2, 'parker2')
    pg_p2.goto(f'http://127.0.0.1:{port}/')
    pg_p2.locator('#fileOpen').set_input_files(p_saved)
    pg_p2.wait_for_function('() => window.__pdfstudio?.S?.pages?.length === 71', timeout=30000)
    pg_p2.wait_for_timeout(450)
    h2 = pg_p2.evaluate("""async () => {
      const { S, viewer, Flow } = window.__pdfstudio;
      const e0 = S.pages[0], pv = viewer.viewFor(e0.key);
      const c0 = await Flow.pageCtx(e0);
      const L = c0.lines.find(l => l.str.includes('Bodies and Cavities'));
      const r = pv.vpRect(L.rect), box = pv.el.getBoundingClientRect();
      return { cx: box.left + (r[0] + r[2]) / 2, cy: box.top + (r[1] + r[3]) / 2, p1Links: pv.el.querySelectorAll('.forms a.fw.lnk').length };
    }""")
    pg_p2.mouse.click(h2['cx'], h2['cy']); pg_p2.wait_for_timeout(450)
    n3 = pg_p2.evaluate("() => window.__pdfstudio.V.current + 1")
    pg_p2.evaluate("() => { window.__pdfstudio.viewer.scrollToPage(0); window.__pdfstudio.setTool('select'); }"); pg_p2.wait_for_timeout(450)
    h2s = pg_p2.evaluate("""async () => {
      const { S, viewer, Flow } = window.__pdfstudio;
      const e0 = S.pages[0], pv = viewer.viewFor(e0.key);
      const c0 = await Flow.pageCtx(e0);
      const L = c0.lines.find(l => l.str.includes('Bodies and Cavities'));
      const r = pv.vpRect(L.rect), box = pv.el.getBoundingClientRect();
      return { cx: box.left + (r[0] + r[2]) / 2, cy: box.top + (r[1] + r[3]) / 2 };
    }""")
    pg_p2.mouse.click(h2s['cx'], h2s['cy']); pg_p2.wait_for_timeout(450)
    n4 = pg_p2.evaluate("() => window.__pdfstudio.V.current + 1")
    results['parker_link_4way'] = (n1 == 5 and n2 == 5 and n3 == 5 and n4 == 5 and h2['p1Links'] == 41, f"nav=[{n1},{n2},{n3},{n4}] p1Links={h2['p1Links']}")
    pg_p.close(); pg_p2.close()
    br.close()

srv.shutdown()
results['zero_js_errors'] = (len(js_errors) == 0, f"{len(js_errors)} errors: {js_errors[:3]}")

print(f'\n=== PDF STUDIO v{VER} FULL REAL-FILE REGRESSION ===')
passed = sum(1 for ok, _ in results.values() if ok)
for k, (ok, detail) in results.items():
    print(f"  [{'PASS' if ok else 'FAIL'}] {k}: {detail}")
print(f'TOTAL: {passed}/{len(results)} PASS')
assert passed == len(results), 'Regression failed!'
