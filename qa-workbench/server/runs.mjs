// Web test runs started from the app. One long-lived Claude Code process per run, under the user's own
// login, with Playwright MCP (headed Chrome) and the app's gate server (gate-mcp.mjs). Every browser
// action passes through the gate: most are allowed at once, irreversible ones become Approve/Deny cards,
// and the hard rules (environment URLs only, wording, normal-looking recordings) are enforced here.
// The run writes results.json and evidence into its own run folder; the app builds the report at the end.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT, PROJECTS_DIR, storyDir, projectDir, readJson, writeJson, getUser, getProject, HttpError } from './workspace.mjs';
import { knowledgeRules, ensureKnowledge } from './knowledge.mjs';
import { claudePath } from './engine.mjs';
import { secretStatus, containsSecret } from './secrets.mjs';
import { findBanned } from './checks.mjs';
import { storyPrototypes } from './prototypes.mjs';

const GATE_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'gate-mcp.mjs');
const MODES = ['standard', 'strict', 'off'];
const STATUSES = ['Passed', 'Failed', 'Blocked', 'Not Executed'];
const runs = new Map(); // `${project}/${key}` -> latest run of that story (kept after it ends)
export const EXPLORE = '_explore'; // key of a project's exploration session (never a valid story key)
const byId = new Map(); // run id -> run

const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const trunc = (s, n = 80) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

const nextRunName = (runsDir) => {
  const prefix = today();
  let n = 1;
  while (fs.existsSync(path.join(runsDir, `${prefix}_${n}`))) n++;
  return `${prefix}_${n}`;
};

// ---------- gate rules ----------
const IRREVERSIBLE = /\b(submit|confirm|delete|remove|send|pay|purchase|buy|checkout|place order|approve|reject|decline|cancel (?:shift|booking|request|order)|book|publish|post|archive|deactivate|terminate|finali[sz]e|transfer|withdraw|refund|charge|invite|assign|accept|release|clock (?:in|out)|save|create|yes)\b/i;
const NEVER = {
  video_show_actions: 'Recordings must look like a normal screen recording; action callouts are not allowed.',
  video_chapter: 'Recordings must look like a normal screen recording; chapter cards are not allowed.',
  highlight: 'Highlights would show up on screen and in recordings; not allowed.',
  annotate: 'Annotations would show up on screen and in recordings; not allowed.',
};

const short = (tool) => tool.replace(/^mcp__playwright__browser_/, '');
const describe = (s, i = {}) => {
  const el = i.element || i.target || '';
  switch (s) {
    case 'navigate': return `Open ${i.url}`;
    case 'navigate_back': return 'Go back';
    case 'click': return `${i.doubleClick ? 'Double-click' : 'Click'} ${trunc(el)}`;
    case 'mouse_click_xy': return `Click at ${Math.round(i.x)}, ${Math.round(i.y)}`;
    case 'type': return `Type ${/^[A-Z0-9_]{3,}$/.test(i.text || '') ? i.text : `“${trunc(i.text, 50)}”`} into ${trunc(el, 50)}${i.submit ? ' and press Enter' : ''}`;
    case 'fill_form': return `Fill ${(i.fields || []).map((f) => f.name).join(', ')}`;
    case 'select_option': return `Select ${(i.values || []).join(', ')} in ${trunc(el, 50)}`;
    case 'press_key': return `Press ${i.key}`;
    case 'hover': return `Hover ${trunc(el)}`;
    case 'take_screenshot': return `Screenshot ${i.filename ? path.basename(i.filename) : ''}`.trim();
    case 'snapshot': return 'Read the page';
    case 'wait_for': return i.text ? `Wait for “${trunc(i.text, 50)}”` : i.textGone ? `Wait for “${trunc(i.textGone, 50)}” to disappear` : `Wait ${i.time}s`;
    case 'start_video': return 'Start screen recording';
    case 'stop_video': return 'Stop screen recording';
    case 'start_tracing': return 'Start trace';
    case 'stop_tracing': return 'Stop trace';
    case 'handle_dialog': return i.accept ? 'Accept the browser dialog' : 'Dismiss the browser dialog';
    case 'file_upload': return `Upload ${(i.paths || []).map((p) => path.basename(p)).join(', ') || 'nothing'}`;
    case 'evaluate': case 'run_code_unsafe': return 'Run a script in the page';
    case 'tabs': return `Tabs: ${i.action || 'list'}`;
    case 'close': return 'Close the browser';
    default: return s.replace(/_/g, ' ');
  }
};
const QUIET = new Set(['snapshot', 'console_messages', 'network_requests', 'tabs', 'wait_for', 'hide_highlight', 'video_hide_actions']);

const fileIn = (run, sub, filename, fallbackExt) => {
  const base = path.basename(String(filename || '')).replace(/[^A-Za-z0-9._-]+/g, '-') || `${sub}-${Date.now()}${fallbackExt}`;
  return path.join(run.dir, sub, base);
};

function classify(run, tool, input) {
  if (run.target === 'mobile') return classifyMobile(run, tool, input);
  if (!tool.startsWith('mcp__playwright__')) return { decision: 'deny', message: `${tool} is not available during a test run. Write only results.json and evidence inside the run folder.` };
  const s = short(tool);
  const label = describe(s, input);
  if (NEVER[s]) return { decision: 'deny', label, message: NEVER[s] };
  const rememberKey = `${s}:${String(input.element || input.target || input.url || '').toLowerCase().trim()}`;
  const ask = (reason) => (run.remember.has(rememberKey) ? { decision: 'allow', label } : { decision: 'ask', label, reason, rememberKey });

  if (s === 'navigate') {
    let host = '';
    try { host = new URL(input.url).host; } catch { return { decision: 'deny', label, message: 'Not a valid URL.' }; }
    if (input.url === 'about:blank' || run.hosts.includes(host)) return { decision: 'allow', label };
    return ask(`This address is outside the ${run.env} environment.`);
  }
  if (s === 'type' || s === 'fill_form' || s === 'select_option') {
    const text = s === 'type' ? input.text : s === 'fill_form' ? (input.fields || []).map((f) => f.value).join(' ') : (input.values || []).join(' ');
    const hits = findBanned(text);
    if (hits.length) return { decision: 'deny', label, message: `Wording rule: test data must not contain ${hits.map((h) => `"${h}"`).join(', ')}. Use realistic, human-looking data instead.` };
    if (s === 'type' && input.submit && run.mode === 'strict') return ask('Typing and pressing Enter can submit a form.');
    return { decision: 'allow', label };
  }
  if (s === 'take_screenshot') {
    const ext = `.${input.type || 'png'}`;
    return { decision: 'allow', label, input: { ...input, filename: fileIn(run, 'screenshots', input.filename, ext) } };
  }
  if (s === 'start_video') {
    const { cursor, ...rest } = input; // no animated cursor: recordings must look like a normal screen recording
    return { decision: 'allow', label, input: { ...rest, filename: fileIn(run, 'videos', input.filename, '.webm') } };
  }
  if (s === 'file_upload') {
    const paths = input.paths || [];
    if (paths.some((p) => /(^|[\\/])\.env/i.test(p))) return { decision: 'deny', label, message: 'Credential files can never be uploaded.' };
    const inStory = paths.every((p) => path.resolve(ROOT, p).startsWith(run.storyDir + path.sep));
    return inStory ? { decision: 'allow', label } : ask('This uploads a file from outside the story folder.');
  }
  if (run.mode === 'off') return { decision: 'allow', label };
  if (s === 'evaluate' || s === 'run_code_unsafe') return ask('Scripts can change the page or its data directly.');
  if (s === 'click') {
    if (run.mode === 'strict') return ask('You asked to approve every click.');
    return IRREVERSIBLE.test(`${input.element || ''}`) ? ask('This looks like an action that saves, sends or changes data.') : { decision: 'allow', label };
  }
  if (s === 'mouse_click_xy' && run.mode === 'strict') return ask('You asked to approve every click.');
  if (s === 'press_key' && input.key === 'Enter' && run.mode === 'strict') return ask('Enter can submit a form.');
  if (s === 'handle_dialog' && input.accept) return ask('Accepting a confirmation dialog usually completes an action.');
  return { decision: 'allow', label };
}

// ---------- state & events ----------
const publicGate = (g) => ({ id: g.id, kind: g.kind, label: g.label, reason: g.reason, tool: g.tool, detail: g.detail, question: g.question, options: g.options, status: g.status, result: g.public, createdAt: g.createdAt, canRemember: !!g.rememberKey });

