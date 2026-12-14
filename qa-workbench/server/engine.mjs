// Health checks for the pieces the app depends on, and the smoke-test runner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { ROOT, projectDir, readJson, HttpError } from './workspace.mjs';
import { envFileExists } from './secrets.mjs';

export const claudePath = () => {
  const local = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
  return fs.existsSync(local) ? local : null;
};

const chromePath = () => [
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
].find((p) => fs.existsSync(p)) || null;

let cache = { at: 0, value: null };
export const engineStatus = async (force = false) => {
  if (!force && cache.value && Date.now() - cache.at < 60_000) return cache.value;
  const cli = claudePath();
  const auth = cli
    ? await new Promise((resolve) => {
      execFile(cli, ['auth', 'status'], { timeout: 20_000, windowsHide: true }, (err, stdout) => {
        try { resolve(JSON.parse(stdout)); } catch { resolve({ loggedIn: false, error: err?.message }); }
      });
    })
    : null;
  const value = {
    checkedAt: new Date().toISOString(),
    checks: [
      {
        id: 'claude', label: 'Claude Code', ok: !!(cli && auth?.loggedIn),
        detail: !cli ? 'Not installed. Run: irm https://claude.ai/install.ps1 | iex'
          : auth?.loggedIn ? `Signed in as ${auth.email}${auth.orgName ? ` · ${auth.orgName}` : ''}${auth.subscriptionType ? ` (${auth.subscriptionType})` : ''}`
            : 'Installed but not signed in. Run claude and use /login.',
        apiKeyWarning: !!process.env.ANTHROPIC_API_KEY,
      },
      { id: 'chrome', label: 'Google Chrome', ok: !!chromePath(), detail: chromePath() ? 'Installed' : 'Not found' },
      {
        id: 'playwright', label: 'Playwright', ok: fs.existsSync(path.join(ROOT, 'node_modules', 'playwright')),
        detail: fs.existsSync(path.join(ROOT, 'node_modules', 'playwright')) ? 'Installed in workspace' : 'Run npm install in the workspace folder',
      },
      { id: 'env', label: 'Credentials file', ok: envFileExists(), detail: envFileExists() ? '.env found' : 'Create .env from .env.example' },
      { id: 'node', label: 'Node.js', ok: Number(process.versions.node.split('.')[0]) >= 20, detail: `v${process.versions.node}` },
      (() => {
        const name = readJson(path.join(ROOT, 'user.json'), {})?.name;
        return { id: 'profile', label: 'Your name', ok: !!String(name || '').trim(), detail: name ? `Reports say “Tested by ${name}”` : 'Add your name above (Profile)' };
      })(),
      (() => {
        const pw = readJson(path.join(ROOT, '.mcp.json'), {})?.mcpServers?.playwright;
        return { id: 'mcp', label: 'Browser tools (.mcp.json)', ok: !!pw, detail: pw ? 'Playwright browser tools configured' : '.mcp.json is missing from the workspace folder; copy it from the shared package' };
      })(),
    ],
  };
  cache = { at: Date.now(), value };
  return value;
};

// One smoke run at a time. Output lines and completion are pushed through `emit`.
let activeSmoke = null;
export const smokeState = () => (activeSmoke ? { project: activeSmoke.project, startedAt: activeSmoke.startedAt, log: activeSmoke.log } : null);

export const startSmoke = (id, { video = [] } = {}, emit) => {
  projectDir(id);
  if (activeSmoke) throw new HttpError(409, `A smoke test is already running for ${activeSmoke.project}`);
  const args = [path.join(ROOT, 'tools', 'smoke-login.mjs'), id];
  const videos = video.filter((v) => /^[a-z0-9-]+$/.test(v));
  if (videos.length) args.push('--video', videos.join(','));
  const child = spawn(process.execPath, args, { cwd: ROOT, windowsHide: true });
  activeSmoke = { project: id, startedAt: new Date().toISOString(), log: [] };
  const push = (line) => {
    if (!line.trim()) return;
    activeSmoke.log.push(line);
    emit('smoke-log', { project: id, line });
  };
  let runFolder = null;
  let buf = '';
  const onData = (d) => {
    buf += d;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const l of lines) {
      const m = l.match(/^Run folder:\s*(.+)$/);
      if (m) runFolder = m[1].trim();
      push(l);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('close', (code) => {
    if (buf) push(buf);
    const finish = (ok) => {
      emit('smoke-done', { project: id, ok, run: runFolder ? path.basename(runFolder) : null });
      activeSmoke = null;
    };
    if (code !== 0 || !runFolder) { push(`Smoke test stopped (exit code ${code}).`); return finish(false); }
    push('Building report…');
    const report = spawn(process.execPath, [path.join(ROOT, 'tools', 'build-report.mjs'), path.join(ROOT, runFolder)], { cwd: ROOT, windowsHide: true });
    report.on('close', (rc) => { push(rc === 0 ? 'Report ready.' : 'Report could not be built.'); finish(rc === 0); });
  });
  return smokeState();
};
