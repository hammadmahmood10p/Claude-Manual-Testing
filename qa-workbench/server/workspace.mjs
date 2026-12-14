// Read/write access to the QA workspace files. Everything the app knows lives in these files, so the
// same state is visible from VS Code. Ids and story keys are validated before they touch a path.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildXrayCsv, CASE_TYPES, titleWithType, typeFromTitle } from '../../tools/lib/xray-csv.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PROJECTS_DIR = path.join(ROOT, 'projects');
const TEMPLATE_STORY = path.join(ROOT, 'templates', 'story');

const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const STORY_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const ENV_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;
export const STAGES = ['intake', 'design', 'ready', 'running', 'done'];

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const readJson = (p, fallback = null) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
};
export const writeJson = (p, data) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, p);
};
const readText = (p, fallback = '') => { try { return fs.readFileSync(p, 'utf8'); } catch { return fallback; } };
const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; } };

export const projectDir = (id) => {
  if (!PROJECT_ID.test(id || '')) throw new HttpError(400, 'Invalid project id');
  const dir = path.join(PROJECTS_DIR, id);
  if (!fs.existsSync(path.join(dir, 'project.json'))) throw new HttpError(404, `Project "${id}" not found`);
  return dir;
};
export const storyDir = (id, key) => {
  if (!STORY_KEY.test(key || '')) throw new HttpError(400, 'Invalid story key');
  const dir = path.join(projectDir(id), 'stories', key);
  if (!fs.existsSync(dir)) throw new HttpError(404, `Story "${key}" not found`);
  return dir;
};

// ---------- user ----------
export const getUser = () => readJson(path.join(ROOT, 'user.json'), { name: '', browser: 'Google Chrome', viewport: '1440x900' });
export const saveUser = (u) => {
  const user = { ...getUser(), ...pick(u, ['name', 'browser', 'viewport']) };
  if (!String(user.name || '').trim()) throw new HttpError(400, 'Name is required');
  writeJson(path.join(ROOT, 'user.json'), user);
  return user;
};

// ---------- runs ----------
const runSummary = (runDir) => {
  const results = readJson(path.join(runDir, 'results.json'));
  const counts = { Passed: 0, Failed: 0, Blocked: 0, 'Not Executed': 0 };
  for (const t of results?.tests || []) if (t.status in counts) counts[t.status]++;
  return {
    name: path.basename(runDir),
    date: results?.date || null,
    environment: results?.environment || null,
    total: results?.tests?.length || 0,
    counts,
    hasReport: fs.existsSync(path.join(runDir, 'report.html')),
    hasPdf: fs.existsSync(path.join(runDir, 'report.pdf')),
    mtime: fs.statSync(runDir).mtimeMs,
  };
};
const listRuns = (runsDir) => dirs(runsDir).map((r) => runSummary(path.join(runsDir, r))).sort((a, b) => b.mtime - a.mtime);