const latestShot = (run) => {
  let best = null;
  for (const sub of ['_live', 'screenshots', '']) {
    let files = [];
    try { files = fs.readdirSync(path.join(run.dir, sub)); } catch { continue; }
    for (const f of files) {
      if (!/\.(png|jpe?g|webp)$/i.test(f)) continue;
      const m = fs.statSync(path.join(run.dir, sub, f)).mtimeMs;
      if (!best || m > best.m) best = { m, p: sub ? `${sub}/${f}` : f };
    }
  }
  return best ? { path: best.p, at: best.m } : null;
};

export function runState(project, key) {
  const run = runs.get(`${project}/${key}`);
  if (!run) return null;
  return {
    id: run.id, kind: run.kind || 'run', goal: run.goal, portal: run.portal, run: run.name, state: run.state, paused: run.paused, mode: run.mode, env: run.env,
    target: run.target || 'web', device: run.device || null,
    cases: run.cases, current: run.current, progress: run.progress,
    startedAt: run.startedAt, endedAt: run.endedAt, error: run.error, warnings: run.warnings, summary: run.summary,
    steps: run.steps.slice(-300),
    gates: [...run.gates.values()].filter((g) => g.status !== 'done' || Date.now() - g.doneAt < 4000).map(publicGate),
    shot: latestShot(run),
  };
}

const touchState = (run) => {
  clearTimeout(run.emitTimer);
  run.emitTimer = setTimeout(() => run.emit('run', { project: run.project, story: run.key, state: runState(run.project, run.key) }), 120);
};
const addStep = (run, text, extra = {}) => {
  run.steps.push({ at: Date.now(), text, ...extra });
  if (run.steps.length > 600) run.steps.splice(0, run.steps.length - 600);
  touchState(run);
};

const setStatus = (dir, patch) => {
  const file = path.join(dir, 'status.json');
  const st = readJson(file, {});
  Object.assign(st, patch, { updatedAt: new Date().toISOString() });
  writeJson(file, st);
};

// ---------- gates (called by gate-mcp.mjs) ----------
export function getRunByToken(id, token) {
  const run = byId.get(id);
  if (!run || !token || token.length !== run.token.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(run.token))) throw new HttpError(403, 'Forbidden');
  return run;
}

export function openGate(run, body) {
  const id = crypto.randomBytes(6).toString('hex');
  const g = { id, kind: body.kind === 'question' ? 'question' : 'tool', status: 'pending', createdAt: Date.now(), waiters: new Set() };
  if (run.state !== 'running') { g.status = 'done'; g.result = { allow: false, message: 'The run was stopped.', answer: 'The run was stopped. End now.' }; return g; }
  if (g.kind === 'question') {
    Object.assign(g, { label: 'Needs you', question: trunc(body.question, 1000), options: body.options || [] });
    addStep(run, `Question: ${trunc(body.question, 120)}`, { kind: 'question' });
  } else {
    const tool = String(body.tool || '');
    const input = body.input && typeof body.input === 'object' ? body.input : {};
    const c = classify(run, tool, input);
    Object.assign(g, { tool: short(tool), label: c.label || tool, reason: c.reason, rememberKey: c.rememberKey, input: c.input || input });
    if (short(tool) === 'navigate') g.detail = input.url;
    if (short(tool) === 'evaluate' || short(tool) === 'run_code_unsafe') g.detail = trunc(input.function || input.code, 400);
    if (c.decision !== 'ask') {
      const result = c.decision === 'allow' ? { allow: true, input: g.input } : { allow: false, message: c.message };
      const held = run.paused && c.decision === 'allow';
      if (!(c.quiet || QUIET.has(short(tool))) || c.decision === 'deny') addStep(run, c.decision === 'deny' ? `Blocked: ${g.label}` : held ? `On hold until you resume: ${g.label}` : g.label, { kind: c.decision === 'deny' ? 'blocked' : held ? 'control' : 'action', reason: c.message });
      // The screenshot file appears a moment after the action is allowed; refresh the live view then.
      if (c.decision === 'allow' && short(tool) === 'take_screenshot') for (const ms of [1500, 4000]) setTimeout(() => touchState(run), ms);
      // While paused, even allowed actions wait until Resume.
      if (!run.paused) { g.status = 'done'; g.result = result; g.doneAt = Date.now(); return g; }
      g.status = 'held'; g.held = result;
    } else {
      addStep(run, `Waiting for approval: ${g.label}`, { kind: 'approval' });
    }
  }
  run.gates.set(id, g);
  touchState(run);
  return g;
}

const finishGate = (run, g, result, pub) => {
  g.status = 'done'; g.result = result; g.public = pub; g.doneAt = Date.now();
  for (const w of g.waiters) w();
  touchState(run);
  setTimeout(() => { run.gates.delete(g.id); touchState(run); }, 4500);
};

export function waitGate(run, gid, ms = 20_000) {
  const g = run.gates.get(gid);
  if (!g) return Promise.resolve({ allow: false, message: 'Unknown request.' });
  if (g.status === 'done') return Promise.resolve(g.result);
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); g.waiters.delete(done); resolve(g.status === 'done' ? g.result : { pending: true, id: gid }); };
    const t = setTimeout(done, ms);
    g.waiters.add(done);
  });
}

export function decide(project, key, gid, { allow, remember, message, answer }) {
  const run = runs.get(`${project}/${key}`);
  const g = run?.gates.get(gid);
  if (!g || g.status === 'done') throw new HttpError(404, 'This request is no longer waiting');
  if (g.kind === 'question') {
    const a = String(answer || '').trim();
    if (!a) throw new HttpError(400, 'Type an answer');
    addStep(run, `You answered: ${trunc(a, 120)}`, { kind: 'answer' });
    return finishGate(run, g, { answer: a }, { answer: a });
  }
  if (allow) {
    if (remember && g.rememberKey) run.remember.add(g.rememberKey);
    addStep(run, `Approved: ${g.label}`, { kind: 'approved' });
    return finishGate(run, g, { allow: true, input: g.input }, { allow: true });
  }
  const why = String(message || '').trim();
  addStep(run, `Denied: ${g.label}${why ? ` (${trunc(why, 80)})` : ''}`, { kind: 'denied' });
  return finishGate(run, g, { allow: false, message: `The tester denied this action${why ? `: ${why}` : ''}. Do not retry it. Continue with what is still possible, or mark the case Blocked with the reason.` }, { allow: false });
}

export function progress(run, { caseId, status, result, note }) {
  if (!run.cases.includes(caseId)) return;
  if (status === 'started') { run.current = caseId; run.progress[caseId] = { status: 'running', startedAt: Date.now() }; addStep(run, `Started ${caseId}`, { kind: 'case' }); }
  if (status === 'finished') {
    const r = STATUSES.includes(result) ? result : null;
    run.progress[caseId] = { ...run.progress[caseId], status: 'finished', result: r, note: trunc(note, 200), endedAt: Date.now() };
    if (run.current === caseId) run.current = null;
    addStep(run, `${caseId}: ${r || 'finished'}${note ? ` · ${trunc(note, 100)}` : ''}`, { kind: 'case-done', result: r });
  }
  touchState(run);
}

export function setPaused(project, key, paused) {
  const run = runs.get(`${project}/${key}`);
  if (!run || run.state !== 'running') throw new HttpError(409, 'No run in progress');
  run.paused = !!paused;
  addStep(run, paused ? 'Paused by you' : 'Resumed', { kind: 'control' });
  if (!paused) for (const g of run.gates.values()) if (g.status === 'held') finishGate(run, g, g.held, null);
  return runState(project, key);
}

