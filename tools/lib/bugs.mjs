// bugs.md <-> structured bug drafts. Shared by the QA Workbench server and the report builder.
// The file stays human-editable (VS Code, any editor); the parser is lenient and the renderer writes
// one stable, Jira-ready layout:
//
//   ## BUG-1: <title>
//   **Severity:** Major · **Priority:** High
//   **Status:** Draft | Logged as SM-1234 | Not logging
//   **Environment:** <env> · <browser> · <build>
//   **Found in:** <test id> · run <run>
//
//   **Preconditions**            (bulleted)
//   **Steps to reproduce**       (numbered)
//   **Expected:** ... / **Actual:** ...
//   **Attachments:**             (bulleted paths relative to the story folder)
//   **Notes:** ...

export const SEVERITIES = ['Critical', 'Major', 'Minor', 'Trivial'];
export const PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];

const TEMPLATE_NOTE = `<!-- One section per bug, Jira-ready. Keep this layout so the QA Workbench can read it:
## BUG-<n>: <Short, specific title>
**Severity:** Critical | Major | Minor | Trivial · **Priority:** Highest | High | Medium | Low | Lowest
**Status:** Draft | Logged as <JIRA-KEY> | Not logging
**Environment:** <env> · <browser or device/OS> · <build>
**Found in:** <test id> · run <run>

**Preconditions**
- ...

**Steps to reproduce**
1. ...

**Expected:** ...
**Actual:** ...

**Attachments:**
- runs/<run>/videos/<file>
- runs/<run>/screenshots/<file>

**Notes:** ...
-->`;

const clean = (s) => String(s ?? '').replace(/\r/g, '').trim();
const listItems = (lines) => lines.map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()).filter(Boolean);

function parseStatus(v) {
  const m = clean(v).match(/logged(?:\s+as)?\s+([A-Z][A-Z0-9_]*-\d+)/i);
  if (m) return { status: 'logged', jira: m[1].toUpperCase() };
  if (/not\s+logg|won.?t|drop/i.test(v)) return { status: 'dropped', jira: '' };
  return { status: 'draft', jira: '' };
}

export function parseBugs(md) {
  const text = String(md || '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const sections = text.split(/^## +/m).slice(1);
  return sections.map((sec, i) => {
    const [headLine, ...rest] = sec.split('\n');
    const hm = headLine.match(/^(BUG-\d+)\s*[:·\-–—]\s*(.*)$/i);
    const bug = {
      id: hm ? hm[1].toUpperCase() : null, title: clean(hm ? hm[2] : headLine),
      severity: '', priority: '', status: 'draft', jira: '', environment: '', foundIn: '', run: '',
      preconditions: [], steps: [], expected: '', actual: '', attachments: [], notes: '',
    };
    let list = null; // which list the following bullet lines belong to
    let field = null; // multi-line text continues the last text field
    const extra = [];
    for (const raw of rest) {
      const line = raw.trimEnd();
      if (!line.trim()) { field = null; continue; }
      const head = line.match(/^\*\*([^*:]+?):?\*\*:?\s*(.*)$/);
      if (head && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) {
        list = null; field = null;
        // A line can hold several "**Name:** value" pairs separated by " · ".
        const pairs = line.split(/\s+·\s+(?=\*\*)/).map((p) => p.match(/^\*\*([^*:]+?):?\*\*:?\s*(.*)$/)).filter(Boolean);
        for (const [, nameRaw, valueRaw] of pairs) {
          const name = nameRaw.trim().toLowerCase();
          const value = clean(valueRaw);
          if (name === 'severity') bug.severity = SEVERITIES.find((s) => s.toLowerCase() === value.toLowerCase()) || value;
          else if (name === 'priority') bug.priority = PRIORITIES.find((s) => s.toLowerCase() === value.toLowerCase()) || value;
          else if (name === 'status') Object.assign(bug, parseStatus(value));
          else if (name === 'jira') { bug.jira = value; if (value) bug.status = 'logged'; }
          else if (name === 'environment') bug.environment = value;
          else if (name === 'found in') {
            const m = value.match(/^(.*?)(?:\s*[·(,]\s*run\s+([^\s)]+)\)?)?$/i);
            bug.foundIn = clean(m?.[1] ?? value); bug.run = clean(m?.[2] || '');
          } else if (name === 'preconditions') { list = 'preconditions'; if (value) bug.preconditions.push(value); }
          else if (name === 'steps to reproduce' || name === 'steps') { list = 'steps'; if (value) bug.steps.push(value); }
          else if (name === 'expected' || name === 'expected result') { bug.expected = value; field = 'expected'; }
          else if (name === 'actual' || name === 'actual result') { bug.actual = value; field = 'actual'; }
          else if (name === 'attachments') { list = 'attachments'; if (value) bug.attachments.push(...value.split(/\s*,\s*/).filter(Boolean)); }
          else if (name === 'notes') { bug.notes = value; field = 'notes'; }
          else extra.push(line);
        }
        continue;
      }
      if (list && /^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) { bug[list].push(...listItems([line])); continue; }
      if (field) { bug[field] = `${bug[field]}\n${line.trim()}`.trim(); continue; }
      extra.push(line.trim());
    }
    if (extra.length) bug.notes = [bug.notes, ...extra].filter(Boolean).join('\n');
    bug.attachments = bug.attachments.map((a) => a.replace(/^`|`$/g, '').trim()).filter(Boolean);
    bug._index = i;
    return bug;
  });
}

