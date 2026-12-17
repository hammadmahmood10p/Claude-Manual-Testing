// QA Workbench local server. Binds to 127.0.0.1 only and serves the API, live events, run evidence
// (reports, screenshots, videos) and the built UI.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { fileURLToPath } from 'node:url';
import * as ws from './workspace.mjs';
import { secretStatus, setSecrets } from './secrets.mjs';
import { engineStatus, smokeState, startSmoke } from './engine.mjs';
import * as agent from './agent.mjs';
import * as runs from './runs.mjs';
import * as bugs from './bugs.mjs';
import * as knowledge from './knowledge.mjs';
import * as proto_ from './prototypes.mjs';
import { scanBannedWords } from './checks.mjs';

const PORT = Number(process.env.QA_WORKBENCH_PORT || 4780);
const PROTO_PORT = Number(process.env.QA_WORKBENCH_PROTO_PORT || PORT + 1);
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist');
const app = express();

// Reject requests whose Host isn't local (DNS rebinding), and require a custom header on writes so
// other websites open in the browser can't post to this server (cross-origin requests can't set it
// without a CORS preflight, which this server never approves).
app.use((req, res, next) => {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return res.status(403).send('Forbidden');
  if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-qa-workbench'] !== '1') return res.status(403).json({ error: 'Forbidden' });
  next();
});
app.use(express.json({ limit: '2mb' }));

// ---------- live events (Server-Sent Events) ----------
const clients = new Set();
const emit = (type, data) => {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
};
app.get('/api/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  res.write('event: hello\ndata: {}\n\n');
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { clearInterval(ping); clients.delete(res); });
});

// Workspace file changes (from the app, VS Code or anything else) become "changed" events.
const pending = new Map();
const watch = (dir, toEvent) => {
  try {
    fs.watch(dir, { recursive: true }, (_e, file) => {
      if (!file) return;
      const ev = toEvent(String(file).replace(/\\/g, '/'));
      if (!ev) return;
      const k = JSON.stringify(ev);
      clearTimeout(pending.get(k));
      pending.set(k, setTimeout(() => { pending.delete(k); emit('changed', ev); }, 250));
    });
  } catch (e) { console.warn(`Not watching ${dir}: ${e.message}`); }
};
watch(ws.PROJECTS_DIR, (f) => {
  if (f.endsWith('.tmp')) return null;
  const [project, area, key] = f.split('/');
  return { scope: 'project', project, story: area === 'stories' ? key || null : null };
});
fs.watch(ws.ROOT, (_e, file) => {
  if (file === 'user.json') emit('changed', { scope: 'user' });
  if (file === '.env') emit('changed', { scope: 'secrets' });
});

// ---------- API ----------
const route = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong on the server' });
    if (!e.status) console.error(e);
  }
};

app.get('/api/user', route(() => ws.getUser()));
app.put('/api/user', route((req) => ws.saveUser(req.body)));
app.get('/api/engine', route((req) => engineStatus(req.query.refresh === '1')));

// Guides in docs/ (the same files are read in VS Code).
const DOCS = [
  { id: 'setup-guide', title: 'Setup guide', summary: 'Install and set up, step by step' },
  { id: 'how-it-works', title: 'How it works', summary: 'What was built, with flow diagrams' },
  { id: 'vscode-guide', title: 'Working in VS Code', summary: 'The same workflow with prompts' },
  { id: 'git-setup-guide', title: 'Setting up from Git', summary: 'Clone the workspace and use it for your project' },
];
const DOCS_DIR = path.join(ws.ROOT, 'docs');
app.get('/api/docs', route(() => DOCS.filter((d) => fs.existsSync(path.join(DOCS_DIR, `${d.id}.md`)))));
app.get('/api/docs/:id', route((req) => {
  const d = DOCS.find((x) => x.id === req.params.id);
  const file = d && path.join(DOCS_DIR, `${d.id}.md`);
  if (!d || !fs.existsSync(file)) throw new ws.HttpError(404, 'No such guide');
  return { ...d, file: `${d.id}.md`, text: fs.readFileSync(file, 'utf8'), updatedAt: fs.statSync(file).mtime.toISOString() };
}));