// ---------- prompt ----------
function runPrompt(run, project, design) {
  const env = getProject(project).environments.environments[run.env] || {};
  const p = run.projectJson;
  const portals = (p.portals || []).map((x) => `- ${x.name}: ${env[x.envKey] || '(no URL in this environment)'}`).join('\n');
  const creds = secretStatus(p).map((x) => `- ${x.name}: user ${x.user.name}${x.user.set ? '' : ' (NOT SET)'}, password ${x.pass.name}${x.pass.set ? '' : ' (NOT SET)'}`).join('\n');
  const list = run.cases.map((id) => { const c = design.cases.find((x) => x.id === id); return `- ${id}: ${c.title}${c.video ? ' [video]' : ''}`; }).join('\n');
  const runRel = rel(run.dir);
  return `Execute test run ${run.name} for story ${run.key}.
Run folder: ${runRel}/ - results.json there already lists the selected cases (status "Not Executed").
Environment: ${run.env}${env.sprint ? ` (${env.sprint})` : ''}. Use only these URLs:
${portals}
Credentials - type the secret NAME exactly as shown; it is replaced with the real value when typed. Never write values anywhere:
${creds}
Before starting, read projects/${project}/project.md (login notes, known issues), projects/${project}/knowledge.md (where pages are, workflows, test data) and the full cases in ${rel(run.storyDir)}/test-design.json.${prototypeGuide(run)}

Cases to execute, in this order:
${list}

For each case:
1. Call mcp__workbench__progress { caseId, status: "started" }.
2. If the case is marked [video]: browser_start_video { filename: "videos/<caseId>.webm" } before its first step and browser_stop_video right after its last step.
3. Follow its preconditions and steps in the browser like a careful human tester (a step such as "Go to Shift Dash" means: follow that entry's path in knowledge.md): one action at a time, check the page after each action (browser_snapshot), and use realistic, human-looking test data.
4. browser_take_screenshot { filename: "screenshots/<caseId>-<nn>-<what>.png" } at key checkpoints, always the final state, and any failure. Files are saved inside the run folder automatically.
5. Update that case in results.json right away: "status" (Passed | Failed | Blocked | Not Executed), "actual" (what you actually observed, factual and specific), "evidence": { "video": "videos/<caseId>.webm" when recorded, "screenshots": [ { "path": "screenshots/…", "caption": "…" } ] }. Paths are relative to the run folder.
6. If it Failed: add "defect": { "title", "severity" (Critical | Major | Minor | Trivial), "steps": [...], "expected", "actual" }. Then reproduce the failure once more with browser_start_video { filename: "videos/<caseId>-bug.webm" } and browser_start_tracing, stop both, and set evidence.video to the bug recording and evidence.trace to the trace path (relative to the run folder if it is inside it).
7. Call mcp__workbench__progress { caseId, status: "finished", result, note } with a one-line note.

Some actions (saving, submitting, confirming, deleting, opening other sites) wait for the tester's approval; just wait. If an action is denied, do not retry it; continue or mark the case Blocked with the reason. Use mcp__workbench__ask_user only when you are truly blocked (login fails, session expired, missing test data, a step is ambiguous, or unexpected behaviour needs a decision). Never use browser_video_show_actions, video chapters, highlights or annotations.
When every case is done, set "summary" in results.json (1-2 factual lines with the counts) and reply with the same short summary.`;
}

// The story's clickable prototype and its review, for test runs: the intended flows, screens and wording to
// compare the application against while executing (requirements and expected results still decide).
export function prototypeGuide(run) {
  const reviewed = fs.existsSync(path.join(run.storyDir, 'prototype-review.md'));
  const linked = run.prototypes || [];
  if (!reviewed && !linked.length) return '';
  const sd = rel(run.storyDir);
  const open = run.target === 'mobile'
    ? 'open it in a separate tab of the run\'s tab group (tabs_create_mcp), compare, then go back to the App Live tab (never close or reload App Live)'
    : 'open it in a new browser tab (browser_tabs new), compare, then close that tab and continue in the application tab';
  return `

Designs and flows: this story has a clickable prototype from the product owner. Keep its flows, screens and wording in mind for every case.
${reviewed ? `- Read ${sd}/prototype-review.md before the first case: how each requirement looks and behaves, the exact UI text, the screen flow, and the known differences and gaps. Its screenshots are in ${sd}/${run.reviewShots || 'prototype-review/<latest>/screenshots'}/: before each case, Read the ones for the screens that case touches.` : '- It has not been reviewed yet; open it when you need to see how a screen is meant to look.'}
${linked.length ? `- The prototype itself, if you need to see a screen or flow again: ${linked.map((p) => `${p.name}: ${p.url}${p.focus ? ` (for this story: ${p.focus})` : ''}`).join('; ')}. To look, ${open}.` : ''}
- While executing, compare each screen with the prototype: screen order and navigation, titles, labels, button and helper text, option lists and their order, which controls appear and when, empty, error and disabled states, and the overall layout.
- Pass or fail each case by its expected result and the requirements, not by the prototype. When the application differs from the prototype: if the requirements or the expected result say what is right, judge by them (a mismatch with them is a failure with a defect); otherwise the case result stands and you add the difference to "actual" as "Design difference: <screen>: prototype shows …, application shows …", take a screenshot of it, and mention it in the progress note. Never treat the prototype as the application under test.`.replace(/\n\n+/g, '\n\n').replace(/\n$/, '');
}

const systemPrompt = (run) => `You are executing approved manual test cases for ${run.tester} inside the QA Workbench app (project "${run.project}", story ${run.key}).
You can read workspace files and write only inside the run folder ${rel(run.dir)}/ (results.json and evidence) and the project's knowledge.md. ${run.target === 'mobile' ? 'The device is a BrowserStack App Live session in the tester\'s own Chrome, controlled through the Claude in Chrome tools.' : 'The browser is a real, visible Chrome window controlled through the Playwright tools.'}
Every browser action passes through the app; irreversible ones may wait for the tester's approval. All hard rules in CLAUDE.md apply: nothing typed into the application, test data, results or notes may mention Claude, AI, bots or automation, and everything must read as done by a human QA engineer.
Execute only the cases listed in the request; they are approved. Never edit test-design.json, story.md or status.json.

${knowledgeRules(run.project)}`;

// ---------- mobile (BrowserStack App Live in the tester's own Chrome, via Claude in Chrome) ----------
const CHROME = 'mcp__claude-in-chrome__';
const TAPS = new Set(['left_click', 'right_click', 'double_click', 'triple_click', 'left_click_drag']);
const MOBILE_QUIET = new Set(['screenshot', 'zoom', 'wait', 'hover', 'scroll_to', 'tabs_context_mcp', 'read_page', 'find', 'get_page_text', 'read_console_messages', 'read_network_requests']);
const ALWAYS_OK = new Set(['tabs_context_mcp', 'tabs_create_mcp', 'tabs_close_mcp', 'read_page', 'find', 'get_page_text', 'read_console_messages', 'read_network_requests', 'resize_window']);
const gifName = (run, f) => `qa-${run.id.slice(0, 8)}-${path.basename(String(f || 'recording')).replace(/\.gif$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-')}.gif`;

const describeMobile = (s, i = {}) => {
  const what = i.action_summary ? trunc(i.action_summary, 90) : null;
  if (s === 'computer') {
    switch (i.action) {
      case 'left_click': case 'double_click': case 'triple_click': case 'right_click': return what ? `Tap: ${what}` : `Tap at ${(i.coordinate || []).join(', ')}`;
      case 'left_click_drag': return what ? `Swipe: ${what}` : 'Swipe';
      case 'type': return `Type “${trunc(i.text, 50)}”`;
      case 'key': return `Press ${i.text}`;
      case 'scroll': return `Scroll ${i.scroll_direction || ''}`.trim();
      case 'screenshot': return 'Look at the device';
      case 'zoom': return 'Look closer at the device';
      case 'wait': return `Wait ${i.duration || ''}s`.trim();
      default: return String(i.action || 'computer').replace(/_/g, ' ');
    }
  }
  if (s === 'navigate') return `Open ${i.url}`;
  if (s === 'gif_creator') return { start_recording: 'Start screen recording', stop_recording: 'Stop screen recording', export: 'Save the recording', clear: 'Discard the recording' }[i.action] || 'Recording';
  if (s === 'tabs_context_mcp') return 'Check the tab group';
  if (s === 'tabs_create_mcp') return 'Open a tab in the group';
  if (s === 'tabs_close_mcp') return 'Close a tab in the group';
  if (s === 'form_input') return `Fill a field with “${trunc(i.value, 50)}”`;
  if (s === 'javascript_tool') return 'Run a script in the page';
  return s.replace(/_/g, ' ');
};

