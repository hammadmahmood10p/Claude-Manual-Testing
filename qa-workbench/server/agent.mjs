// One long-lived Claude Code process per story (streaming JSON in/out), under the user's own login.
// Phase 3 sessions are "desk" sessions: they can read the workspace and write only inside the story
// folder; no browser, no shell. Chat history is kept in the story's chat.json.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, storyDir, readJson, writeJson, getUser, HttpError } from './workspace.mjs';
import { claudePath } from './engine.mjs';
import { scanBannedWords } from './checks.mjs';
import { knowledgeRules } from './knowledge.mjs';

const IDLE_MS = 15 * 60_000;
const sessions = new Map(); // `${project}/${key}` -> session

const chatFile = (dir) => path.join(dir, 'chat.json');
export const readChat = (project, key) => readJson(chatFile(storyDir(project, key)), []);
const appendChat = (s, entry) => {
  const list = readJson(chatFile(s.dir), []);
  list.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: new Date().toISOString(), ...entry });
  writeJson(chatFile(s.dir), list.slice(-500));
  return list[list.length - 1];
};

const ACTIONS = {
  extract: () => ({
    label: 'Extract requirements from the inputs',
    prompt: `Do the INTAKE for this story.
Read every file in inputs/ (screenshots, PDFs, text from Jira and Xray). Then rewrite story.md following its existing template:
- Header line and the Project/Environment/Platform/Portals/Roles lines filled in from what the inputs show.
- "Requirements / Acceptance criteria": every requirement and acceptance criterion, copied word for word from the inputs (exact wording, punctuation, capitalisation, quoted text, UI labels, permission codes and feature names; these lines become the Xray Description of the test cases), laid out the way the story itself is laid out, in Markdown:
  - the story's own headings and scenario titles as "### " headings (e.g. "### Scenario A: Preferences screen"), with the user-story sentence and any intro text as plain paragraphs;
  - Given / When / Then / And lines each on their own line, as "- " bullets in their original order, keeping the keyword (bold it: "- **When** I click "Next" on Create a Profile");
  - option lists, sub-points and notes nested under the line they belong to (indent 3 spaces per level), with the source's own numbering or lettering only where the source has it;
  - tables as Markdown tables, bold/italic where the source has it.
  Never turn everything into one flat numbered list, and never add numbering the source doesn't have. If inputs/ has pasted text (.md/.txt), it already carries the story's formatting: follow it; use screenshots to fill gaps.
- "Scenarios from the story (video recorded)": the scenarios the Jira story lists.
- "Xray test cases (as provided)": one table row per Xray test case with its key and one-liner exactly as given; fill Portal/Role when clear.
- "Open questions": anything ambiguous, missing or contradictory. Be specific; skip anything App knowledge already answers.
Also record in App knowledge any reusable navigation, workflow or test data the inputs give (workflow-notes.md especially).
Do not invent requirements. Reply with a 2-4 line summary (counts of requirements, scenarios, test cases, open questions).`,
  }),
  design: () => ({
    label: 'Design the test cases',
    prompt: `Do the TEST DESIGN for this story.
Use story.md (requirements, scenarios, Xray cases), the project brief and App knowledge. If prototype-review.md exists (the tester's review of the clickable prototype), use it too: its exact UI text for labels, buttons and messages in steps and expected results; its screens and flow for the steps; its validations, empty states and limits as Negative and Edge cases. The requirements stay the source of truth: where the review says the prototype Differs, follow the requirement (and any Clarification), and don't write cases for behaviour only the prototype shows. When a step reaches a page or workflow recorded in App knowledge, write it as one short step using the entry's name (e.g. "Go to Shift Dash", "Create a shift on Shift Dash for tomorrow 9:00 AM - 5:00 PM") instead of repeating its path.

Which cases:
- Go through the requirements one by one and write Positive, Negative and Edge cases for each, as the requirement supports: at least one Positive; a Negative where the requirement says what must not happen, who must not see or do something, or what is disabled/hidden/rejected; an Edge for boundaries, limits, timing, changed or reverted answers, combinations and empty states. Don't pad: no case that only restates another.
- Provided test cases: every test case that came with the story (the "Xray test cases (as provided)" table in story.md, whether it was written in Xray, a spreadsheet or any other tool) is one case with "source": "xray": keep its key as id and its one-liner exactly as given as the title (add the type prefix only if it has none). Expand it with preconditions, steps and expected result like any other case. Never mark a case you wrote yourself as "xray".
- Each story scenario is covered by at least one case; mark the case that walks the scenario end to end "source": "story-scenario" and "video": true.
- Platforms: the story's platforms are in status.json → "platforms" (Web, Android, iOS; read it, don't edit it). Give every case a "platform": one of them. When a requirement applies to more than one platform, write a case per platform where the behaviour or the steps differ (e.g. web portal vs mobile app), and say the platform in the title when there are several (e.g. "Positive: Verify that on Android, ..."). Steps follow that platform's UI.
- Order: the provided cases first, in the order they were given; then your designed cases: all Positive first, then Negative, then Edge, each group following the order of the requirements. The app shows provided and designed cases as two sections.

Titles (the Xray Summary) must:
- Be "<Type>: Verify that <actor/user> <action/condition> <expected system behaviour/result>." e.g. "Positive: Verify that selecting "Mark as Called Back" updates the slot status and displays a confirmation banner.", "Negative: Verify that an Ops user without FACILITIES.CALLBACK_SHIFTS.CREATE permission cannot convert a filled On Call slot to a Callback.", "Edge: Verify that the progress bar and footer count update accurately when editing or reverting previous answers."
- Describe the whole scenario and the expected result, and make sense on their own. Never generic ("Verify Save button", "Verify filtering", "Verify callback creation").
- Keep UI labels, quoted text, permission codes, API and feature names exactly as the requirement writes them.

"requirement" (the Xray Description) is the exact text of the requirement or acceptance criterion the case covers, copied word for word from story.md: do not rewrite, shorten, add to or infer. If a case covers part of a longer requirement, copy the sentence(s) it covers, verbatim.

Write test-design.json as valid JSON:
{ "approved": false, "approvedAt": null, "cases": [ {
  "id": "<Xray key, or the next free key like <STORY>-TC1>",
  "type": "Positive" | "Negative" | "Edge",
  "title": "<Type>: Verify that ...",
  "requirement": "<exact requirement text>",
  "source": "xray" (provided with the story) | "story-scenario" | "added" (designed by you),
  "platform": "Web" | "Android" | "iOS", "portal": "<portal or Mobile App>", "role": "<role / user type>",
  "preconditions": ["..."], "steps": ["..."], "expected": "<observable expected result>",
  "video": <true for story-scenario cases, false otherwise>, "approved": false } ] }
Steps are concrete UI actions a tester can follow; use realistic, human-looking test data. Keep "approved": false on every case.
Reply with a 2-4 line summary (how many Positive, Negative and Edge cases, and any requirement you could not cover and why).`,
  }),
  answers: ({ note }) => ({
    label: `Answers to open questions:\n${note}`,
    prompt: `The tester answered some of the open questions in story.md:

${note}

Read every attached file first (HTML prototypes, PDFs, screenshots in inputs/); treat them as part of the story's inputs. Then update story.md with these answers:
- Add each answer under "## Clarifications (from the tester)" (create that section just before "## Open questions" if it isn't there) as "- **<short topic>:** <the answer, in the tester's words>".
- If an answer settles the header lines (platform, portals, roles), the scenarios or the Xray table, update those too. Never change the requirement text copied from the story.
- Remove the answered questions from "Open questions"; keep the unanswered ones exactly as they are. If an answer raises something new that still needs the tester, add it as a new question.
Save any reusable navigation, workflow or test data from the answers to App knowledge (Confirmed, Source: this story's key). Reply in one or two lines: what changed and how many questions are still open.`,
  }),
  learn: () => ({
    label: 'Save the workflow notes to App knowledge',
    prompt: `Read inputs/workflow-notes.md (the tester's notes for this story) and record every reusable fact in App knowledge: pages and how to reach them, workflows and their steps, test data. These come from the tester, so they are "Confirmed"; Source is this story's key. Update existing entries rather than duplicating them. Do not change story.md or test-design.json. Reply in one or two lines naming the entries you added or updated.`,
  }),
  'polish-bug': ({ caseId: bugId, note }) => ({
    label: `Polish ${bugId}${note ? `: ${note}` : ''}`,
    prompt: `Improve bug ${bugId} in bugs.md so a developer can reproduce it from Jira without asking questions${note ? ` (${note})` : ''}.
Use the run evidence it references (results.json and screenshots in that run folder) and the requirements in story.md. Make the title short and specific (what is wrong, where), the steps concrete and numbered from a clean start, and Expected/Actual factual. Keep its id, Severity, Priority, Status, Found in and Attachments exactly as they are (the tester decides those), keep every other bug exactly as it is, and keep the bugs.md layout. Reply in one line with what you changed.`,
  }),
  revise: ({ caseId, note }) => ({
    label: `Revise ${caseId}${note ? `: ${note}` : ''}`,
    prompt: `Revise test case ${caseId} in test-design.json: ${note || 'improve its steps and expected result against the requirements.'}
Keep its "type", the "<Type>: Verify that ..." title style and its exact "requirement" text (unless the note asks to change them). Change only that case, set its "approved" to false, keep every other case exactly as it is (including their approved flags), and keep the file valid JSON. Reply in one line with what you changed.`,
  }),
};