app.get('/api/projects', route(() => ws.listProjects()));
app.post('/api/projects', route((req) => { const p = ws.createProject(req.body); knowledge.ensureKnowledge(p.id); return p; }));
app.get('/api/projects/:id', route((req) => {
  const p = ws.getProject(req.params.id);
  return { ...p, secrets: secretStatus(p.project) };
}));
app.patch('/api/projects/:id', route((req) => ws.updateProject(req.params.id, req.body)));
app.put('/api/projects/:id/secrets', route((req) => {
  const { project } = ws.getProject(req.params.id);
  setSecrets(project, req.body);
  return { secrets: secretStatus(project) };
}));

app.put('/api/projects/:id/logo', express.raw({ type: () => true, limit: ws.MAX_LOGO_BYTES + 1024 }), route((req) => ws.setLogo(req.params.id, req.headers['content-type'], req.body)));
app.delete('/api/projects/:id/logo', route((req) => ws.removeLogo(req.params.id)));
app.put('/api/projects/:id/environments', route((req) => ws.saveEnvironment(req.params.id, req.body)));
app.post('/api/projects/:id/environments/current', route((req) => ws.setCurrentEnvironment(req.params.id, req.body.name)));
app.delete('/api/projects/:id/environments/:name', route((req) => ws.deleteEnvironment(req.params.id, req.params.name)));

// Xray import CSV: one story (?key=), a sprint's stories (?sprint=<env>, empty = no sprint) or all.
// ?excel=1 adds a byte order mark so Excel shows quotes and dashes correctly; Xray doesn't need it.
app.get('/api/projects/:id/xray.csv', (req, res) => {
  try {
    const { key, sprint, excel, only } = req.query;
    const { csv } = ws.xrayCsv(req.params.id, { key: key || undefined, sprint: key ? undefined : sprint, only: ['provided', 'designed'].includes(only) ? only : undefined });
    const p = ws.getProject(req.params.id);
    const label = key || [p.name, sprint === undefined ? 'All-stories' : p.environments.environments[sprint]?.sprint || sprint || 'No-sprint', 'Xray'].join('_');
    const name = `${String(label).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-')}${only === 'provided' ? '_Provided' : only === 'designed' ? '_Designed' : ''}${excel === '1' ? '_Excel' : ''}.csv`;
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` });
    res.send((excel === '1' ? '﻿' : '') + csv);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not build the CSV' });
    if (!e.status) console.error(e);
  }
});

app.get('/api/projects/:id/stories', route((req) => ws.listStories(req.params.id)));
app.post('/api/projects/:id/stories', route((req) => {
  const s = ws.createStory(req.params.id, req.body);
  // Workflow notes become an input, and the assistant files their reusable parts into App knowledge.
  const notes = String(req.body.notes || '').trim();
  if (notes) {
    ws.addInput(req.params.id, s.key, 'workflow-notes.md', Buffer.from(`# Workflow notes (from the tester)\n\n${notes}\n`, 'utf8'));
    try { agent.send(req.params.id, s.key, { action: 'learn' }, emit); } catch { /* Claude Code missing: notes are still saved */ }
  }
  return s;
}));

