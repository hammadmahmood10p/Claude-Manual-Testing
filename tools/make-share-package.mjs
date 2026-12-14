// Builds a .zip of this workspace to hand to a teammate: the app, tools, templates, docs and the project
// definitions (project.json, environments, brief, App knowledge, branding). Personal and secret files are
// never included: .env, user.json, chat history, node_modules, evidence. Stories are left out unless
// --with-stories is given (and even then without runs, inputs or chat).
//
//   npm run share                         -> Desktop\QA-Workbench_<date>.zip
//   npm run share -- --out D:\Share --with-stories
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const withStories = args.includes('--with-stories');
const outDir = path.resolve(args[args.indexOf('--out') + 1] && args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(os.homedir(), 'Desktop'));
const d = new Date();
const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const folder = path.basename(ROOT);

// Never shipped, anywhere in the tree.
const NEVER_NAMES = new Set(['.env', 'user.json', 'chat.json', 'node_modules', 'dist', '.git', '.playwright-mcp', '_spike', 'evidence']);
const relOf = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
const skip = (rel, name) => {
  if (NEVER_NAMES.has(name) || /\.(tmp|log)$/i.test(name) || /^_gate_test/.test(name)) return true;
  if (/^projects\/[^/]+\/(smoke\/runs|explore)(\/|$)/.test(rel)) return true;
  if (/^projects\/[^/]+\/stories\/[^/]+/.test(rel)) {
    if (!withStories) return true;
    return /^projects\/[^/]+\/stories\/[^/]+\/(runs|inputs)(\/|$)/.test(rel);
  }
  return false;
};

const stage = path.join(os.tmpdir(), `qa-share-${crypto.randomBytes(4).toString('hex')}`);
const dest = path.join(stage, folder);
const copied = [];
const copy = (from, to) => {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, e.name);
    const rel = relOf(src);
    if (skip(rel, e.name)) continue;
    const dst = path.join(to, e.name);
    if (e.isDirectory()) { fs.mkdirSync(dst, { recursive: true }); copy(src, dst); } else { fs.copyFileSync(src, dst); copied.push(rel); }
  }
};
fs.mkdirSync(dest, { recursive: true });
copy(ROOT, dest);
// Keep each project's empty stories folder so the app finds it.
for (const p of fs.existsSync(path.join(ROOT, 'projects')) ? fs.readdirSync(path.join(ROOT, 'projects')) : []) {
  if (fs.existsSync(path.join(dest, 'projects', p))) fs.mkdirSync(path.join(dest, 'projects', p, 'stories'), { recursive: true });
}

// Safety net: no credential value from .env may appear in any shipped file.
const secrets = (() => {
  try {
    return fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/).map((l) => l.match(/^[A-Z0-9_]+=(.*)$/)?.[1]?.trim()).filter((v) => v && v.length >= 6);
  } catch { return []; }
})();
const leaks = [];
for (const rel of copied) {
  const file = path.join(dest, rel);
  if (fs.statSync(file).size > 5 * 1024 * 1024) continue;
  const text = fs.readFileSync(file, 'latin1');
  if (secrets.some((v) => text.includes(v))) leaks.push(rel);
}
if (leaks.length) {
  fs.rmSync(stage, { recursive: true, force: true });
  console.error(`Stopped: these files contain a credential value from .env and must be cleaned first:\n  ${leaks.join('\n  ')}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const zip = path.join(outDir, `QA-Workbench_${stamp}.zip`);
fs.rmSync(zip, { force: true });
// Windows' own tar writes .zip archives (Git's tar on PATH cannot).
const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
execFileSync(tar, ['-a', '-c', '-f', zip, '-C', stage, folder], { stdio: 'inherit', windowsHide: true });
fs.rmSync(stage, { recursive: true, force: true });

const mb = (fs.statSync(zip).size / 1024 / 1024).toFixed(1);
console.log(`Package ready: ${zip} (${mb} MB, ${copied.length} files)`);
console.log('Included: the app, tools, templates, docs, and each project\'s settings, environments, brief and App knowledge.');
console.log(`Left out: .env (credentials), user.json (your profile), chat history, node_modules, evidence${withStories ? ', story runs and inputs' : ', stories'}.`);
console.log('Your teammate extracts it, double-clicks setup.cmd and follows docs/setup-guide.md.');
