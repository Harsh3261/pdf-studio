// The app's main paths, through the real file input and the real buttons (samples/ are the fixtures).
import { test, expect } from '@playwright/test';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../samples'), file = (n) => path.join(SAMPLES, n);
let errors;
test.beforeEach(async ({ page }) => { errors = []; page.on('pageerror', (e) => errors.push(e.message)); });
test.afterEach(() => { expect(errors, 'page errors').toEqual([]); });
const pages = (page) => page.evaluate(() => window.__pdfstudio.S.pages.length);
async function open(page, f, n) {
  await page.goto(''); await page.waitForSelector('.tile'); await page.setInputFiles('#fileOpen', f);
  await expect.poll(() => pages(page), { timeout: 40_000 })[n ? 'toBe' : 'toBeGreaterThan'](n || 0); await page.waitForSelector('.page canvas');
}
const tool = async (page, tab, t) => { await page.click(`.tab[data-tab="${tab}"]`); await page.locator(`#toolstrip .tool[data-t="${t}"]`).click(); };
async function download(page, start) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), start()]); const p = test.info().outputPath(d.suggestedFilename()); await d.saveAs(p); return p; }
const saved = async (page) => { const b = page.locator('#sheet [data-act="save-download"]'); await expect(b).toBeEnabled({ timeout: 60_000 }); await b.click(); };

test('opens the text PDF', async ({ page }) => { await open(page, file('sample-text.pdf'), 5); });
test('opens the form and fills it', async ({ page }) => {
  await open(page, file('sample-form.pdf'), 1); await page.click('.tab[data-tab="sign"]');
  const box = page.locator('.forms input[type="text"], .forms input:not([type])').first(); await box.fill('Test Person');
  expect(await page.evaluate(() => Object.values(window.__pdfstudio.S.formValues))).toContain('Test Person');
});
test('opens the Word file as a PDF', async ({ page }) => {
  await open(page, file('sample-word.docx'));
  const text = await page.evaluate(async () => { const { S, state } = window.__pdfstudio; let t = ''; for (const e of S.pages) t += (await state.textLines(e)).map(l => l.str).join('\n'); return t; });
  expect(text).toContain('Sample Word file'); expect(text).toContain('Bracket');
});
test('"Try a sample" opens each sample', async ({ page }) => {
  for (const n of ['sample-text.pdf', 'sample-form.pdf', 'sample-word.docx']) { await page.goto(''); await page.click('#heroLink'); await page.click(`[data-sample="${n}"]`); await expect.poll(() => pages(page), { timeout: 40_000 }).toBeGreaterThan(0); await page.evaluate(() => { window.__pdfstudio.S.dirty = false; }); }
});
test('a link from page 1 to page 5 works on the first click after saving and opening afresh', async ({ page, browser }) => {
  await open(page, file('sample-text.pdf'), 5); await tool(page, 'edit', 'link');
  const b = await page.locator('.page').first().boundingBox(), s = b.width / 612, y = (v) => b.y + (792 - v) * s;
  await page.mouse.move(b.x + 70 * s, y(628)); await page.mouse.down(); await page.mouse.move(b.x + 300 * s, y(608), { steps: 6 }); await page.mouse.up();
  await page.fill('#modal input', '5'); await page.click('#modalActions .primary');
  const out = await download(page, async () => { await page.click('#btnSave'); await saved(page); });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', baseURL: test.info().project.use.baseURL }), p2 = await ctx.newPage(); p2.on('pageerror', (e) => errors.push(e.message));
  await open(p2, out, 5); await p2.waitForTimeout(600);
  const q = await p2.locator('.page').first().boundingBox(), k = q.width / 612; await p2.mouse.click(q.x + 180 * k, q.y + (792 - 618) * k);
  await expect.poll(() => p2.evaluate(() => window.__pdfstudio.V.current), { timeout: 8000 }).toBe(4); await ctx.close();
});
for (const [kind, label, ext, head] of [['word', 'Word', '.docx', 'word/document.xml'], ['excel', 'Excel', '.xlsx', 'xl/workbook.xml']]) test(`Save as ${label}: the options open first, the file is not empty`, async ({ page }) => {
  await open(page, file('sample-text.pdf'), 5); await tool(page, 'export', '@' + kind);
  await expect(page.locator('#sheet [data-act="export-pages"]')).toHaveValue('1-5');
  await page.fill('#sheet [data-act="export-pages"]', '9'); await page.click('#sheet [data-act="export-go"]'); await expect(page.locator('#toast')).toContainText('between 1 and 5');
  await page.fill('#sheet [data-act="export-pages"]', '2-3');
  const out = await download(page, async () => { await page.click('#sheet [data-act="export-go"]'); await saved(page); });
  expect(out.endsWith(ext)).toBe(true); const z = fs.readFileSync(out); expect(z.length).toBeGreaterThan(1500); expect(z.includes(head)).toBe(true);
});
test('Save as Word without pictures and formatting', async ({ page }) => {
  await open(page, file('sample-text.pdf'), 5);
  const r = await page.evaluate(async () => { const { save } = window.__pdfstudio, src = [...document.scripts].find(s => /app\.js/.test(s.src)).src, W = await import(src.replace('app.js', 'word.js')), b = (await save.buildPdf()).bytes; const xml = async (o) => { const z = await W.readZip(new Uint8Array(await (await W.pdfToDocx(b, o)).blob.arrayBuffer())); const f = z.get ? z.get('word/document.xml') : z['word/document.xml']; return new TextDecoder().decode(await (typeof f === 'function' ? f() : f)); }; return [await xml({}), await xml({ plain: true })]; });
  expect(r[0]).toMatch(/w:color w:val="(?!222222)/); expect(r[1]).not.toMatch(/<w:color /); expect(r[1]).toContain('Blue text in Times');
});
test('images: the size of the ZIP is shown', async ({ page }) => {
  await open(page, file('sample-text.pdf'), 5); await tool(page, 'export', '@images');
  await page.locator('#sec-images button', { hasText: 'Export images' }).click();
  await page.waitForFunction(() => /images exported in one ZIP \([\d.]+ ?[KM]B\)/.test(document.querySelector('#toast')?.textContent || '') || document.querySelector('#modal:not([hidden]) .ready-size'), null, { timeout: 60_000 });
  const dl = page.locator('#modalActions button', { hasText: 'Download' }); if (await dl.isVisible()) await dl.click(); await expect(page.locator('#toast')).toContainText(/5 images exported in one ZIP \([\d.]+ ?[KM]B\)/);
});
test('the Pages sidebar follows delete and Undo', async ({ page }) => {
  await open(page, file('sample-text.pdf'), 5); await page.click('#btnSidebar'); const th = page.locator('#sbBody .sb-thumb'); await expect(th).toHaveCount(5);
  await tool(page, 'pages', '@delpage'); const yes = page.locator('#modalActions .danger, #modalActions .primary').first(); if (await yes.isVisible().catch(() => false)) await yes.click();
  await expect(th).toHaveCount(4); await page.click('#btnUndo'); await expect(th).toHaveCount(5); expect(await pages(page)).toBe(5);
});
