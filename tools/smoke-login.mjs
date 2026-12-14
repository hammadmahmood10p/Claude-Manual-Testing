// Environment smoke check: log in to every portal of a project in headed Chrome.
// Usage: node tools/smoke-login.mjs <projectId> [--env <name>] [--video <portalId,...>]
// Reads projects/<id>/project.json (portals + login flow), environments.json (URLs) and the
// workspace .env (secrets named <secretsPrefix><userSecret>). Writes
// projects/<id>/smoke/runs/<date>_<n>/{results.json,screenshots,videos}. Credentials are never printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const projectId = args[0];
const projectDir = path.join(workspace, 'projects', projectId || '');
if (!projectId || !fs.existsSync(path.join(projectDir, 'project.json'))) {
  console.error('Usage: node tools/smoke-login.mjs <projectId> [--env <name>] [--video <portalId,...>]');
  process.exit(1);
}

const project = JSON.parse(fs.readFileSync(path.join(projectDir, 'project.json'), 'utf8'));
const envs = JSON.parse(fs.readFileSync(path.join(projectDir, 'environments.json'), 'utf8'));
const envName = opt('env') || envs.current;
const urls = envs.environments[envName];
const videoPortals = (opt('video') || '').split(',').filter(Boolean);
const secrets = Object.fromEntries(fs.readFileSync(path.join(workspace, '.env'), 'utf8').split(/\r?\n/)
  .filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const secret = (name) => secrets[`${project.secretsPrefix || ''}${name}`];

const date = new Date().toISOString().slice(0, 10);
const runsDir = path.join(projectDir, 'smoke', 'runs');
fs.mkdirSync(runsDir, { recursive: true });
let n = 1;
while (fs.existsSync(path.join(runsDir, `${date}_${n}`))) n++;
const runDir = path.join(runsDir, `${date}_${n}`);
for (const d of ['screenshots', 'videos']) fs.mkdirSync(path.join(runDir, d), { recursive: true });

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const type = async (loc, text) => { await loc.click(); await loc.pressSequentially(text, { delay: 70 }); };
const button = (page, label) => page.getByRole('button', { name: new RegExp(`^\\s*${label}\\s*$`, 'i') }).first();

const browser = await chromium.launch({ channel: 'chrome', headless: false });
const tests = [];
for (const [i, p] of project.portals.entries()) {
  const shots = [];
  const record = videoPortals.includes(p.id);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...(record ? { recordVideo: { dir: path.join(runDir, 'videos'), size: { width: 1440, height: 900 } } } : {}),
  });
  const page = await context.newPage();
  const shot = async (name, caption) => {
    const f = `screenshots/${p.id}-${name}.png`;
    await page.screenshot({ path: path.join(runDir, f) });
    shots.push({ path: f, caption });
  };
  let actual, status;
  try {
    if (!secret(p.login.userSecret) || !secret(p.login.passSecret)) throw new Error('Credentials not set in .env');
    await page.goto(urls[p.envKey], { waitUntil: 'networkidle', timeout: 60000 });
    await pause(1200);
    await shot('01-login-page', `${p.name} login page`);
    await type(page.locator('input[type=email], input[name=email], input[type=text]').first(), secret(p.login.userSecret));
    await pause(600);
    if (p.login.flow === 'two-step') {
      await button(page, p.login.continue || 'Continue').click();
      await page.locator('input[type=password]').first().waitFor({ state: 'visible', timeout: 20000 });
      await pause(800);
    }
    await type(page.locator('input[type=password]').first(), secret(p.login.passSecret));
    await pause(700);
    await shot('02-credentials-entered', 'Credentials entered (password masked)');
    await button(page, p.login.submit || 'Log In').click();
    await page.waitForURL((u) => !/login|signin|auth/i.test(u.pathname), { timeout: 30000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await pause(2500);
    await shot('03-after-login', `${p.name} after login`);
    const stillOnLogin = (await page.locator('input[type=password]').count()) > 0;
    status = stillOnLogin ? 'Failed' : 'Passed';
    actual = stillOnLogin
      ? 'Still on the login page after submitting credentials.'
      : `Logged in successfully and landed on ${new URL(page.url()).pathname}.`;
  } catch (e) {
    status = 'Failed';
    actual = `Login could not be completed: ${e.message.split('\n')[0]}`;
    await shot('99-error', 'Screen at the time of failure').catch(() => {});
  }
  const video = page.video();
  await context.close();
  let videoPath;
  if (video) {
    videoPath = `videos/${p.id}-login.webm`;
    await video.saveAs(path.join(runDir, videoPath));
    await video.delete();
  }
  tests.push({
    id: `SMOKE-${String(i + 1).padStart(2, '0')}`,
    title: `${p.name} user can log in`,
    type: 'test-case',
    portal: p.name,
    steps: p.login.flow === 'two-step'
      ? [`Open the ${p.name} URL`, 'Enter email and click Continue', 'Enter password and click Log In']
      : [`Open the ${p.name} URL`, 'Enter email and password', 'Click Log In'],
    expected: `User is logged in${p.landing ? ` and lands on ${p.landing}` : ''}.`,
    actual,
    status,
    evidence: { ...(videoPath ? { video: videoPath } : {}), screenshots: shots },
  });
  console.log(`${p.name}: ${status}`);
}
await browser.close();

const passed = tests.filter((t) => t.status === 'Passed').length;
fs.writeFileSync(path.join(runDir, 'results.json'), JSON.stringify({
  sprint: urls.sprint || envName,
  date,
  environment: envName,
  scope: 'Environment smoke test - portal access',
  summary: `${passed} of ${tests.length} portals logged in successfully on the ${envName} environment.`,
  tests,
}, null, 2));
console.log(`Run folder: ${path.relative(workspace, runDir)}`);