// App knowledge (projects/<id>/knowledge.md) and read-only exploration sessions that add to it.
app.get('/api/projects/:id/knowledge', route((req) => knowledge.listKnowledge(req.params.id)));
app.post('/api/projects/:id/knowledge', route((req) => knowledge.saveEntry(req.params.id, null, req.body || {})));
app.put('/api/projects/:id/knowledge/:name', route((req) => knowledge.saveEntry(req.params.id, req.params.name, req.body || {})));
app.delete('/api/projects/:id/knowledge/:name', route((req) => knowledge.deleteEntry(req.params.id, req.params.name)));
const explore = (req) => [req.params.id, runs.EXPLORE];
app.get('/api/projects/:id/explore', route((req) => runs.runState(...explore(req))));
app.post('/api/projects/:id/explore', route((req) => runs.startExplore(req.params.id, req.body || {}, emit, PORT)));
app.post('/api/projects/:id/explore/pause', route((req) => runs.setPaused(...explore(req), true)));
app.post('/api/projects/:id/explore/resume', route((req) => runs.setPaused(...explore(req), false)));
app.post('/api/projects/:id/explore/stop', route((req) => runs.stopRun(...explore(req))));
app.post('/api/projects/:id/explore/gates/:gid', route((req) => { runs.decide(...explore(req), req.params.gid, req.body); return runs.runState(...explore(req)); }));
app.get('/api/projects/:id/stories/:key', route((req) => ({
  ...ws.getStory(req.params.id, req.params.key),
  wording: scanBannedWords(ws.storyDir(req.params.id, req.params.key)),
  agent: agent.agentState(req.params.id, req.params.key),
  run: runs.runState(req.params.id, req.params.key),
})));
app.put('/api/projects/:id/stories/:key/inputs/:name',
  express.raw({ type: () => true, limit: ws.MAX_INPUT_BYTES }),
  route((req) => ws.addInput(req.params.id, req.params.key, req.params.name, req.body)));
app.post('/api/projects/:id/stories/:key/inputs-text', route((req) => {
  const text = String(req.body.text || '').trim();
  if (!text) throw new ws.HttpError(400, 'Nothing to save');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  return ws.addInput(req.params.id, req.params.key, req.body.name || `pasted-${stamp}.md`, Buffer.from(text, 'utf8'));
}));
app.delete('/api/projects/:id/stories/:key/inputs/:name', route((req) => ws.deleteInput(req.params.id, req.params.key, req.params.name)));
app.put('/api/projects/:id/stories/:key/story-md', route((req) => ws.saveStoryMd(req.params.id, req.params.key, req.body.content)));
app.put('/api/projects/:id/stories/:key/platforms', route((req) => ws.setStoryPlatforms(req.params.id, req.params.key, req.body.platforms)));
app.put('/api/projects/:id/stories/:key/sprint', route((req) => ws.setStorySprint(req.params.id, req.params.key, req.body.sprint)));
app.put('/api/projects/:id/stories/:key/design',route((req) => ws.saveDesign(req.params.id, req.params.key, req.body)));
app.post('/api/projects/:id/stories/:key/stage', route((req) => ws.setStage(req.params.id, req.params.key, req.body.stage)));

app.get('/api/projects/:id/stories/:key/chat', route((req) => agent.readChat(req.params.id, req.params.key)));
app.get('/api/projects/:id/stories/:key/agent', route((req) => agent.agentState(req.params.id, req.params.key)));
app.post('/api/projects/:id/stories/:key/agent', route((req) => agent.send(req.params.id, req.params.key, req.body, emit)));
app.post('/api/projects/:id/stories/:key/agent/stop', route((req) => agent.stop(req.params.id, req.params.key, emit)));

// Clickable prototypes: a per-project library (usually one per sprint), linked to stories and reviewed
// against their requirements in a browser session (runs.startPrototypeReview).
const story = (req) => [req.params.id, req.params.key];
const proto = (req) => [req.params.id, req.params.pid];
const MAX_UPLOAD = Math.max(proto_.MAX_PROTO_FILE, 200 * 1024 * 1024);
app.get('/api/projects/:id/prototypes', route((req) => ({ port: PROTO_PORT, prototypes: proto_.listPrototypes(req.params.id) })));
app.post('/api/projects/:id/prototypes', route((req) => proto_.createPrototype(req.params.id, req.body || {})));
app.patch('/api/projects/:id/prototypes/:pid', route((req) => proto_.updatePrototype(...proto(req), req.body || {})));
app.delete('/api/projects/:id/prototypes/:pid', route((req) => proto_.deletePrototype(...proto(req))));
// One file per request, at its path inside the prototype (?path=css/site.css); or a whole .zip.
app.put('/api/projects/:id/prototypes/:pid/file', express.raw({ type: () => true, limit: proto_.MAX_PROTO_FILE }),
  route((req) => proto_.addPrototypeFile(...proto(req), String(req.query.path || ''), req.body)));