function classifyMobile(run, tool, input) {
  if (tool === 'ToolSearch') return { decision: 'allow', label: 'Load tools', quiet: true };
  if (!tool.startsWith(CHROME)) return { decision: 'deny', message: `${tool} is not available during a mobile run. Use the browser tools on the App Live tab and write only results.json and evidence.` };
  const s = tool.slice(CHROME.length);
  const label = describeMobile(s, input);
  const quiet = MOBILE_QUIET.has(s) || (s === 'computer' && MOBILE_QUIET.has(input.action));
  const rememberKey = `${s}:${input.action || ''}:${String(input.action_summary || input.url || '').toLowerCase().trim()}`;
  const ask = (reason) => (run.remember.has(rememberKey) ? { decision: 'allow', label } : { decision: 'ask', label, reason, rememberKey });
  const typed = s === 'computer' && input.action === 'type' ? input.text : s === 'form_input' ? input.value : null;
  if (typed != null) {
    const hits = findBanned(String(typed));
    if (hits.length) return { decision: 'deny', label, message: `Wording rule: test data must not contain ${hits.map((h) => `"${h}"`).join(', ')}. Use realistic, human-looking data instead.` };
    if (containsSecret(String(typed))) return { decision: 'deny', label: 'Type a credential', message: 'Credentials are never typed during a run. Ask the tester to log in (mcp__workbench__ask_user).' };
  }
  if (s === 'browser_batch') return { decision: 'deny', label: 'Batch of actions', message: 'Use one action at a time so each one is checked; take a fresh screenshot before every tap.' };
  if (ALWAYS_OK.has(s)) return { decision: 'allow', label, quiet };
  if (s === 'gif_creator') {
    if (input.action !== 'export') return { decision: 'allow', label };
    // Recordings must look like a normal screen recording: no watermark, labels, click marks or progress bar.
    const filename = gifName(run, input.filename);
    run.gifs.set(path.basename(String(input.filename || 'recording')).replace(/\.gif$/i, '').toLowerCase(), filename);
    return { decision: 'allow', label, input: { ...input, download: true, coordinate: undefined, filename, options: { ...(input.options || {}), showWatermark: false, showActionLabels: false, showClickIndicators: false, showProgressBar: false, showDragPaths: false } } };
  }
  if (s === 'navigate') {
    if (['back', 'forward'].includes(input.url)) return { decision: 'allow', label };
    let host = '';
    try { host = new URL(/^https?:/i.test(input.url) ? input.url : `https://${input.url}`).host; } catch { return { decision: 'deny', label, message: 'Not a valid URL.' }; }
    if (/(^|\.)browserstack\.com$/i.test(host) || run.hosts.includes(host)) return { decision: 'allow', label };
    return ask(`This address is outside BrowserStack and the ${run.env} environment.`);
  }
  if (s === 'computer') {
    if (input.action === 'screenshot' || input.action === 'zoom') return { decision: 'allow', label, quiet, input: { ...input, save_to_disk: true } };
    if (run.mode === 'off') return { decision: 'allow', label };
    if (TAPS.has(input.action)) {
      if (run.mode === 'strict') return ask('You asked to approve every tap.');
      if (!input.action_summary) return { decision: 'deny', label, message: 'Give every tap an action_summary that says what it does (e.g. "Taps Save on the shift form"), then try again.' };
      return IRREVERSIBLE.test(input.action_summary) ? ask('This looks like an action that saves, sends or changes data.') : { decision: 'allow', label };
    }
    if (input.action === 'key' && /enter|return/i.test(input.text || '') && run.mode === 'strict') return ask('Enter can submit a form.');
    return { decision: 'allow', label, quiet };
  }
  if (s === 'form_input') return { decision: 'allow', label };
  if (run.mode === 'off' && s === 'javascript_tool') return { decision: 'allow', label };
  if (s === 'javascript_tool' || s === 'file_upload' || s === 'upload_image') return ask('This can change the page or send a file.');
  return { decision: 'deny', label, message: `${s} is not used in test runs.` };
}

// Evidence from the extension: screenshots it saved to disk (temp folder) and GIFs it downloaded.
const realLower = (p) => { try { return fs.realpathSync.native(p).toLowerCase(); } catch { return path.resolve(p).toLowerCase(); } };
const downloadsDir = () => path.join(os.homedir(), 'Downloads');
const isExtensionShot = (p) => {
  const dir = path.dirname(p);
  return /^claude-chrome-screenshots-/i.test(path.basename(dir)) && realLower(path.dirname(dir)) === realLower(os.tmpdir()) && /\.(jpe?g|png|webp)$/i.test(p);
};

export async function saveEvidence(run, { source, name, caption } = {}) {
  if (run.target !== 'mobile') throw new HttpError(400, 'Only used in mobile runs');
  const src = String(source || '').trim();
  const isGif = /\.gif$/i.test(src) || /\.gif$/i.test(String(name || ''));
  let from;
  if (isGif) {
    const key = path.basename(src).replace(/\.gif$/i, '').toLowerCase();
    const expected = run.gifs.get(key) || gifName(run, src);
    from = path.join(downloadsDir(), expected);
    for (let i = 0; i < 20 && !fs.existsSync(from); i++) await new Promise((r) => setTimeout(r, 500)); // the download finishes a moment later
    if (!fs.existsSync(from)) throw new HttpError(404, `The recording ${expected} is not in the Downloads folder. Export it with gif_creator first (download: true), or tell the tester where Chrome saves downloads.`);
  } else {
    from = src === 'latest' ? run.lastSaved : path.resolve(src);
    if (!from || !isExtensionShot(from) || !fs.existsSync(from)) throw new HttpError(400, 'Pass the exact "saved to" path from a screenshot or zoom taken with save_to_disk: true.');
  }
  const ext = path.extname(from).toLowerCase();
  const base = path.basename(String(name || path.basename(from))).replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-') || `evidence-${Date.now()}`;
  const rel = `${isGif ? 'videos' : 'screenshots'}/${base}${ext}`;
  fs.mkdirSync(path.join(run.dir, path.dirname(rel)), { recursive: true });
  fs.copyFileSync(from, path.join(run.dir, rel));
  if (isGif) fs.rm(from, { force: true }, () => {});
  addStep(run, `Saved ${rel}${caption ? ` · ${trunc(caption, 80)}` : ''}`, { kind: 'file' });
  return { saved: rel, note: 'Use this path (relative to the run folder) in results.json.' };
}

// Keeps the live view's "latest screenshot" current from the extension's saved screenshots.
function trackSavedShots(run, m) {
  if (run.target !== 'mobile' || m.type !== 'user') return;
  for (const b of m.message?.content || []) {
    if (b.type !== 'tool_result') continue;
    const texts = (Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content || '') }]).filter((x) => x.type === 'text').map((x) => x.text);
    for (const t of texts) {
      const hit = t.match(/saved to:\s*(.+?\.(?:jpe?g|png|webp))/i);
      if (!hit || !isExtensionShot(hit[1].trim())) continue;
      run.lastSaved = hit[1].trim();
      try {
        fs.mkdirSync(path.join(run.dir, '_live'), { recursive: true });
        fs.copyFileSync(run.lastSaved, path.join(run.dir, '_live', `latest${path.extname(run.lastSaved)}`));
        touchState(run);
      } catch {}
    }
  }
}