// ---------- stories ----------
const storyTitle = (md, key) => {
  const h = md.match(/^#\s+(.+)$/m)?.[1] || '';
  const t = h.replace(new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`), '').trim();
  return t && !t.startsWith('<') ? t : '';
};
// A story can involve several platforms: status.json → platforms ["Web", "Android", "iOS"]. `platform`
// ("Web, Android") is kept alongside for older stories and for reading the file by eye.
export const PLATFORMS = ['Web', 'Android', 'iOS'];
const cleanPlatforms = (v) => {
  const list = (Array.isArray(v) ? v : String(v || '').split(/[,|/]/)).map((x) => PLATFORMS.find((p) => p.toLowerCase() === String(x).trim().toLowerCase())).filter(Boolean);
  return PLATFORMS.filter((p) => list.includes(p));
};
const storyPlatforms = (status) => cleanPlatforms(status.platforms?.length ? status.platforms : status.platform);

const storySummary = (id, key) => {
  const dir = path.join(PROJECTS_DIR, id, 'stories', key);
  const status = readJson(path.join(dir, 'status.json'), {});
  const design = readJson(path.join(dir, 'test-design.json'), { cases: [] });
  const cases = (design.cases || []).filter((c) => c.id && !String(c.id).startsWith('<'));
  const runs = listRuns(path.join(dir, 'runs'));
  return {
    key,
    title: status.title || storyTitle(readText(path.join(dir, 'story.md')), key),
    platforms: storyPlatforms(status),
    platform: storyPlatforms(status).join(', ') || null,
    sprint: status.sprint || null,
    stage: STAGES.includes(status.stage) ? status.stage : 'intake',
    lock: status.lock || null,
    updatedAt: status.updatedAt || null,
    cases: cases.length,
    approvedCases: cases.filter((c) => c.approved).length,
    lastRun: runs[0] || null,
    runCount: runs.length,
  };
};
export const listStories = (id) => {
  const dir = projectDir(id);
  return dirs(path.join(dir, 'stories')).filter((k) => STORY_KEY.test(k)).map((k) => storySummary(id, k))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
};
export const getStory = (id, key) => {
  const dir = storyDir(id, key);
  const inputs = (() => {
    try {
      return fs.readdirSync(path.join(dir, 'inputs'), { withFileTypes: true })
        .filter((f) => f.isFile() && !f.name.startsWith('.'))
        .map((f) => ({ name: f.name, size: fs.statSync(path.join(dir, 'inputs', f.name)).size }));
    } catch { return []; }
  })();
  return {
    ...storySummary(id, key),
    storyMd: readText(path.join(dir, 'story.md')),
    bugsMd: readText(path.join(dir, 'bugs.md')),
    design: readJson(path.join(dir, 'test-design.json'), { approved: false, cases: [] }),
    inputs,
    runs: listRuns(path.join(dir, 'runs')),
  };
};
const copyDir = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, e.name), d = path.join(to, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
};
export const createStory = (id, { key, title, platform, platforms, sprint }) => {
  const dir = projectDir(id);
  key = String(key || '').trim();
  if (!STORY_KEY.test(key)) throw new HttpError(400, 'Story key can use letters, numbers, dot, dash and underscore');
  platforms = cleanPlatforms(platforms ?? platform);
  if (!platforms.length) throw new HttpError(400, 'Pick at least one platform');
  const target = path.join(dir, 'stories', key);
  if (fs.existsSync(target)) throw new HttpError(409, `Story ${key} already exists`);
  const envs = readJson(path.join(dir, 'environments.json'), { current: null, environments: {} });
  sprint = sprint === undefined ? envs.current : sprint || null;
  if (sprint && !envs.environments[sprint]) throw new HttpError(400, `Sprint "${sprint}" not found`);
  copyDir(TEMPLATE_STORY, target);
  const md = readText(path.join(target, 'story.md'))
    .replace('<STORY-KEY>: <Story title>', `${key}: ${String(title || '').trim() || 'Untitled story'}`)
    .replace('<project id>', id)
    .replace('<env name>', sprint || envs.current || '-')
    .replace('Web | Android | iOS', platforms.join(', '));
  fs.writeFileSync(path.join(target, 'story.md'), md);
  const bugsMd = path.join(target, 'bugs.md');
  fs.writeFileSync(bugsMd, readText(bugsMd).replace('# Bugs: <STORY-KEY>', `# Bugs: ${key}`));
  writeJson(path.join(target, 'status.json'), {
    stage: 'intake', title: String(title || '').trim(), platforms, platform: platforms.join(', '), sprint,
    lock: null, sessions: [], updatedAt: new Date().toISOString(),
  });
  return storySummary(id, key);
};

// ---------- projects ----------
const projectSummary = (id) => {
  const dir = path.join(PROJECTS_DIR, id);
  const project = readJson(path.join(dir, 'project.json'), {});
  const envs = readJson(path.join(dir, 'environments.json'), { current: null, environments: {} });
  const stories = dirs(path.join(dir, 'stories')).filter((k) => STORY_KEY.test(k)).map((k) => storySummary(id, k));
  const byStage = Object.fromEntries(STAGES.map((s) => [s, stories.filter((st) => st.stage === s).length]));
  const smoke = listRuns(path.join(dir, 'smoke', 'runs'))[0] || null;
  return {
    id,
    name: project.name || id,
    accent: project.branding?.accent || null,
    platforms: project.platforms || [],
    portals: (project.portals || []).length,
    currentEnv: envs.current,
    currentSprint: envs.environments?.[envs.current]?.sprint || null,
    envCount: Object.keys(envs.environments || {}).length,
    storyCount: stories.length,
    knowledgeCount: (readText(path.join(dir, 'knowledge.md')).replace(/<!--[\s\S]*?-->/g, '').match(/^## /gm) || []).length,
    byStage,
    lastSmoke: smoke,
    updatedAt: Math.max(0, ...stories.map((s) => Date.parse(s.updatedAt || 0) || 0)) || null,
  };
};
export const listProjects = () => dirs(PROJECTS_DIR).filter((id) => PROJECT_ID.test(id) && fs.existsSync(path.join(PROJECTS_DIR, id, 'project.json'))).map(projectSummary);

export const getProject = (id) => {
  const dir = projectDir(id);
  return {
    ...projectSummary(id),
    project: readJson(path.join(dir, 'project.json'), {}),
    environments: readJson(path.join(dir, 'environments.json'), { current: null, environments: {} }),
    brief: readText(path.join(dir, 'project.md')),
    smokeRuns: listRuns(path.join(dir, 'smoke', 'runs')),
  };
};

const slug = (s) => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const secretName = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

const normalizePortals = (portals) => (portals || []).map((p, i) => {
  const name = String(p.name || '').trim();
  if (!name) throw new HttpError(400, `Portal ${i + 1} needs a name`);
  const id = slug(p.id || name) || `portal-${i + 1}`;
  const base = secretName(id);
  return {
    id,
    name,
    envKey: p.envKey || id,
    login: {
      flow: p.login?.flow === 'two-step' ? 'two-step' : 'single',
      userSecret: p.login?.userSecret || `${base}_USER`,
      passSecret: p.login?.passSecret || `${base}_PASS`,
      ...(p.login?.flow === 'two-step' ? { continue: p.login?.continue || 'Continue' } : {}),
      submit: p.login?.submit || 'Log In',
    },
    ...(p.landing ? { landing: String(p.landing) } : {}),
  };
});

export const createProject = (data) => {
  const name = String(data.name || '').trim();
  if (!name) throw new HttpError(400, 'Project name is required');
  const id = slug(data.id || name);
  if (!PROJECT_ID.test(id)) throw new HttpError(400, 'Project id must start with a letter or number');
  const dir = path.join(PROJECTS_DIR, id);
  if (fs.existsSync(dir)) throw new HttpError(409, `A project with id "${id}" already exists`);
  const portals = normalizePortals(data.portals);
  const project = {
    id,
    name,
    secretsPrefix: `${secretName(id)}_`,
    branding: { reportTitle: name, logo: null, accent: data.accent || '#c2571f' },
    platforms: (data.platforms || ['web']).filter((p) => ['web', 'android', 'ios'].includes(p)),
    portals,
    roles: (data.roles || []).map((r) => String(r).trim()).filter(Boolean),
  };
  writeJson(path.join(dir, 'project.json'), project);
  const environments = { current: null, environments: {} };
  if (data.environment?.name) {
    const envName = String(data.environment.name).trim();
    if (!ENV_NAME.test(envName)) throw new HttpError(400, 'Invalid environment name');
    environments.current = envName;
    environments.environments[envName] = { sprint: String(data.environment.sprint || '').trim() || envName, ...urlsFor(portals, data.environment.urls) };
  }
  writeJson(path.join(dir, 'environments.json'), environments);
  fs.writeFileSync(path.join(dir, 'project.md'), [
    `# ${name}: Project Brief`, '',
    String(data.description || '').trim() || 'Describe the application under test: what it does, who uses it, and anything a tester must know.',
    '', '## Applications', ...portals.map((p) => `- **${p.name}**:`),
    '', '## Roles', ...project.roles.map((r) => `- ${r}`),
    '', '## Login notes', '-', '', '## Known issues / observations', '-', '',
  ].join('\n'));
  fs.mkdirSync(path.join(dir, 'stories'), { recursive: true });
  return projectSummary(id);
};

const urlsFor = (portals, urls = {}) => Object.fromEntries(portals.map((p) => [p.envKey, String(urls[p.envKey] || urls[p.id] || '').trim()]).filter(([, v]) => v));

export const updateProject = (id, patch) => {
  const dir = projectDir(id);
  const file = path.join(dir, 'project.json');
  const project = readJson(file, {});
  if (patch.name !== undefined) {
    if (!String(patch.name).trim()) throw new HttpError(400, 'Project name is required');
    project.name = String(patch.name).trim();
  }
  if (patch.platforms) project.platforms = patch.platforms.filter((p) => ['web', 'android', 'ios'].includes(p));
  if (patch.roles) project.roles = patch.roles.map((r) => String(r).trim()).filter(Boolean);
  if (patch.portals) project.portals = normalizePortals(patch.portals);
  if (patch.branding) {
    const b = pick(patch.branding, ['reportTitle', 'accent', 'preparedBy']);
    if (b.accent !== undefined && !/^#[0-9a-f]{6}$/i.test(b.accent)) throw new HttpError(400, 'Accent must be a colour like #c2571f');
    for (const k of ['reportTitle', 'preparedBy']) if (b[k] !== undefined) b[k] = String(b[k]).trim().slice(0, 80);
    project.branding = { ...project.branding, ...b };
  }
  writeJson(file, project);
  if (patch.brief !== undefined) fs.writeFileSync(path.join(dir, 'project.md'), String(patch.brief));
  return getProject(id);
};

// Report logo: projects/<id>/branding/logo.<ext>, referenced from project.json as branding.logo.
const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
export const MAX_LOGO_BYTES = 1024 * 1024;
export const setLogo = (id, contentType, buffer) => {
  const dir = projectDir(id);
  const ext = LOGO_TYPES[String(contentType || '').split(';')[0]];
  if (!ext) throw new HttpError(400, 'Use a PNG, JPG, WEBP or SVG image');
  if (!buffer?.length) throw new HttpError(400, 'Empty file');
  if (buffer.length > MAX_LOGO_BYTES) throw new HttpError(400, 'Logo must be under 1 MB');
  if (ext === 'svg' && /<script|on\w+\s*=|javascript:/i.test(buffer.toString('utf8'))) throw new HttpError(400, 'This SVG contains scripts; export a plain SVG or PNG');
  const bdir = path.join(dir, 'branding');
  fs.mkdirSync(bdir, { recursive: true });
  for (const f of fs.readdirSync(bdir)) if (f.startsWith('logo.')) fs.rmSync(path.join(bdir, f));
  fs.writeFileSync(path.join(bdir, `logo.${ext}`), buffer);
  const file = path.join(dir, 'project.json');
  const project = readJson(file, {});
  project.branding = { ...project.branding, logo: `branding/logo.${ext}`, logoVersion: Date.now() };
  writeJson(file, project);
  return getProject(id);
};
export const removeLogo = (id) => {
  const dir = projectDir(id);
  const file = path.join(dir, 'project.json');
  const project = readJson(file, {});
  const logo = project.branding?.logo;
  if (logo && /^branding\/logo\.\w+$/.test(logo)) fs.rmSync(path.join(dir, logo), { force: true });
  project.branding = { ...project.branding, logo: null };
  writeJson(file, project);
  return getProject(id);
};

// A sprint is an entry in environments.json: its key is the environment name (used in URLs and runs),
// `sprint` is its display name, plus optional dates and the portal URLs. Stories point at it from
// status.json → sprint.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const setStoriesSprint = (dir, from, to) => {
  for (const key of dirs(path.join(dir, 'stories'))) {
    const file = path.join(dir, 'stories', key, 'status.json');
    const st = readJson(file);
    if (st && st.sprint === from) { st.sprint = to; writeJson(file, st); }
  }
};
export const saveEnvironment = (id, { name, from, sprint, startDate, endDate, urls, makeCurrent }) => {
  const dir = projectDir(id);
  name = String(name || '').trim();
  if (!ENV_NAME.test(name)) throw new HttpError(400, 'Environment name can use letters, numbers, dot, dash and underscore');
  if (!String(sprint || '').trim()) throw new HttpError(400, 'Sprint name is required');
  for (const d of [startDate, endDate]) if (d && !DATE.test(d)) throw new HttpError(400, 'Dates must look like 2026-12-10');
  if (startDate && endDate && endDate < startDate) throw new HttpError(400, 'The end date is before the start date');
  const project = readJson(path.join(dir, 'project.json'), {});
  for (const u of Object.values(urls || {})) {
    if (u && !/^https?:\/\/[^\s]+$/i.test(String(u).trim())) throw new HttpError(400, `"${u}" is not a valid URL`);
  }
  const file = path.join(dir, 'environments.json');
  const envs = readJson(file, { current: null, environments: {} });
  const renaming = from && from !== name;
  if (from && !envs.environments[from]) throw new HttpError(404, `Sprint "${from}" not found`);
  if ((renaming || !from) && envs.environments[name]) throw new HttpError(409, `An environment named "${name}" already exists`);
  const entry = { sprint: String(sprint).trim(), ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}), ...urlsFor(project.portals || [], urls) };
  if (renaming) {
    // Keep the order of sprints when renaming.
    envs.environments = Object.fromEntries(Object.entries(envs.environments).map(([k, v]) => (k === from ? [name, entry] : [k, v])));
    if (envs.current === from) envs.current = name;
    setStoriesSprint(dir, from, name);
  } else envs.environments[name] = entry;
  if (makeCurrent || !envs.current) envs.current = name;
  writeJson(file, envs);
  return envs;
};
export const setCurrentEnvironment = (id, name) => {
  const file = path.join(projectDir(id), 'environments.json');
  const envs = readJson(file, { current: null, environments: {} });
  if (!envs.environments[name]) throw new HttpError(404, `Environment "${name}" not found`);
  envs.current = name;
  writeJson(file, envs);
  return envs;
};
// Removes the sprint and its URLs. Its stories (and their runs) stay; they become "No sprint".
export const deleteEnvironment = (id, name) => {
  const dir = projectDir(id);
  const file = path.join(dir, 'environments.json');
  const envs = readJson(file, { current: null, environments: {} });
  if (!envs.environments[name]) throw new HttpError(404, `Sprint "${name}" not found`);
  delete envs.environments[name];
  if (envs.current === name) envs.current = Object.keys(envs.environments).at(-1) || null;
  writeJson(file, envs);
  setStoriesSprint(dir, name, null);
  return envs;
};
export const setStoryPlatforms = (id, key, platforms) => {
  const dir = storyDir(id, key);
  const list = cleanPlatforms(platforms);
  if (!list.length) throw new HttpError(400, 'Pick at least one platform');
  const file = path.join(dir, 'status.json');
  const st = readJson(file, {});
  st.platforms = list;
  st.platform = list.join(', ');
  st.updatedAt = new Date().toISOString();
  writeJson(file, st);
  return getStory(id, key);
};
export const setStorySprint = (id, key, sprint) => {
  const dir = storyDir(id, key);
  const envs = readJson(path.join(projectDir(id), 'environments.json'), { environments: {} });
  if (sprint && !envs.environments[sprint]) throw new HttpError(400, `Sprint "${sprint}" not found`);
  const file = path.join(dir, 'status.json');
  const st = readJson(file, {});
  st.sprint = sprint || null;
  st.updatedAt = new Date().toISOString();
  writeJson(file, st);
  return getStory(id, key);
};

// Xray import CSV for one story, a sprint's stories, or the whole project.
export const xrayCsv = (id, { key, sprint, only } = {}) => {
  const dir = projectDir(id);
  const keys = key ? [path.basename(storyDir(id, key))]
    : dirs(path.join(dir, 'stories')).filter((k) => STORY_KEY.test(k))
      .filter((k) => sprint === undefined || (readJson(path.join(dir, 'stories', k, 'status.json'), {}).sprint || '') === (sprint || ''))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const stories = keys.map((k) => ({ key: k, cases: readJson(path.join(dir, 'stories', k, 'test-design.json'), {}).cases || [] }));
  return buildXrayCsv(stories, { only });
};

// ---------- story editing (Phase 3) ----------
const INPUT_EXT = /\.(png|jpe?g|webp|gif|pdf|txt|md|csv|html?)$/i;
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const cleanFileName = (name) => {
  const base = path.basename(String(name || '')).replace(/[^A-Za-z0-9._ -]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!base || base.startsWith('.') || !INPUT_EXT.test(base)) throw new HttpError(400, 'Allowed inputs: images (png, jpg, webp, gif), PDF, HTML, txt, md, csv');
  return base;
};
const uniqueName = (dir, name) => {
  const ext = path.extname(name);
  const stem = name.slice(0, -ext.length);
  let candidate = name;
  for (let i = 2; fs.existsSync(path.join(dir, candidate)); i++) candidate = `${stem} (${i})${ext}`;
  return candidate;
};
const touch = (dir) => {
  const file = path.join(dir, 'status.json');
  const st = readJson(file, {});
  st.updatedAt = new Date().toISOString();
  writeJson(file, st);
};

export const addInput = (id, key, name, buffer) => {
  const dir = path.join(storyDir(id, key), 'inputs');
  fs.mkdirSync(dir, { recursive: true });
  if (!buffer?.length) throw new HttpError(400, 'File is empty');
  const file = uniqueName(dir, cleanFileName(name));
  fs.writeFileSync(path.join(dir, file), buffer);
  touch(path.dirname(dir));
  return { name: file, size: buffer.length };
};
export const deleteInput = (id, key, name) => {
  const file = path.join(storyDir(id, key), 'inputs', cleanFileName(name));
  if (!fs.existsSync(file)) throw new HttpError(404, 'File not found');
  fs.unlinkSync(file);
  return { ok: true };
};

export const saveStoryMd = (id, key, content) => {
  const dir = storyDir(id, key);
  fs.writeFileSync(path.join(dir, 'story.md'), String(content ?? ''));
  touch(dir);
  return { ok: true };
};

const list = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => String(x).trim()).filter(Boolean);
const oneLine = (s) => String(s || '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
export const saveDesign = (id, key, { cases }) => {
  const dir = storyDir(id, key);
  if (!Array.isArray(cases)) throw new HttpError(400, 'cases must be a list');
  const seen = new Set();
  const clean = cases.map((c, i) => {
    const cid = String(c.id || '').trim() || `${key}-TC${i + 1}`;
    if (seen.has(cid)) throw new HttpError(400, `Duplicate test case id ${cid}`);
    seen.add(cid);
    // The type is kept as the title's prefix too ("Negative: Verify that ..."), as Xray shows it.
    const type = CASE_TYPES.includes(c.type) ? c.type : typeFromTitle(c.title) || '';
    return {
      id: cid,
      type,
      title: titleWithType(type, oneLine(c.title)),
      requirement: String(c.requirement || '').replace(/\r\n?/g, '\n').trim(),
      source: ['xray', 'story-scenario', 'added'].includes(c.source) ? c.source : 'added',
      portal: String(c.portal || '').trim(),
      role: String(c.role || '').trim(),
      platform: cleanPlatforms(c.platform)[0] || '', // which of the story's platforms this case runs on
      preconditions: list(c.preconditions),
      steps: list(c.steps),
      expected: String(c.expected || '').trim(),
      video: !!c.video,
      approved: !!c.approved,
    };
  });
  const allApproved = clean.length > 0 && clean.every((c) => c.approved);
  const prev = readJson(path.join(dir, 'test-design.json'), {});
  writeJson(path.join(dir, 'test-design.json'), {
    approved: allApproved,
    approvedAt: allApproved ? prev.approvedAt || new Date().toISOString() : null,
    cases: clean,
  });
  const st = readJson(path.join(dir, 'status.json'), {});
  const stage = st.stage || 'intake';
  if (allApproved && ['intake', 'design'].includes(stage)) st.stage = 'ready';
  if (!allApproved && stage === 'ready') st.stage = 'design';
  st.updatedAt = new Date().toISOString();
  writeJson(path.join(dir, 'status.json'), st);
  return getStory(id, key);
};

// Manual stage moves the user can make from the app (execution stages are set by runs).
export const setStage = (id, key, stage) => {
  const dir = storyDir(id, key);
  const st = readJson(path.join(dir, 'status.json'), {});
  const from = st.stage || 'intake';
  const allowed = { intake: ['design'], design: ['intake'], ready: ['design'] };
  if (!(allowed[from] || []).includes(stage)) throw new HttpError(400, `Can't move a story from ${from} to ${stage} here`);
  st.stage = stage;
  st.updatedAt = new Date().toISOString();
  writeJson(path.join(dir, 'status.json'), st);
  return getStory(id, key);
};
