// Prints the guides (with their flow diagrams) to PDF for sharing: docs/QA-Workbench-<Guide>.pdf.
// Needs the app running (it prints the Guides pages): npm run docs-pdf [-- --port 4780]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 4780;
const GUIDES = [
  { id: 'setup-guide', file: 'QA-Workbench-Setup-Guide.pdf', title: 'QA Workbench: Setup Guide' },
  { id: 'how-it-works', file: 'QA-Workbench-How-It-Works.pdf', title: 'QA Workbench: How It Works' },
  { id: 'git-setup-guide', file: 'QA-Workbench-Git-Setup-Guide.pdf', title: 'QA Workbench: Setting Up from Git' },
];

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  // Light theme for print.
  await page.addInitScript(() => { try { localStorage.setItem('qa-workbench-theme', 'light'); } catch {} });
  for (const g of GUIDES) {
    try {
      await page.goto(`http://localhost:${port}/#/guides/${g.id}`, { waitUntil: 'networkidle' });
    } catch {
      console.error(`The app is not running on port ${port}. Start it first (qa-workbench\\start.cmd).`);
      process.exit(1);
    }
    await page.waitForSelector('.guide-md h2', { timeout: 20000 });
    const expected = await page.evaluate(() => document.querySelectorAll('.mmd').length);
    await page.waitForFunction((n) => document.querySelectorAll('.mmd svg').length + document.querySelectorAll('.mmd-error').length >= n, expected, { timeout: 30000 });
    await page.emulateMedia({ media: 'print' });
    const out = path.join(ROOT, 'docs', g.file);
    await page.pdf({
      path: out, format: 'A4', printBackground: true,
      margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' },
      displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="font-size:8px;width:100%;padding:0 12mm;display:flex;justify-content:space-between;color:#777"><span>${g.title}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    });
    console.log(`Written: ${path.relative(ROOT, out)} (${expected} diagram${expected === 1 ? '' : 's'})`);
  }
} finally {
  await browser.close();
}