function mobilePrompt(run, project, design) {
  const env = getProject(project).environments.environments[run.env] || {};
  const list = run.cases.map((id) => { const c = design.cases.find((x) => x.id === id); return `- ${id}: ${c.title}${c.video ? ' [video]' : ''}${c.role ? ` (as ${c.role})` : ''}`; }).join('\n');
  const roles = [...new Set(run.cases.map((id) => design.cases.find((x) => x.id === id)?.role).filter(Boolean))].join(', ') || 'the user the cases need';
  const urls = Object.entries(env).filter(([, v]) => /^https?:\/\//.test(v)).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  return `Execute test run ${run.name} for story ${run.key} on a mobile device: BrowserStack App Live in the tester's own Chrome, through the Claude in Chrome tools.
Run folder: ${rel(run.dir)}/ - results.json there already lists the selected cases (status "Not Executed").
Device / app build: ${run.device || 'as set up by the tester'}. Environment: ${run.env}${env.sprint ? ` (${env.sprint})` : ''}.${urls ? `\nEnvironment URLs (only if the app needs them):\n${urls}` : ''}
Before starting, read projects/${project}/project.md, projects/${project}/knowledge.md and the full cases in ${rel(run.storyDir)}/test-design.json.${prototypeGuide(run)}

Cases to execute, in this order:
${list}

Setting up the device. The tester starts App Live and logs in; never start, restart or end an App Live session yourself.
1. Call tabs_context_mcp with createIfEmpty true. It opens a Chrome window with an empty tab in a new tab group.
2. Call mcp__workbench__ask_user with question: "Chrome opened a new window with an empty tab in a coloured tab group. In that tab, start BrowserStack App Live with the app and device for this run${run.device ? ` (${run.device})` : ''}, or right-click your App Live tab and choose Add tab to group, then the new group. Log in to the app as ${roles}. Then choose Device ready." and options ["Device ready"].
3. Call tabs_context_mcp again and find the App Live tab. Take a screenshot and zoom on the phone to confirm the app is open. If it is not, ask the tester again and say what you see. Close the empty helper tab only once the App Live tab is in the group.

For each case:
1. Call mcp__workbench__progress { caseId, status: "started" }.
2. If the case is marked [video]: gif_creator start_recording on the App Live tab, then take a screenshot. At the end of the case: screenshot, gif_creator stop_recording, gif_creator export { download: true, filename: "<caseId>.gif" }, then mcp__workbench__save_evidence { source: "<caseId>.gif", name: "<caseId>.gif" }.
3. Follow its preconditions and steps like a careful human tester (a step such as "Go to <name>" means: follow that entry in knowledge.md). The phone is a video stream: read it with screenshot and zoom on the phone region and tap by coordinates. ALWAYS take a fresh screenshot immediately before any tap, and check again after every tap. Give every tap, swipe and key press an action_summary that says what it does (e.g. "Taps Save on the shift form"); actions that save or change data wait for the tester's approval. Use realistic, human-looking test data. Never type passwords or other credentials: if the app logs out, ask the tester to log in again.
4. Evidence at key checkpoints, always the final state and any failure: computer zoom on the phone region with save_to_disk true, then mcp__workbench__save_evidence { source: "<the saved path from that result>", name: "<caseId>-<nn>-<what>.jpg", caption }. It returns the path to use in results.json.
5. Update that case in results.json right away: "status" (Passed | Failed | Blocked | Not Executed), "actual" (what you actually observed, factual and specific), "evidence": { "video": "videos/<caseId>.gif" when recorded, "screenshots": [ { "path": "screenshots/…", "caption": "…" } ] }.
6. If it Failed: add "defect": { "title", "severity" (Critical | Major | Minor | Trivial), "steps": [...], "expected", "actual" }, then reproduce it once more while recording "<caseId>-bug.gif" (saved the same way) and set evidence.video to it. If BrowserStack's Logcat / device logs are visible, note relevant lines for the app in the defect's actual.
7. Call mcp__workbench__progress { caseId, status: "finished", result, note } with a one-line note.

Use mcp__workbench__ask_user when you are truly blocked (session expired, app logged out, missing test data, ambiguous step, unexpected behaviour). If an action is denied, do not retry it. Never use browser_batch. Leave the App Live session open when you finish.
When every case is done, set "summary" in results.json (1-2 factual lines with the counts) and reply with the same short summary.`;
}

// ---------- exploration (learn the app, read-only) ----------
function explorePrompt(run) {
  const env = getProject(run.project).environments.environments[run.env] || {};
  const portals = (run.projectJson.portals || []).filter((x) => !run.portal || x.id === run.portal);
  const creds = secretStatus(run.projectJson).map((x) => `- ${x.name}: user ${x.user.name}${x.user.set ? '' : ' (NOT SET)'}, password ${x.pass.name}${x.pass.set ? '' : ' (NOT SET)'}`).join('\n');
  const shots = `explore/${run.name}/screenshots`;
  return `Explore the application for project "${run.project}" and record what you learn in projects/${run.project}/knowledge.md.
What the tester wants learned:
${run.goal}

Environment: ${run.env}. Use only these URLs:
${portals.map((x) => `- ${x.name}: ${env[x.envKey] || '(no URL in this environment)'}`).join('\n')}
Credentials - type the secret NAME exactly as shown; it is replaced with the real value when typed. Never write values anywhere:
${creds}
Read projects/${run.project}/project.md (login notes) and knowledge.md first; don't re-explore what is already recorded and Confirmed.

How to explore:
1. Look only: log in, navigate, open menus, tabs, filters, searches and existing records. Never create, save, submit, assign, approve, delete or change anything. If learning something would need that, record what you saw up to that point and say so in the entry's Notes.
2. Work like a person learning the app: one action at a time, check the page after each action (browser_snapshot).
3. For each page or workflow that fits the goal, add or update a knowledge.md entry right away: Type, Portal, Status "Unverified", Source "Exploration ${today()}", the shortest reliable path from login (menu names and button labels exactly as shown), and Notes on what the page offers. Take browser_take_screenshot { filename: "screenshots/<entry-name-slug>.png" } of it and set **Screenshot:** ${shots}/<entry-name-slug>.png.
4. Use mcp__workbench__ask_user only when you are truly stuck (login fails, the goal is unclear, a choice is needed).
Finish with a short reply listing the entries you added or updated.`;
}

const exploreSystemPrompt = (run) => `You are helping ${run.tester} learn an application before testing it, inside the QA Workbench app (project "${run.project}"). This is a read-only exploration: nothing in the application may be created or changed.
You can read workspace files and write only projects/${run.project}/knowledge.md and files in ${rel(run.dir)}/. The browser is a real, visible Chrome window controlled through the Playwright tools; every browser action passes through the app, and actions that would change data wait for the tester's approval.
All hard rules in CLAUDE.md apply: nothing you type or write may mention Claude, AI, bots or automation.

${knowledgeRules(run.project)}`;

export function startExplore(project, { goal, env, portal, mode = 'standard' } = {}, emit, port) {
  const id = `${project}/${EXPLORE}`;
  const prev = runs.get(id);
  if (prev && prev.state !== 'done') throw new HttpError(409, 'An exploration is already running for this project');
  goal = String(goal || '').trim();
  if (goal.length < 8) throw new HttpError(400, 'Describe what to learn, e.g. "Where Shift Dash is and how to create a shift"');
  const { project: projectJson, environments } = getProject(project);
  const envName = env || environments.current;
  const envData = environments.environments?.[envName];
  if (!envData) throw new HttpError(400, 'Choose an environment first (Project > Environments)');
  if (!MODES.includes(mode)) throw new HttpError(400, 'Unknown approval mode');
  if (portal && !(projectJson.portals || []).some((x) => x.id === portal)) throw new HttpError(400, 'Unknown portal');
  ensureKnowledge(project);
  const base = path.join(projectDir(project), 'explore');
  const name = nextRunName(base);
  const dir = path.join(base, name);
  fs.mkdirSync(path.join(dir, 'screenshots'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'goal.md'), `# Exploration ${name}\n\nEnvironment: ${envName}${portal ? ` · Portal: ${portal}` : ''}\n\n${goal}\n`);
  const hosts = (projectJson.portals || []).map((p) => { try { return new URL(envData[p.envKey]).host; } catch { return null; } }).filter(Boolean);
  const user = getUser();
  const run = {
    id: crypto.randomBytes(8).toString('hex'), token: crypto.randomBytes(24).toString('hex'), kind: 'explore', goal, portal: portal || null,
    project, key: EXPLORE, name, dir, storyDir: dir, projectJson, env: envName, hosts, mode, port, emit,
    tester: user.name || 'the QA engineer', cases: [], progress: {}, current: null,
    state: 'starting', paused: false, stopping: false, steps: [], gates: new Map(), remember: new Set(), warnings: [],
    startedAt: Date.now(), endedAt: null, error: null, summary: null, child: null,
  };
  runs.set(id, run);
  byId.set(run.id, run);
  addStep(run, `Exploration ${name} on ${envName}`, { kind: 'control' });
  try {
    spawnRun(run);
    run.state = 'running';
    run.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: explorePrompt(run) } }) + '\n');
    addStep(run, 'Opening Chrome…', { kind: 'control' });
  } catch (e) {
    run.state = 'done'; run.error = e.message; run.endedAt = Date.now();
    throw e;
  }
  return runState(project, EXPLORE);
}