app.put('/api/projects/:id/prototypes/:pid/zip', express.raw({ type: () => true, limit: MAX_UPLOAD }),
  route((req) => proto_.addPrototypeZip(...proto(req), req.body)));
app.get('/api/projects/:id/stories/:key/prototypes', route((req) => ({ port: PROTO_PORT, ...proto_.storyPrototypes(...story(req)) })));
app.put('/api/projects/:id/stories/:key/prototypes', route((req) => ({ port: PROTO_PORT, ...proto_.setStoryPrototypes(...story(req), req.body?.prototypes) })));
const review = (req) => [req.params.id, runs.reviewKey(req.params.key)];
app.get('/api/projects/:id/stories/:key/prototype-review', route((req) => runs.runState(...review(req))));
app.post('/api/projects/:id/stories/:key/prototype-review', route((req) => {
  const linked = proto_.storyPrototypes(...story(req)).linked;
  const only = Array.isArray(req.body?.ids) && req.body.ids.length ? linked.filter((p) => req.body.ids.includes(p.id)) : linked;
  return runs.startPrototypeReview(...story(req), only, emit, PORT, PROTO_PORT);
}));
app.post('/api/projects/:id/stories/:key/prototype-review/pause', route((req) => runs.setPaused(...review(req), true)));
app.post('/api/projects/:id/stories/:key/prototype-review/resume', route((req) => runs.setPaused(...review(req), false)));
app.post('/api/projects/:id/stories/:key/prototype-review/stop', route((req) => runs.stopRun(...review(req))));
app.post('/api/projects/:id/stories/:key/prototype-review/gates/:gid', route((req) => { runs.decide(...review(req), req.params.gid, req.body); return runs.runState(...review(req)); }));

// Test runs (web execution).
app.get('/api/projects/:id/stories/:key/run', route((req) => runs.runState(...story(req))));
app.post('/api/projects/:id/stories/:key/runs', route((req) => runs.startRun(...story(req), req.body, emit, PORT, PROTO_PORT)));
app.post('/api/projects/:id/stories/:key/run/pause', route((req) => runs.setPaused(...story(req), true)));
app.post('/api/projects/:id/stories/:key/run/resume', route((req) => runs.setPaused(...story(req), false)));
app.post('/api/projects/:id/stories/:key/run/stop', route((req) => runs.stopRun(...story(req))));
app.post('/api/projects/:id/stories/:key/run/gates/:gid', route((req) => { runs.decide(...story(req), req.params.gid, req.body); return runs.runState(...story(req)); }));
app.get('/api/projects/:id/stories/:key/runs/:run', route((req) => runs.getResults(...story(req), req.params.run)));
app.patch('/api/projects/:id/stories/:key/runs/:run/tests/:case', route((req) => runs.updateResult(...story(req), req.params.run, req.params.case, req.body)));
app.post('/api/projects/:id/stories/:key/runs/:run/report', route((req) => runs.rebuildReport(...story(req), req.params.run)));
// Report downloads for sharing: ?format=html (one self-contained file) | pdf | zip (report + evidence).
app.get('/api/projects/:id/stories/:key/runs/:run/download', async (req, res) => {
  try {
    const d = await runs.reportDownload(...story(req), req.params.run, String(req.query.format || 'html'));
    if (d.content !== undefined) {
      res.attachment(d.filename).type(d.type).send(d.content);
    } else {
      res.download(d.file, d.filename, () => { if (d.temp) fs.rm(d.file, { force: true }, () => {}); });
    }
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : 'The download could not be prepared' });
    if (!e.status) console.error(e);
  }
});

