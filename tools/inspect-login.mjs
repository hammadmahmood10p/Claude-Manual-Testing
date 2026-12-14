// Lists the form controls on a login page (no credentials used). Helps fill in a new project's
// portal login settings in project.json.
// Usage: node tools/inspect-login.mjs <url> [screenshotPath]
import { chromium } from 'playwright';

const [url, shotPath] = process.argv.slice(2);
if (!url) { console.error('Usage: node tools/inspect-login.mjs <url> [screenshotPath]'); process.exit(1); }
const browser = await chromium.launch({ channel: 'chrome', headless: false });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch((e) => console.log('nav:', e.message));
console.log(`${page.url()} | title: ${await page.title()}`);
const ctrls = await page.$$eval('input, button, a[role=button], [type=submit]', (els) =>
  els.map((e) => [e.tagName, e.type, e.name, e.id, e.getAttribute('placeholder'), e.getAttribute('data-testid'), (e.innerText || '').trim().slice(0, 40)].join(' | ')));
console.log(ctrls.join('\n'));
if (shotPath) await page.screenshot({ path: shotPath });
await browser.close();