// ---------- prototype review (the story's clickable prototypes against its requirements) ----------
export const reviewKey = (key) => `_review~${key}`; // never a valid story key
const hasRequirements = (md) => {
  const sec = (String(md || '').replace(/<!--[\s\S]*?-->/g, '').match(/^##\s+Requirements[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m) || [])[1] || '';
  return sec.trim().length > 0 && !/<extracted from the inputs>/.test(sec);
};

function reviewPrompt(run) {
  const storyRel = rel(run.storyDir);
  const list = run.prototypes.map((p) => `- ${p.name}: ${p.url}${p.focus ? `\n  For this story: ${p.focus}` : ''}\n  Pages: ${p.pages.slice(0, 25).join(', ')}${p.pages.length > 25 ? ` (+${p.pages.length - 25} more)` : ''}`).join('\n');
  return `Review the clickable prototype${run.prototypes.length === 1 ? '' : 's'} for story ${run.storyKey} against its requirements, so the test design and the test run know how each requirement is meant to look and behave.
Prototypes (open only these addresses; they are local mock-ups with no real data, so clicking, typing and submitting anything in them is fine):
${list}
Read ${storyRel}/story.md first (requirements, scenarios, Xray cases, clarifications), then projects/${run.project}/project.md and knowledge.md.

How to review:
1. Open the prototype and find the screens this story's requirements are about. A prototype may cover the whole sprint: use the "For this story" note and the requirement wording to find the right part, and only note how you got there for the rest.
2. Go through the requirements one by one and try each like a careful tester: the main flow first, then what the requirement says must not happen, empty and invalid input, limits, cancelling and going back. One action at a time; check the page after each action (browser_snapshot).
3. browser_take_screenshot { filename: "screenshots/<nn>-<what>.png" } of each key screen and state (numbered in the order you saw them). Files are saved in the review folder ${rel(run.dir)}/ automatically.
4. Write ${storyRel}/prototype-review.md (replace it if it exists) in this layout:
   # Prototype review: ${run.storyKey}
   Prototype: <name and start page> · Reviewed ${today()} by ${run.tester} · Screenshots: prototype-review/${run.name}/screenshots/
   ## Summary
   (2-4 lines: what the prototype shows for this story, and counts: Matches / Differs / Not shown)
   ## By requirement
   ### <the requirement's own heading or first words>
   - **Prototype:** Matches | Differs | Not shown
   - **What it does:** the behaviour you saw, step by step where it matters
   - **Exact UI text:** labels, buttons, messages and validation text exactly as shown, in quotes
   - **Screens:** the screenshot file names
   - **Test notes:** what this means for testing (extra negative or edge checks the prototype reveals, data needed)
   ## Screens and flow
   (how the screens connect for this story: "Profile > Edit photo > Crop > Save", one line per path)
   ## Differences and gaps
   (each place where the prototype and the requirements disagree, or something the requirements need that the prototype doesn't show, or the prototype shows something the requirements never mention)
5. Add each difference or gap as a specific question at the end of "## Open questions" in story.md (skip any already asked; change nothing else in story.md).
6. App knowledge: you may add a screen or flow that clearly belongs to the real application as an entry with Status "Unverified", Source "Prototype · ${today()}" and a Note "Seen in the prototype; confirm in the application". Never mark anything Confirmed.
The requirements in story.md are the source of truth: never change them to match the prototype. Use mcp__workbench__ask_user only if you are truly stuck (the prototype doesn't load, or you can't tell which part is this story).
Reply with 2-4 short lines: counts of Matches / Differs / Not shown and how many open questions you added.`;
}

const reviewSystemPrompt = (run) => `You are helping ${run.tester} understand a story's clickable prototype before designing test cases, inside the QA Workbench app (project "${run.project}", story ${run.storyKey}).
You can read workspace files and write only ${rel(run.storyDir)}/prototype-review.md, ${rel(run.storyDir)}/story.md (only its Open questions section), files in ${rel(run.dir)}/ and the project's knowledge.md. The browser is a real, visible Chrome window controlled through the Playwright tools, showing local prototype pages only.
All hard rules in CLAUDE.md apply: nothing you type or write may mention Claude, AI, bots or automation; test data must look human-entered.
Never edit test-design.json or status.json.

${knowledgeRules(run.project)}`;

export function startPrototypeReview(project, key, prototypes, emit, port, protoPort) {
  const sdir = storyDir(project, key);
  const id = `${project}/${reviewKey(key)}`;
  const prev = runs.get(id);
  if (prev && prev.state !== 'done') throw new HttpError(409, 'A prototype review is already running for this story');
  if (!prototypes.length) throw new HttpError(400, 'Add a prototype to this story first');
  if (prototypes.some((p) => !p.entry)) throw new HttpError(400, `${prototypes.find((p) => !p.entry).name} has no HTML page to open`);
  if (!hasRequirements(fs.readFileSync(path.join(sdir, 'story.md'), 'utf8'))) throw new HttpError(400, 'Extract the requirements first: the review checks the prototype against them');
  const { project: projectJson, environments } = getProject(project);
  const base = path.join(sdir, 'prototype-review');
  const name = nextRunName(base);
  const dir = path.join(base, name);
  fs.mkdirSync(path.join(dir, 'screenshots'), { recursive: true });
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
  const user = getUser();
  const run = {
    id: crypto.randomBytes(8).toString('hex'), token: crypto.randomBytes(24).toString('hex'), kind: 'prototype', portal: null,
    goal: prototypes.map((p) => `${p.name}${p.focus ? ` (${p.focus})` : ''}`).join('\n'),
    project, key: reviewKey(key), storyKey: key, name, dir, storyDir: sdir, projectJson, env: environments.current || 'prototype',
    hosts: [`localhost:${protoPort}`, `127.0.0.1:${protoPort}`], mode: 'off', port, emit,
    prototypes: prototypes.map((p) => ({ ...p, url: `http://localhost:${protoPort}/${project}/${p.id}/${enc(p.entry)}` })),
    tester: user.name || 'the QA engineer', cases: [], progress: {}, current: null,
    state: 'starting', paused: false, stopping: false, steps: [], gates: new Map(), remember: new Set(), warnings: [],
    startedAt: Date.now(), endedAt: null, error: null, summary: null, child: null,
  };
  runs.set(id, run);
  byId.set(run.id, run);
  addStep(run, `Prototype review ${name}: ${prototypes.map((p) => p.name).join(', ')}`, { kind: 'control' });
  try {
    spawnRun(run);
    run.state = 'running';
    run.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: reviewPrompt(run) } }) + '\n');
    addStep(run, 'Opening Chrome…', { kind: 'control' });
  } catch (e) {
    run.state = 'done'; run.error = e.message; run.endedAt = Date.now();
    throw e;
  }
  return runState(project, run.key);
}

// ---------- process ----------
function spawnRun(run) {
  const cli = claudePath();
  if (!cli) throw new HttpError(503, 'Claude Code is not installed. See Profile & setup.');
  const mobile = run.target === 'mobile';
  const pw = readJson(path.join(ROOT, '.mcp.json'), {})?.mcpServers?.playwright;
  if (!pw && !mobile) throw new HttpError(500, 'The Playwright server is missing from .mcp.json in the workspace.');
  const pwArgs = [...(pw?.args || [])];
  const oi = pwArgs.indexOf('--output-dir');
  if (oi >= 0) pwArgs[oi + 1] = rel(run.dir); else pwArgs.push('--output-dir', rel(run.dir));
  const mcp = {
    mcpServers: {
      ...(mobile ? {} : { playwright: { ...pw, args: pwArgs } }),
      workbench: { command: process.execPath, args: [GATE_SCRIPT], env: { WORKBENCH_PORT: String(run.port), WORKBENCH_RUN: run.id, WORKBENCH_TOKEN: run.token } },
    },
  };
  const runRel = rel(run.dir);
  const storyRel = rel(run.storyDir);
  const reviewFiles = run.kind === 'prototype' ? [`Edit(${storyRel}/story.md)`, `Edit(${storyRel}/prototype-review.md)`, `Write(${storyRel}/prototype-review.md)`] : [];
  const sysPrompt = run.kind === 'explore' ? exploreSystemPrompt(run) : run.kind === 'prototype' ? reviewSystemPrompt(run) : systemPrompt(run);
  const args = [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--strict-mcp-config', '--mcp-config', JSON.stringify(mcp),
    ...(mobile ? ['--chrome'] : []),
    '--permission-prompt-tool', 'mcp__workbench__approve',
    '--allowedTools', 'Read', 'Glob', 'Grep', 'ToolSearch', `Edit(${runRel}/**)`, `Write(${runRel}/**)`, `Edit(projects/${run.project}/knowledge.md)`, `Write(projects/${run.project}/knowledge.md)`, ...reviewFiles, 'mcp__workbench__progress', 'mcp__workbench__ask_user', ...(mobile ? ['mcp__workbench__save_evidence'] : []),
    '--disallowedTools', 'Bash', 'PowerShell', 'WebFetch', 'WebSearch', 'Read(.env)', 'Read(**/.env)',
    '--append-system-prompt', sysPrompt,
  ];
  const env = { ...process.env, MCP_TOOL_TIMEOUT: String(24 * 3600_000) };
  delete env.ANTHROPIC_API_KEY; // always the user's own Claude login
  const child = spawn(cli, args, { cwd: ROOT, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  run.child = child;
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) { let m; try { m = JSON.parse(line); } catch { continue; } onMessage(run, m); }
  });
  let errBuf = '';
  child.stderr.on('data', (d) => { errBuf = (errBuf + d).slice(-2000); });
  child.on('close', (code) => {
    run.child = null;
    if (['running', 'starting'].includes(run.state)) finish(run, { error: run.stopping ? null : `The run stopped unexpectedly${code ? ` (exit ${code})` : ''}. ${errBuf.trim().split('\n').at(-1) || ''}`.trim() });
  });
}

