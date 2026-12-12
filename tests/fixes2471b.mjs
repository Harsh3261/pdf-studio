// 2.47.1: PDF/A for print files. CMYK colours (k / K, a CMYK colour space, a spot colour with a CMYK alternate, a CMYK
// picture) are turned into screen colours (sRGB) as the viewer shows them; a form setup with no fields (and its unused
// ZapfDingbats) goes; a non-embedded Century Gothic gets its twin (Adventor, renamed, Century Gothic's widths).
// node tests/fixes2471b.mjs [base]
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fx2471b'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
const mk = sh('python3', ['-c', `
from reportlab.pdfgen import canvas
from reportlab.lib.colors import CMYKColor, CMYKColorSep
from PIL import Image
import pikepdf
im = Image.new('CMYK', (120, 80), (255, 0, 0, 0)); im.save('${OUT}/cyan.jpg', quality=95)
c = canvas.Canvas('${OUT}/p.pdf', pagesize=(612, 792))
c.setFillColorCMYK(1, 0, 0, 0); c.setFont('Helvetica', 14); c.drawString(72, 700, 'Cyan heading in print colour')
c.setStrokeColorCMYK(0, 1, 1, 0); c.setLineWidth(3); c.line(72, 690, 400, 690)
c.setFillColor(CMYKColorSep(0, 0.5, 1, 0, spotName='PANTONE 151 C')); c.rect(72, 600, 100, 50, fill=1, stroke=0)
c.setFillColorCMYK(0, 0, 0, 1); c.setFont('Times-Roman', 12); c.drawString(72, 560, 'Gothic words here 10/20 (a+b) #3')
c.drawImage('${OUT}/cyan.jpg', 300, 580, 120, 80)
c.save()
p = pikepdf.open('${OUT}/p.pdf', allow_overwriting_input=True)
for f in p.pages[0].Resources.Font.values():
    if str(f.BaseFont) == '/Times-Roman':
        # as a real non-embedded Century Gothic is written: with its widths (taken here from the twin, whose letters match)
        from fontTools.ttLib import TTFont
        tt = TTFont('${process.cwd()}/fonts/PDFStudioGothic-Regular.ttf'); cm = tt.getBestCmap(); hm = tt['hmtx'].metrics; u = tt['head'].unitsPerEm
        f.BaseFont = pikepdf.Name('/CenturyGothic'); f.FirstChar = 32; f.LastChar = 126; f.Encoding = pikepdf.Name.WinAnsiEncoding
        f.Widths = pikepdf.Array([round(hm[cm[c]][0] * 1000 / u) if c in cm else 0 for c in range(32, 127)])
        f.FontDescriptor = p.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.FontDescriptor, FontName=pikepdf.Name('/CenturyGothic'), Flags=32, FontBBox=[-200, -250, 1200, 950], ItalicAngle=0, Ascent=950, Descent=-250, CapHeight=740, StemV=80))
zf = p.make_indirect(pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.ZapfDingbats))
p.Root.AcroForm = pikepdf.Dictionary(Fields=pikepdf.Array(), DR=pikepdf.Dictionary(Font=pikepdf.Dictionary(ZaDb=zf)), DA=pikepdf.String('/ZaDb 0 Tf 0 g'))
p.save('${OUT}/p.pdf')
print('ok')`]);
if (!/ok/.test(mk.stdout)) { console.log(mk.stderr); process.exit(1); }
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await (await b.newContext({ serviceWorkers: 'block' })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE); await p.waitForSelector('.tile');
const r = await p.evaluate(async (b64) => {
  const v = window.__pdfstudio.version; const A = await import('./js/pdfa.js?v=' + v);
  const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const font = (name) => fetch(new URL(`./fonts/${name}.ttf`, location.href)).then(r => { if (!r.ok) throw new Error('font ' + name); return r.arrayBuffer(); });
  try { const res = await A.toPdfA(u, { info: { title: 'print file' }, fontBytes: font }); const chk = await A.selfCheck(res.bytes);
    let s = ''; for (let i = 0; i < res.bytes.length; i += 32768) s += String.fromCharCode(...res.bytes.subarray(i, i + 32768));
    return { ok: true, b64: btoa(s), failed: chk.failed, fonts: res.fonts };
  } catch (e) { return { ok: false, msg: e.message }; }
}, fs.readFileSync(`${OUT}/p.pdf`).toString('base64'));
ok(r.ok, `a print file is made PDF/A (${r.ok ? 'made' : r.msg})`);
if (r.ok) {
  fs.writeFileSync(`${OUT}/a.pdf`, Buffer.from(r.b64, 'base64'));
  ok(!r.failed.length, `the app's PDF/A check passes (${r.failed.join('; ') || 'all'})`);
  const info = JSON.parse(sh('python3', ['-c', `import pikepdf, json
p=pikepdf.open('${OUT}/a.pdf')
raw=b''
for o in p.objects:
    if isinstance(o,pikepdf.Stream):
        try: raw+=o.read_bytes()[:200000] if o.get('/Subtype')!='/Image' else b''
        except Exception: pass
    raw+=repr(o).encode()[:2000] if isinstance(o,(pikepdf.Dictionary,pikepdf.Array)) else b''
img=[o for o in p.objects if isinstance(o,pikepdf.Stream) and o.get('/Subtype')=='/Image'][0]
from pikepdf import PdfImage
pi=PdfImage(img).as_pil_image().convert('RGB'); px=pi.getpixel((60,40))
print(json.dumps({'cmyk': b'DeviceCMYK' in raw or b' k\\n' in raw, 'sep': b'Separation' in raw, 'acro': '/AcroForm' in p.Root, 'imgcs': str(img.get('/ColorSpace')), 'px': px}))`]).stdout || '{}');
  ok(info.cmyk === false && info.sep === false, 'no CMYK colour or spot colour left anywhere in the file');
  ok(info.imgcs === '/DeviceRGB' && info.px && info.px[0] < 60 && info.px[1] > 120 && info.px[2] > 180, `the CMYK picture is RGB now and still cyan (${JSON.stringify(info.px)})`);
  ok(info.acro === false, 'the empty form setup (with its unused ZapfDingbats) is gone');
  const fonts = sh('pdffonts', [`${OUT}/a.pdf`]).stdout;
  ok(/PDFStudioGothic/.test(fonts) && !/\bno\s+no\s+no\b/.test(fonts.split('\n').slice(2).map(l => l.slice(56, 70)).join('\n')) && fonts.split('\n').slice(2).filter(l => l.trim()).every(l => / yes /.test(l.slice(50))), `every font embedded; Century Gothic → PDFStudio Gothic`);
  // colours as the viewer showed them: the cyan heading and the spot colour rendered the same before and after
  const rgbAt = (f, x, y) => { sh('pdftoppm', ['-r', '72', '-singlefile', '-png', f, `${OUT}/r`]); return JSON.parse(sh('python3', ['-c', `from PIL import Image; import json; im=Image.open('${OUT}/r.png').convert('RGB'); print(json.dumps(im.getpixel((${x},${792 - y}))))`]).stdout); };
  const spot = rgbAt(`${OUT}/a.pdf`, 120, 625);
  ok(spot[0] > 200 && spot[1] > 90 && spot[1] < 190 && spot[2] < 80, `the spot colour (an orange) stays orange (${spot})`);
  const w0 = sh('pdftotext', ['-bbox', `${OUT}/p.pdf`, '-']).stdout.match(/xMin="([\d.]+)"[^>]*>#3</)?.[1], w1 = sh('pdftotext', ['-bbox', `${OUT}/a.pdf`, '-']).stdout.match(/xMin="([\d.]+)"[^>]*>#3</)?.[1];
  ok(w0 && w1 && Math.abs(w0 - w1) < 0.6, `text set in the twin keeps its place (“#3” at ${w1}, was ${w0})`);
}
ok(!errs.length, `no page errors ${errs.join('; ')}`);
await b.close(); if (!results.some(x => !x)) fs.rmSync(OUT, { recursive: true, force: true });
const f = results.filter(x => !x).length; console.log(`fixes2471b: ${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