const systemPrompt = (project, key, dir) => {
  const rel = path.relative(ROOT, dir).replace(/\\/g, '/');
  const user = getUser();
  return `You are assisting ${user.name || 'the QA engineer'} inside the QA Workbench app, working on project "${project}", story ${key}.
Story folder: ${rel}/ (inputs/, story.md, prototype-review.md when the clickable prototype has been reviewed, test-design.json, bugs.md, runs/). Project brief: projects/${project}/project.md — read it first.
This is a desk session: you can read workspace files and write files only inside the story folder, plus the project's knowledge.md. There is no browser and no shell here; never try to execute tests.
The app manages status.json and approvals: never edit status.json, and never set "approved": true on a test case.
The user reads your replies in a small chat panel: keep them short and plain (no long markdown tables), and refer to test cases by id.
When the tester tells you where something is or how a workflow goes, save it to App knowledge (Confirmed) without being asked, and say so in one line.
All hard rules in CLAUDE.md apply to everything you write (no mention of Claude/AI/bot/automation; human-looking test data).

${knowledgeRules(project)}`;
};

const describeTool = (name, input = {}) => {
  const f = (p) => String(p || '').replace(/\\/g, '/').split('/').slice(-2).join('/');
  if (name === 'Read') return `Reading ${f(input.file_path)}`;
  if (name === 'Write') return `Writing ${f(input.file_path)}`;
  if (name === 'Edit' || name === 'MultiEdit') return `Editing ${f(input.file_path)}`;
  if (name === 'Glob') return `Looking for ${input.pattern}`;
  if (name === 'Grep') return `Searching for “${input.pattern}”`;
  return `Using ${name}`;
};

