// 2.39.1 fixes from live testing. node tests/fixes2391.mjs [base]
// 1) Batch → Excel → PDF: spreadsheets (.xlsx, .csv) to PDFs in one ZIP; an old .xls refused with the reason.
// 2) "This PDF's fonts" lists only the open document's fonts (not every document opened in the session).
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const { chromium } = await import(process.env.PW || '/home/claude/deps/node_modules/playwright/index.mjs');
const BASE = process.argv[2] || 'http://localhost:8080/';
const OUT = '/tmp/fixes2391'; fs.mkdirSync(OUT, { recursive: true });
const results = []; const ok = (c, m) => { results.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sh = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o });
const r0 = sh('python3', ['-c', `
import openpyxl
wb=openpyxl.Workbook(); ws=wb.active; ws.title='Log'
ws.append(['Serial','Diameter','Pass'])
for i in range(1,61): ws.append([f'SN-{i:03d}', 25+i*0.001, i%7!=0])
for row in ws.iter_rows(min_row=2, min_col=2, max_col=2):
    for c in row: c.number_format='0.000'
ws.print_title_rows='1:1'; wb.save('${OUT}/log.xlsx')
open('${OUT}/parts.csv','w').write('Part,Qty\\nBolt M12,1200\\nNut M12,800\\n')
open('${OUT}/old.xls','wb').write(b'\\xd0\\xcf\\x11\\xe0' + b'\\0'*600)
`]);
if (r0.status) { console.log(r0.stderr); process.exit(1); }

async function run(mobile) {
  const tag = mobile ? '[phone touch]' : '[desktop]';
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, acceptDownloads: true, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const tap = async (sel) => { const e = await p.waitForSelector(sel, { state: 'visible', timeout: 10000 }); await e.scrollIntoViewIfNeeded(); if (mobile) await e.tap(); else await e.click(); await p.waitForTimeout(150); };
  // 1) Batch Excel → PDF
  await p.goto(BASE); await p.waitForSelector('.tile[data-tile="batch"]');
  await tap('.tile[data-tile="batch"]'); await p.waitForSelector('#sheet[data-kind="batch"]');
  ok(await p.isVisible('#sheet [data-job="xltopdf"]'), `${tag} Batch offers Excel → PDF`);
  await p.setInputFiles('#sheet [data-batch="input"]', [`${OUT}/log.xlsx`, `${OUT}/parts.csv`, `${OUT}/old.xls`]);
  await tap('#sheet [data-job="xltopdf"]');
  const dlP = p.waitForEvent('download', { timeout: 120000 }).catch(() => null);
  await tap('#sheet [data-act="batch-run"]');
  await p.waitForSelector('#sheet [data-act="batch-download"]', { timeout: 120000 });
  const lines = await p.$$eval('#sheet [data-batch="progress"] li', ls => ls.map(l => l.textContent));
  ok(lines.filter(l => /✓/.test(l)).length === 2 && lines.some(l => /✗/.test(l) && /old Excel file \(\.xls\)/.test(l)), `${tag} 2 spreadsheets converted, the .xls refused with the reason (${lines.join(' | ')})`);
  let dl = await Promise.race([dlP, new Promise(r => setTimeout(() => r(null), 3000))]);
  if (!dl) { const [d2] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), (async () => { await tap('#sheet [data-act="batch-download"]'); const m2 = await p.waitForSelector('#modalActions button:has-text("Download")', { timeout: 3000 }).catch(() => null); if (m2) await m2.click(); })()]); dl = d2; }
  const zf = `${OUT}/batch-${mobile ? 't' : 'd'}.zip`; await dl.saveAs(zf);
  fs.rmSync(`${OUT}/z`, { recursive: true, force: true }); sh('unzip', ['-q', '-o', zf, '-d', `${OUT}/z`]);
  const got = fs.existsSync(`${OUT}/z`) ? fs.readdirSync(`${OUT}/z`).sort() : [];
  const logTxt = got.includes('log.pdf') ? sh('pdftotext', ['-layout', `${OUT}/z/log.pdf`, '-']).stdout : '';
  const csvTxt = got.includes('parts.pdf') ? sh('pdftotext', ['-layout', `${OUT}/z/parts.pdf`, '-']).stdout : '';
  ok(JSON.stringify(got) === '["log.pdf","parts.pdf"]' && /SN-060/.test(logTxt) && /25\.001/.test(logTxt) && (logTxt.split('\f').filter(t => /Serial/.test(t)).length >= 2) && /Bolt M12\s+1200/.test(csvTxt), `${tag} the ZIP holds log.pdf (60 rows, 3 decimals, title row on every page) and parts.pdf (${got.join(', ')})`);
  // 2) the font menu's "This PDF's fonts": only the open document's
  await p.goto(BASE); await p.waitForSelector('.tile');
  const g = await p.evaluate(async () => {
    const m = window.__pdfstudio, St = await import('./js/state.js?v=' + m.version), A = await import('./js/app.js?v=' + m.version);
    A.startDoc('x.pdf'); m.S.pages.push({ key: 'kq', src: 'srcOPEN', idx: 0, rot: 0, crop: null, blank: { w: 612, h: 792 }, objs: [] });
    St.FAMILIES['doc-zz1'] = { label: 'FontOfOpenDoc', group: 'doc', doc: true, src: 'srcOPEN', css: 'serif', has: [true, false, false, false] };
    St.FAMILIES['doc-zz2'] = { label: 'FontOfClosedDoc', group: 'doc', doc: true, src: 'srcGONE', css: 'serif', has: [true, false, false, false] };
    const sel = document.createElement('select'); St.fontOptions(sel, 'sans');
    const docGroup = [...sel.querySelectorAll('optgroup')].find(o => /This PDF/.test(o.label));
    const out = docGroup ? [...docGroup.children].map(o => o.textContent) : [];
    delete St.FAMILIES['doc-zz1']; delete St.FAMILIES['doc-zz2'];
    return out;
  });
  ok(JSON.stringify(g) === '["FontOfOpenDoc"]', `${tag} “This PDF’s fonts” lists the open document's fonts only (${JSON.stringify(g)})`);
  ok(!errs.length, `${tag} no page errors ${errs.join(' | ')}`);
  await b.close();
}
await run(false); await run(true);
const fl = results.filter(x => !x).length; console.log(`\nfixes2391: ${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
