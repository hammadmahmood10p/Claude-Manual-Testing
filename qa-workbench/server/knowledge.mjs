// App knowledge for a project, kept in projects/<id>/knowledge.md (editable from VS Code too). It is the
// project's memory: pages, workflows and test data learned once (from the tester, a story's workflow notes,
// a run or an exploration) and reused by every later story, so cases can just say "Go to Shift Dash".
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, projectDir, readJson, HttpError } from './workspace.mjs';

const lib = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'knowledge.mjs')).href);
export const { TYPES, KSTATUSES } = lib;

export const knowledgeFile = (project) => path.join(projectDir(project), 'knowledge.md');
const read = (project) => { try { return fs.readFileSync(knowledgeFile(project), 'utf8'); } catch { return ''; } };
const load = (project) => lib.parseKnowledge(read(project));
const save = (project, entries) => {
  const name = readJson(path.join(projectDir(project), 'project.json'), {}).name || project;
  const file = knowledgeFile(project);
  fs.writeFileSync(`${file}.tmp`, lib.renderKnowledge(name, entries));
  fs.renameSync(`${file}.tmp`, file);
};
export const ensureKnowledge = (project) => { if (!fs.existsSync(knowledgeFile(project))) save(project, []); };

const str = (v, n = 2000) => String(v ?? '').replace(/\r/g, '').replace(/\s*\n\s*/g, ' ').trim().slice(0, n);
const strList = (v, n = 60) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => str(x, 1000)).filter(Boolean).slice(0, n);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

const normalize = (b, prev = {}) => {
  const name = str(b.name, 120).replace(/^#+\s*/, '');
  if (!name) throw new HttpError(400, 'Give the entry a name, e.g. "Shift Dash"');
  const shot = str(b.screenshot ?? prev.screenshot, 300);
  return {
    name,
    type: lib.TYPES.includes(b.type) ? b.type : 'Page',
    portal: str(b.portal, 80),
    status: lib.KSTATUSES.includes(b.status) ? b.status : 'Confirmed',
    aliases: strList(b.aliases, 12).flatMap((a) => a.split(/\s*,\s*/)).filter(Boolean),
    source: str(b.source ?? prev.source, 200) || 'Added by the tester',
    updated: today(),
    screenshot: shot.includes('..') || path.isAbsolute(shot) ? '' : shot,
    steps: strList(b.steps),
    notes: strList(b.notes),
  };
};

export function listKnowledge(project) {
  const dir = projectDir(project);
  const entries = load(project).map((e) => ({ ...e, screenshotExists: !!e.screenshot && fs.existsSync(path.join(dir, e.screenshot)) }));
  return { entries, types: lib.TYPES, statuses: lib.KSTATUSES, exists: fs.existsSync(knowledgeFile(project)) };
}

// orig = the entry's current name (null for a new entry).
export function saveEntry(project, orig, body) {
  const entries = load(project);
  const i = orig == null ? -1 : entries.findIndex((e) => same(e.name, orig));
  if (orig != null && i < 0) throw new HttpError(404, 'This entry no longer exists');
  const entry = normalize(body, entries[i]);
  if (entries.some((e, j) => j !== i && same(e.name, entry.name))) throw new HttpError(409, `“${entry.name}” already exists`);
  if (i < 0) entries.push(entry); else entries[i] = entry;
  save(project, entries);
  return listKnowledge(project);
}

export function deleteEntry(project, name) {
  const entries = load(project);
  const left = entries.filter((e) => !same(e.name, name));
  if (left.length === entries.length) throw new HttpError(404, 'This entry no longer exists');
  save(project, left);
  return listKnowledge(project);
}

// The same memory rules for every session that can read or update knowledge.md (assistant, runs, exploration).
export const knowledgeRules = (project) => {
  const file = `projects/${project}/knowledge.md`;
  return `App knowledge (the project's memory): ${file}. Read it before planning or executing anything.
- When a step names something recorded there (e.g. "Go to Shift Dash"), follow its recorded path and notes; the tester should never have to repeat them.
- Record reusable facts there as soon as you learn them: where a page is and how to reach it, how a common workflow goes, which test data to use. Keep its layout (see the comment at the top of the file): one "## <Name>" section per page, workflow or piece of test data; edit an existing section instead of adding a duplicate.
- Entries the tester told you are "Confirmed"; entries you found yourself are "Unverified". Never change Unverified to Confirmed yourself. If a recorded path turns out wrong, fix it, set it to Unverified and say what changed in its Notes.
- Source line: the story key, run or "Exploration", then the date (YYYY-MM-DD). Never store credentials, URLs with tokens, or one-off record ids that won't exist next sprint unless they are stable test data.`;
};