function startProcess(s, emit) {
  const cli = claudePath();
  if (!cli) throw new HttpError(503, 'Claude Code is not installed. See Profile & setup.');
  const rel = path.relative(ROOT, s.dir).replace(/\\/g, '/');
  const status = readJson(path.join(s.dir, 'status.json'), {});
  // Only the assistant's own conversations; runs and prototype reviews are separate sessions with their own limits.
  const resume = (status.sessions || []).filter((x) => x.via === 'app' && !x.kind).at(-1)?.id;
  const args = [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
    '--allowedTools', 'Read', 'Glob', 'Grep', `Edit(${rel}/**)`, `Write(${rel}/**)`, `Edit(projects/${s.project}/knowledge.md)`, `Write(projects/${s.project}/knowledge.md)`,
    '--disallowedTools', 'Bash', 'PowerShell', 'WebFetch', 'WebSearch', 'Read(.env)', 'Read(**/.env)',
    '--append-system-prompt', systemPrompt(s.project, s.key, s.dir),
    ...(resume ? ['--resume', resume] : []),
  ];
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // always the user's own Claude login
  const child = spawn(cli, args, { cwd: ROOT, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  s.child = child;
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      let m; try { m = JSON.parse(line); } catch { continue; }
      onMessage(s, m, emit);
    }
  });
  let errBuf = '';
  child.stderr.on('data', (d) => { errBuf = (errBuf + d).slice(-2000); });
  child.on('close', (code) => {
    s.child = null;
    if (s.turn) {
      finishTurn(s, emit, { error: `The session stopped unexpectedly${code ? ` (exit ${code})` : ''}. ${errBuf.trim().split('\n').at(-1) || ''}`.trim() });
    }
  });
}

function onMessage(s, m, emit) {
  if (m.type === 'system' && m.subtype === 'init' && m.session_id) {
    const file = path.join(s.dir, 'status.json');
    const status = readJson(file, {});
    status.sessions = status.sessions || [];
    if (!status.sessions.some((x) => x.id === m.session_id)) {
      status.sessions.push({ id: m.session_id, via: 'app', startedAt: new Date().toISOString() });
      writeJson(file, status);
    }
    return;
  }
  if (!s.turn) return;
  if (m.type === 'assistant') {
    for (const block of m.message?.content || []) {
      if (block.type === 'text' && block.text.trim()) {
        s.turn.text.push(block.text.trim());
        emit('agent', { project: s.project, story: s.key, kind: 'text', text: block.text.trim() });
      }
      if (block.type === 'tool_use') {
        const label = describeTool(block.name, block.input);
        s.turn.activity.push(label);
        emit('agent', { project: s.project, story: s.key, kind: 'activity', text: label });
      }
    }
  }
  if (m.type === 'result') {
    finishTurn(s, emit, {
      error: m.is_error ? (m.result || 'The request failed.') : null,
      denied: (m.permission_denials || []).map((d) => d.tool_name),
    });
  }
}