function onMessage(run, m) {
  trackSavedShots(run, m);
  if (m.type === 'system' && m.subtype === 'init' && m.session_id) {
    run.sessionId = m.session_id;
    if (run.kind === 'explore') return;
    const file = path.join(run.storyDir, 'status.json');
    const st = readJson(file, {});
    st.sessions = st.sessions || [];
    if (!st.sessions.some((x) => x.id === m.session_id)) { st.sessions.push({ id: m.session_id, via: 'app', kind: run.kind === 'prototype' ? 'prototype-review' : 'run', run: run.name, startedAt: new Date().toISOString() }); writeJson(file, st); }
    const missing = (m.mcp_servers || []).filter((s) => s.status !== 'connected').map((s) => s.name);
    if (missing.length) addStep(run, `Could not start: ${missing.join(', ')}`, { kind: 'blocked' });
    return;
  }
  if (m.type === 'assistant') {
    for (const b of m.message?.content || []) {
      if (b.type === 'text' && b.text.trim()) { run.lastText = b.text.trim(); addStep(run, trunc(b.text, 300), { kind: 'note' }); }
      if (b.type === 'tool_use' && ['Write', 'Edit'].includes(b.name)) addStep(run, `Updated ${path.basename(String(b.input?.file_path || ''))}`, { kind: 'file' });
    }
  }
  if (m.type === 'result') {
    finish(run, { error: m.is_error ? (m.result || 'The run failed.') : null, text: m.result });
  }
}

function killTree(child) {
  if (!child) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else child.kill();
}

function finish(run, { error, text }) {
  if (!['running', 'starting'].includes(run.state)) return;
  run.state = 'finishing';
  run.paused = false;
  for (const g of run.gates.values()) if (g.status !== 'done') finishGate(run, g, { allow: false, message: 'The run was stopped.', answer: 'The run was stopped. End now.' }, null);
  if (run.child) { try { run.child.stdin.end(); } catch {} const c = run.child; setTimeout(() => killTree(c), 4000); }
  run.error = error || null;
  tidyRunFolder(run.dir);
  if (run.kind === 'explore') {
    run.summary = trunc(String(text || run.lastText || '').replace(/\*\*|`|^#+\s*/gm, ''), 900) || null;
    run.state = 'done'; run.endedAt = Date.now();
    addStep(run, run.stopping ? 'Exploration stopped by you' : error ? `Exploration ended with an error: ${trunc(error, 200)}` : 'Exploration finished. App knowledge is updated.', { kind: run.stopping || error ? 'blocked' : 'control' });
    return;
  }
  if (run.kind === 'prototype') {
    run.summary = trunc(String(text || run.lastText || '').replace(/\*\*|`|^#+\s*/gm, ''), 900) || null;
    const file = path.join(run.storyDir, 'prototype-review.md');
    if (!run.stopping && !error && !(fs.existsSync(file) && fs.statSync(file).mtimeMs >= run.startedAt)) run.warnings.push('prototype-review.md was not written. Ask the assistant, or review again.');
    const hits = fs.existsSync(file) ? findBanned(fs.readFileSync(file, 'utf8')) : [];
    if (hits.length) run.warnings.push(`Wording check: prototype-review.md mentions ${hits.map((h) => `“${h}”`).join(', ')}.`);
    run.state = 'done'; run.endedAt = Date.now();
    addStep(run, run.stopping ? 'Review stopped by you' : error ? `Review ended with an error: ${trunc(error, 200)}` : 'Review finished. See Prototype review on the Intake tab.', { kind: run.stopping || error ? 'blocked' : 'control' });
    return;
  }
  addStep(run, run.stopping ? 'Run stopped by you' : error ? `Run ended with an error: ${trunc(error, 200)}` : 'All cases done. Building the report…', { kind: run.stopping || error ? 'blocked' : 'control' });

  // Results check: wording rule and statuses.
  const resultsFile = path.join(run.dir, 'results.json');
  const results = readJson(resultsFile);
  if (!results || !Array.isArray(results.tests)) run.warnings.push('results.json is missing or not valid.');
  else {
    const hits = findBanned(JSON.stringify(results));
    if (hits.length) run.warnings.push(`Wording check: results.json mentions ${hits.map((h) => `“${h}”`).join(', ')}. Edit the results before sharing.`);
    if (results.summary) run.summary = trunc(results.summary, 600);
    const bad = results.tests.filter((t) => !STATUSES.includes(t.status)).map((t) => t.id);
    if (bad.length) run.warnings.push(`Unknown status on ${bad.join(', ')}.`);
  }

  if (!run.summary) run.summary = trunc(String(text || run.lastText || '').replace(/\*\*|`|^#+\s*/gm, ''), 600) || null;
  const done = (reportOk) => {
    if (results && !reportOk) run.warnings.push('The report could not be built. Use “Rebuild report”.');
    run.state = 'done';
    run.endedAt = Date.now();
    run.current = null;
    const complete = !error && !run.stopping;
    setStatus(run.storyDir, { lock: null, stage: complete ? 'done' : 'ready' });
    addStep(run, reportOk ? 'Report ready.' : 'Run finished.', { kind: 'control' });
  };
  if (!results) return done(false);
  buildReport(run.dir).then(done);
}

// Playwright's page snapshots and console logs are kept out of the way in _logs/.
function tidyRunFolder(dir) {
  try {
    for (const f of fs.readdirSync(dir)) {
      if (!/^(page|console)-.*.(yml|log)$/.test(f)) continue;
      fs.mkdirSync(path.join(dir, '_logs'), { recursive: true });
      fs.renameSync(path.join(dir, f), path.join(dir, '_logs', f));
    }
  } catch {}
}

export const buildReport = (dir) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'build-report.mjs'), dir], { cwd: ROOT, windowsHide: true });
  p.on('close', (code) => resolve(code === 0));
  p.on('error', () => resolve(false));
});

// ---------- public API ----------
export function startRun(project, key, { cases, env, mode = 'standard', force = false, target = 'web', device = '' } = {}, emit, port, protoPort) {
  if (!['web', 'mobile'].includes(target)) throw new HttpError(400, 'Unknown target');
  device = String(device || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const dir = storyDir(project, key);
  const id = `${project}/${key}`;
  const prev = runs.get(id);
  if (prev && prev.state !== 'done') throw new HttpError(409, 'A run is already in progress for this story');
  const { project: projectJson, environments } = getProject(project);
  const envName = env || environments.current;
  const envData = environments.environments?.[envName];
  if (!envData) throw new HttpError(400, 'Choose an environment first (Project > Environments)');
  if (!MODES.includes(mode)) throw new HttpError(400, 'Unknown approval mode');
  const design = readJson(path.join(dir, 'test-design.json'), { cases: [] });
  const selected = [...new Set((cases || []).map(String))];
  if (!selected.length) throw new HttpError(400, 'Select at least one test case');
  for (const cid of selected) {
    const c = (design.cases || []).find((x) => x.id === cid);
    if (!c) throw new HttpError(400, `Unknown test case ${cid}`);
    if (!c.approved) throw new HttpError(400, `${cid} is not approved. Only approved cases can be executed.`);
  }
  const status = readJson(path.join(dir, 'status.json'), {});
  const user = getUser();
  if (status.lock && !force) {
    throw new HttpError(409, `Locked by ${status.lock.by} via ${status.lock.via === 'app' ? 'the app' : 'VS Code'} since ${status.lock.since}`);
  }

  const runsDir = path.join(dir, 'runs');
  const name = nextRunName(runsDir);
  const runDir = path.join(runsDir, name);
  for (const sub of ['screenshots', 'videos', 'traces']) fs.mkdirSync(path.join(runDir, sub), { recursive: true });
  const ordered = (design.cases || []).filter((c) => selected.includes(c.id));
  writeJson(path.join(runDir, 'results.json'), {
    sprint: envData.sprint || '',
    date: today(),
    environment: envName,
    build: '',
    ...(target === 'mobile' ? { browser: `BrowserStack App Live${device ? ` · ${device}` : ''}` } : {}),
    story: { key, title: status.title || key },
    tester: user.name || '',
    summary: '',
    tests: ordered.map((c) => ({
      id: c.id, title: c.title, type: c.source === 'story-scenario' ? 'story-scenario' : 'test-case',
      portal: c.portal, role: c.role, preconditions: c.preconditions, steps: c.steps, expected: c.expected,
      actual: '', status: 'Not Executed', evidence: { screenshots: [] },
    })),
  });

  const hosts = (projectJson.portals || []).map((p) => { try { return new URL(envData[p.envKey]).host; } catch { return null; } }).filter(Boolean);
  // The story's prototypes (and its review) guide the run; their local address may be opened to compare.
  let protos = { linked: [], review: null };
  try { protos = storyPrototypes(project, key); } catch { /* none */ }
  const prototypes = protoPort ? protos.linked.filter((p) => p.entry).map((p) => ({ ...p, url: `http://localhost:${protoPort}/${project}/${p.id}/${p.entry.split('/').map(encodeURIComponent).join('/')}` })) : [];
  if (prototypes.length) hosts.push(`localhost:${protoPort}`, `127.0.0.1:${protoPort}`);
  const run = {
    id: crypto.randomBytes(8).toString('hex'), token: crypto.randomBytes(24).toString('hex'),
    project, key, name, dir: runDir, storyDir: dir, projectJson, env: envName, hosts, mode, port, emit, target, device, gifs: new Map(), lastSaved: null,
    prototypes, reviewShots: protos.review?.run ? `prototype-review/${protos.review.run}/screenshots` : null,
    tester: user.name || 'the QA engineer', cases: ordered.map((c) => c.id), progress: {}, current: null,
    state: 'starting', paused: false, stopping: false, steps: [], gates: new Map(), remember: new Set(), warnings: [],
    startedAt: Date.now(), endedAt: null, error: null, summary: null, child: null,
  };
  runs.set(id, run);
  byId.set(run.id, run);
  setStatus(dir, { stage: 'running', lock: { by: user.name || 'Unknown', via: 'app', since: new Date().toISOString(), run: name } });
  addStep(run, `Run ${name} on ${envName}: ${run.cases.length} case${run.cases.length === 1 ? '' : 's'}`, { kind: 'control' });
  try {
    spawnRun(run);
    run.state = 'running';
    run.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: (target === 'mobile' ? mobilePrompt : runPrompt)(run, project, design) } }) + '\n');
    addStep(run, 'Opening Chrome…', { kind: 'control' });
  } catch (e) {
    run.state = 'done'; run.error = e.message; run.endedAt = Date.now();
    setStatus(dir, { lock: null, stage: 'ready' });
    throw e;
  }
  return runState(project, key);
}

