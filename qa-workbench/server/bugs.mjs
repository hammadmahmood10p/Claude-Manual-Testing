// Bug drafts for a story, kept in its bugs.md (Jira-ready, editable from VS Code too). The app never
// talks to Jira: drafts are copied by the tester, and "Logged as <KEY>" is recorded by hand.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, storyDir, readJson, getUser, HttpError } from './workspace.mjs';

const lib = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'bugs.mjs')).href);
export const { SEVERITIES, PRIORITIES, jiraText } = lib;

const bugsFile = (dir) => path.join(dir, 'bugs.md');
const read = (dir) => { try { return fs.readFileSync(bugsFile(dir), 'utf8'); } catch { return ''; } };
const load = (dir) => lib.assignIds(lib.parseBugs(read(dir))).map(({ _index, ...b }) => b);
const save = (dir, key, bugs) => {
  const tmp = `${bugsFile(dir)}.tmp`;
  fs.writeFileSync(tmp, lib.renderBugs(key, bugs));
  fs.renameSync(tmp, bugsFile(dir));
};

const str = (v, n = 4000) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);
const strList = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => str(x, 1000)).filter(Boolean).slice(0, 60);
const normalize = (b, id) => {
  const jira = /^[A-Z][A-Z0-9_]*-\d+$/i.test(str(b.jira)) ? str(b.jira).toUpperCase() : '';
  const status = ['draft', 'logged', 'dropped'].includes(b.status) ? b.status : 'draft';
  return {
  id,
  title: str(b.title, 300) || 'Untitled bug',
  severity: lib.SEVERITIES.includes(b.severity) ? b.severity : 'Major',
  priority: lib.PRIORITIES.includes(b.priority) ? b.priority : '',
  status: status === 'logged' && !jira ? 'draft' : status,
  jira: status === 'logged' ? jira : '',
  environment: str(b.environment, 300),
  foundIn: str(b.foundIn, 120),
  run: /^[0-9A-Za-z_.-]{0,60}$/.test(str(b.run)) ? str(b.run) : '',
  preconditions: strList(b.preconditions),
  steps: strList(b.steps),
  expected: str(b.expected),
  actual: str(b.actual),
  attachments: strList(b.attachments).filter((a) => !a.includes('..') && !path.isAbsolute(a)),
  notes: str(b.notes),
  };
};

const withFiles = (dir, bugs) => bugs.map((b) => ({ ...b, files: b.attachments.map((a) => ({ path: a, exists: fs.existsSync(path.join(dir, a)) })) }));

export function listBugs(project, key) {
  const dir = storyDir(project, key);
  return { bugs: withFiles(dir, load(dir)), severities: lib.SEVERITIES, priorities: lib.PRIORITIES };
}

export function saveBug(project, key, id, body) {
  const dir = storyDir(project, key);
  const bugs = load(dir);
  if (id) {
    const i = bugs.findIndex((b) => b.id === id);
    if (i < 0) throw new HttpError(404, 'Bug not found');
    bugs[i] = normalize({ ...bugs[i], ...body }, id);
  } else {
    const [created] = lib.assignIds([...bugs, { id: null }]).slice(-1);
    bugs.push(normalize(body, created.id));
  }
  save(dir, key, bugs);
  return listBugs(project, key);
}

export function deleteBug(project, key, id) {
  const dir = storyDir(project, key);
  const bugs = load(dir);
  if (!bugs.some((b) => b.id === id)) throw new HttpError(404, 'Bug not found');
  save(dir, key, bugs.filter((b) => b.id !== id));
  return listBugs(project, key);
}

// One draft per failed test of a run (skips tests that already have a bug for that run).
export function draftFromRun(project, key, run, { caseIds } = {}) {
  const dir = storyDir(project, key);
  if (!/^[0-9A-Za-z_.-]{1,60}$/.test(run)) throw new HttpError(400, 'Bad run name');
  const results = readJson(path.join(dir, 'runs', run, 'results.json'));
  if (!results?.tests) throw new HttpError(404, 'No results for this run');
  const user = getUser();
  const bugs = load(dir);
  const created = [];
  const targets = results.tests.filter((t) => (caseIds?.length ? caseIds.includes(t.id) : t.status === 'Failed'));
  for (const t of targets) {
    if (bugs.some((b) => b.foundIn === t.id && b.run === run)) continue;
    const d = t.defect || {};
    const e = t.evidence || {};
    const rel = (p) => `runs/${run}/${String(p).replace(/^\.?\//, '')}`;
    const attachments = [e.video, ...(e.screenshots || []).map((s) => (typeof s === 'string' ? s : s.path)), e.trace]
      .filter(Boolean).filter((p) => !/^[a-z]:|^\//i.test(p)).map(rel);
    const [b] = lib.assignIds([...bugs, { id: null }]).slice(-1);
    const bug = normalize({
      title: d.title || `${t.title}: ${str(t.actual, 90) || 'does not behave as expected'}`,
      severity: d.severity || 'Major',
      priority: d.priority || '',
      environment: [results.environment, results.browser || user.browser, results.build].filter(Boolean).join(' · '),
      foundIn: t.id,
      run,
      preconditions: d.preconditions || t.preconditions || [],
      steps: d.steps?.length ? d.steps : t.steps || [],
      expected: d.expected || t.expected || '',
      actual: d.actual || t.actual || '',
      attachments,
      notes: d.notes || '',
    }, b.id);
    bugs.push(bug);
    created.push(bug.id);
  }
  if (created.length) save(dir, key, bugs);
  return { ...listBugs(project, key), created };
}

export function bugText(project, key, id) {
  const b = load(storyDir(project, key)).find((x) => x.id === id);
  if (!b) throw new HttpError(404, 'Bug not found');
  return { title: b.title, text: jiraText(b, { story: key }) };
}

// Show a file or folder from the story in Windows Explorer (to drag attachments into Jira).
export function reveal(project, key, rel) {
  const dir = storyDir(project, key);
  const target = path.resolve(dir, String(rel || '.'));
  if (target !== dir && !target.startsWith(dir + path.sep)) throw new HttpError(400, 'Outside the story folder');
  if (!fs.existsSync(target)) throw new HttpError(404, 'File not found');
  if (process.platform === 'win32') {
    const isFile = fs.statSync(target).isFile();
    execFile('explorer.exe', isFile ? [`/select,${target}`] : [target], { windowsHide: false }, () => {});
  } else {
    execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [fs.statSync(target).isFile() ? path.dirname(target) : target], () => {});
  }
  return { ok: true };
}