function finishTurn(s, emit, { error, denied = [] }) {
  const turn = s.turn;
  s.turn = null;
  const text = turn.text.join('\n\n');
  const warnings = [];
  if (denied.length) warnings.push(`Not allowed in this session: ${[...new Set(denied)].join(', ')}`);
  if (turn.action === 'design' || turn.action === 'revise') {
    const design = readJson(path.join(s.dir, 'test-design.json'));
    if (!design || !Array.isArray(design.cases)) warnings.push('test-design.json is not valid. Ask for it to be fixed or edit it manually.');
  }
  const banned = scanBannedWords(s.dir);
  if (banned.length) warnings.push(`Wording check: ${banned.join('; ')}`);
  if (!error && turn.action === 'design') advanceStage(s.dir, 'intake', 'design');
  const entry = appendChat(s, { role: 'assistant', text: error ? '' : text, error: error || null, activity: turn.activity, warnings });
  emit('agent', { project: s.project, story: s.key, kind: 'done', entry });
  s.lastUsed = Date.now();
  pump(s, emit);
}

const advanceStage = (dir, from, to) => {
  const file = path.join(dir, 'status.json');
  const st = readJson(file, {});
  if ((st.stage || 'intake') === from) { st.stage = to; st.updatedAt = new Date().toISOString(); writeJson(file, st); }
};

function pump(s, emit) {
  if (s.turn || !s.queue.length) return;
  const next = s.queue.shift();
  s.turn = { action: next.action, text: [], activity: [] };
  try {
    if (!s.child) startProcess(s, emit);
    s.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: next.prompt } }) + '\n');
    emit('agent', { project: s.project, story: s.key, kind: 'start', label: next.label });
  } catch (e) {
    s.turn = null;
    const entry = appendChat(s, { role: 'assistant', text: '', error: e.message, activity: [], warnings: [] });
    emit('agent', { project: s.project, story: s.key, kind: 'done', entry });
  }
}

const getSession = (project, key) => {
  const id = `${project}/${key}`;
  if (!sessions.has(id)) sessions.set(id, { project, key, dir: storyDir(project, key), child: null, turn: null, queue: [], lastUsed: Date.now() });
  return sessions.get(id);
};

export function send(project, key, { text, action, caseId, note }, emit) {
  const s = getSession(project, key);
  let item;
  if (action) {
    if (!ACTIONS[action]) throw new HttpError(400, 'Unknown action');
    if ((action === 'revise' || action === 'polish-bug') && !caseId) throw new HttpError(400, 'caseId is required');
    if (action === 'answers' && !String(note || '').trim()) throw new HttpError(400, 'No answers to send');
    item = { action, ...ACTIONS[action]({ caseId, note }) };
  } else {
    if (!String(text || '').trim()) throw new HttpError(400, 'Message is empty');
    item = { action: 'chat', label: String(text).trim(), prompt: String(text).trim() };
  }
  const entry = appendChat(s, { role: 'user', text: item.label, action: item.action });
  emit('agent', { project, story: key, kind: 'queued', entry });
  s.queue.push(item);
  pump(s, emit);
  return agentState(project, key);
}

export function stop(project, key, emit) {
  const s = sessions.get(`${project}/${key}`);
  if (!s) return { busy: false, queued: 0 };
  s.queue = [];
  if (s.child) s.child.kill();
  else if (s.turn) finishTurn(s, emit, { error: 'Stopped.' });
  return agentState(project, key);
}

export function agentState(project, key) {
  const s = sessions.get(`${project}/${key}`);
  return { busy: !!s?.turn, action: s?.turn?.action || null, queued: s?.queue.length || 0, activity: s?.turn?.activity || [], text: s?.turn?.text || [] };
}

export const stopAll = () => { for (const s of sessions.values()) s.child?.kill(); };

// Close idle processes; the next message resumes the same conversation.
setInterval(() => {
  for (const s of sessions.values()) {
    if (s.child && !s.turn && !s.queue.length && Date.now() - s.lastUsed > IDLE_MS) s.child.kill();
  }
}, 60_000).unref();