export function stopRun(project, key) {
  const run = runs.get(`${project}/${key}`);
  if (!run || !['running', 'starting'].includes(run.state)) throw new HttpError(409, 'No run in progress');
  run.stopping = true;
  const c = run.child;
  finish(run, { error: null });
  killTree(c);
  return runState(project, key);
}

export const stopAll = () => { for (const r of runs.values()) if (r.child) killTree(r.child); };

// A lock left by the app when it was closed mid-run (no process survives a restart).
export function recoverLocks() {
  let projects = [];
  try { projects = fs.readdirSync(PROJECTS_DIR); } catch { return; }
  for (const p of projects) {
    let stories = [];
    try { stories = fs.readdirSync(path.join(PROJECTS_DIR, p, 'stories')); } catch { continue; }
    for (const k of stories) {
      const file = path.join(PROJECTS_DIR, p, 'stories', k, 'status.json');
      const st = readJson(file);
      if (st?.lock?.via === 'app' && st.lock.by === (getUser().name || 'Unknown')) {
        st.lock = null;
        if (st.stage === 'running') st.stage = 'ready';
        st.updatedAt = new Date().toISOString();
        writeJson(file, st);
      }
    }
  }
}

// ---------- results editing (tester overrides always win) ----------
const runDirOf = (project, key, name) => {
  if (!/^[0-9A-Za-z_.-]{1,60}$/.test(name)) throw new HttpError(400, 'Bad run name');
  const d = path.join(storyDir(project, key), 'runs', name);
  if (!fs.existsSync(d)) throw new HttpError(404, 'Run not found');
  return d;
};

export function getResults(project, key, name) {
  const d = runDirOf(project, key, name);
  return { name, results: readJson(path.join(d, 'results.json')), files: listEvidence(d) };
}

const listEvidence = (d) => {
  const out = [];
  for (const sub of ['screenshots', 'videos', 'traces']) {
    try { for (const f of fs.readdirSync(path.join(d, sub))) out.push(`${sub}/${f}`); } catch {}
  }
  return out;
};

export function updateResult(project, key, name, caseId, { status, actual }) {
  const live = runs.get(`${project}/${key}`);
  if (live && live.name === name && live.state !== 'done') throw new HttpError(409, 'This run is still in progress');
  const d = runDirOf(project, key, name);
  const file = path.join(d, 'results.json');
  const results = readJson(file);
  const t = results?.tests?.find((x) => x.id === caseId);
  if (!t) throw new HttpError(404, 'Test not found in this run');
  if (status !== undefined) { if (!STATUSES.includes(status)) throw new HttpError(400, 'Unknown status'); t.status = status; }
  if (actual !== undefined) t.actual = String(actual);
  t.editedBy = getUser().name || 'Tester';
  t.editedAt = new Date().toISOString();
  writeJson(file, results);
  return getResults(project, key, name);
}

export async function rebuildReport(project, key, name) {
  const d = runDirOf(project, key, name);
  if (!await buildReport(d)) throw new HttpError(500, 'The report could not be built');
  return { ok: true };
}

// ---------- report downloads (for sharing outside the workspace) ----------
const standalone = import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'standalone.mjs')).href);

export async function reportDownload(project, key, name, format) {
  const d = runDirOf(project, key, name);
  if (!fs.existsSync(path.join(d, 'report.html'))) throw new HttpError(404, 'This run has no report yet. Use "Rebuild report" first.');
  const title = (getProject(project).project.branding?.reportTitle || getProject(project).project.name || project).replace(/[^A-Za-z0-9._-]+/g, '-');
  const base = `${title}_${key}_${name}_Test-Report`;
  if (format === 'pdf') {
    const file = path.join(d, 'report.pdf');
    if (!fs.existsSync(file)) throw new HttpError(404, 'The PDF is missing. Use "Rebuild report".');
    return { file, filename: `${base}.pdf` };
  }
  if (format === 'html') return { content: (await standalone).standaloneReport(d), filename: `${base}.html`, type: 'text/html; charset=utf-8' };
  if (format === 'zip') {
    const out = path.join(os.tmpdir(), `qa-report-${crypto.randomBytes(6).toString('hex')}.zip`);
    const items = ['report.html', 'report.pdf', 'results.json', 'screenshots', 'videos', 'traces'].filter((x) => fs.existsSync(path.join(d, x)));
    // Windows' own tar (bsdtar) writes zip archives; Git's GNU tar on PATH can't.
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'zip';
    const args = process.platform === 'win32' ? ['-a', '-c', '-f', out, '-C', d, ...items] : ['-r', out, ...items];
    await new Promise((resolve, reject) => execFile(tar, args, { cwd: d, windowsHide: true, maxBuffer: 1 << 20 }, (e) => (e ? reject(new HttpError(500, 'The package could not be created')) : resolve())));
    return { file: out, filename: `${base}.zip`, temp: true };
  }
  throw new HttpError(400, 'Unknown format');
}