// Bug drafts (bugs.md).
app.get('/api/projects/:id/stories/:key/bugs', route((req) => bugs.listBugs(...story(req))));
app.post('/api/projects/:id/stories/:key/bugs', route((req) => bugs.saveBug(...story(req), null, req.body || {})));
app.put('/api/projects/:id/stories/:key/bugs/:bug', route((req) => bugs.saveBug(...story(req), req.params.bug, req.body || {})));
app.delete('/api/projects/:id/stories/:key/bugs/:bug', route((req) => bugs.deleteBug(...story(req), req.params.bug)));
app.get('/api/projects/:id/stories/:key/bugs/:bug/text', route((req) => bugs.bugText(...story(req), req.params.bug)));
app.post('/api/projects/:id/stories/:key/runs/:run/bugs', route((req) => bugs.draftFromRun(...story(req), req.params.run, req.body || {})));
app.post('/api/projects/:id/stories/:key/reveal', route((req) => bugs.reveal(...story(req), req.body?.path)));

// Called only by gate-mcp.mjs inside a run, with that run's token.
const runOf = (req) => runs.getRunByToken(req.params.run, String(req.headers['x-run-token'] || ''));
app.post('/api/internal/runs/:run/gates', route((req) => {
  const g = runs.openGate(runOf(req), req.body || {});
  return g.status === 'done' ? g.result : { pending: true, id: g.id };
}));
app.get('/api/internal/runs/:run/gates/:gid', route((req) => runs.waitGate(runOf(req), req.params.gid)));
app.post('/api/internal/runs/:run/evidence', route((req) => runs.saveEvidence(runOf(req), req.body || {})));
app.post('/api/internal/runs/:run/progress', route((req) => { runs.progress(runOf(req), req.body || {}); return { ok: true }; }));

app.get('/api/smoke', route(() => smokeState()));
app.post('/api/projects/:id/smoke', route((req) => startSmoke(req.params.id, req.body, emit)));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Evidence and reports from project folders (dotfiles such as .env are never served).
// HTML inputs (e.g. a clickable prototype attached to a story) open in a sandbox: their scripts run,
// but in an isolated origin that can't reach this app's API or storage.
app.use('/files/projects', (req, res, next) => {
  // Prototype libraries are only served on the prototype port, never in the app's own origin.
  if (/^\/[^/]+\/prototypes(\/|$)/i.test(decodeURIComponent(req.path))) return res.status(404).send('Not found');
  if (/\/inputs\/[^/]+\.html?$/i.test(decodeURIComponent(req.path)))res.set('Content-Security-Policy', 'sandbox allow-scripts allow-forms allow-popups');
  next();
});
app.use('/files/projects', express.static(ws.PROJECTS_DIR, { dotfiles: 'deny', index: false }));

// Built UI
if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false }));
  app.get(/^\/(?!api|files).*/, (req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

// Prototypes on their own port: http://localhost:<PROTO_PORT>/<project>/<prototype>/<page>. A different
// origin from the app, so a prototype's scripts (and its own storage) work normally but can't read or
// call the app's API. Read-only, local only.
const protoApp = express();
protoApp.disable('x-powered-by');
protoApp.use((req, res, next) => {
  const host = String(req.headers.host || '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return res.status(403).send('Forbidden');
  if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).send('Prototypes are read-only here');
  res.set('Cache-Control', 'no-store');
  next();
});
protoApp.use('/:project/:pid', (req, res, next) => {
  let dir;
  try { dir = proto_.siteDir(req.params.project, req.params.pid); } catch { return res.status(404).send('Prototype not found'); }
  express.static(dir, { dotfiles: 'deny', index: ['index.html', 'index.htm'] })(req, res, next);
});
protoApp.use((req, res) => res.status(404).send('Not found'));
protoApp.listen(PROTO_PORT, '127.0.0.1', () => console.log(`Prototypes served at http://localhost:${PROTO_PORT}`))
  .on('error', (e) => console.warn(`Prototypes can't be served on port ${PROTO_PORT}: ${e.message}`));

runs.recoverLocks();
const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`QA Workbench running at http://localhost:${PORT}`);
});
server.requestTimeout = 0; // gate long-polls
server.headersTimeout = 0;
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { agent.stopAll(); runs.stopAll(); setTimeout(() => process.exit(0), 300); });