// Fill missing ids (BUG-<n>) without renumbering existing ones.
export function assignIds(bugs) {
  let max = Math.max(0, ...bugs.map((b) => Number(String(b.id || '').replace(/\D/g, '')) || 0));
  return bugs.map((b) => (b.id ? b : { ...b, id: `BUG-${++max}` }));
}

const statusText = (b) => (b.status === 'logged' && b.jira ? `Logged as ${b.jira}` : b.status === 'dropped' ? 'Not logging' : 'Draft');

export function renderBug(b) {
  const out = [`## ${b.id}: ${clean(b.title) || 'Untitled bug'}`];
  out.push([`**Severity:** ${b.severity || 'Major'}`, b.priority ? `**Priority:** ${b.priority}` : null].filter(Boolean).join(' · '));
  out.push(`**Status:** ${statusText(b)}`);
  if (clean(b.environment)) out.push(`**Environment:** ${clean(b.environment)}`);
  if (clean(b.foundIn) || clean(b.run)) out.push(`**Found in:** ${[clean(b.foundIn), b.run ? `run ${clean(b.run)}` : null].filter(Boolean).join(' · ')}`);
  if (b.preconditions?.length) out.push('', '**Preconditions**', ...b.preconditions.map((p) => `- ${clean(p)}`));
  if (b.steps?.length) out.push('', '**Steps to reproduce**', ...b.steps.map((s, i) => `${i + 1}. ${clean(s)}`));
  out.push('', `**Expected:** ${clean(b.expected)}`, `**Actual:** ${clean(b.actual)}`);
  if (b.attachments?.length) out.push('', '**Attachments:**', ...b.attachments.map((a) => `- ${clean(a)}`));
  if (clean(b.notes)) out.push('', `**Notes:** ${clean(b.notes)}`);
  return out.join('\n');
}

export const renderBugs = (key, bugs) => `# Bugs: ${key}\n\n${TEMPLATE_NOTE}\n${bugs.map((b) => `\n${renderBug(b)}\n`).join('')}`;

// Plain text that pastes cleanly into a Jira description field.
export function jiraText(b, { story } = {}) {
  const lines = [];
  if (clean(b.environment)) lines.push(`Environment: ${clean(b.environment)}`);
  if (clean(b.foundIn)) lines.push(`Found in: ${[story, clean(b.foundIn)].filter(Boolean).join(' / ')}${b.run ? ` (test run ${b.run})` : ''}`);
  lines.push(`Severity: ${b.severity || 'Major'}${b.priority ? ` | Priority: ${b.priority}` : ''}`);
  if (b.preconditions?.length) lines.push('', 'Preconditions:', ...b.preconditions.map((p) => `- ${clean(p)}`));
  lines.push('', 'Steps to reproduce:', ...(b.steps || []).map((s, i) => `${i + 1}. ${clean(s)}`));
  lines.push('', 'Expected result:', clean(b.expected) || '-', '', 'Actual result:', clean(b.actual) || '-');
  if (b.attachments?.length) lines.push('', 'Attachments:', ...b.attachments.map((a) => `- ${a.split('/').pop()}`));
  if (clean(b.notes)) lines.push('', 'Notes:', clean(b.notes));
  return lines.join('\n');
}
