// knowledge.md <-> structured app knowledge (one file per project). Shared by the QA Workbench server and
// anything else that needs it. It is the project's memory: where pages are, how common workflows go and
// which test data to use, so test cases can just say "Go to Shift Dash". Human-editable; the parser is
// lenient and the renderer writes one stable layout:
//
//   ## <Name>
//   **Type:** Page | Workflow | Test data | Note · **Portal:** <portal> · **Status:** Confirmed | Unverified
//   **Also called:** <other names, comma separated>
//   **Source:** <story key, run or "Exploration 2026-12-10"> · <YYYY-MM-DD>
//   **Screenshot:** <path relative to the project folder>
//
//   **How to get there** / **Steps**   (numbered)
//   **Notes**                          (bulleted)

export const TYPES = ['Page', 'Workflow', 'Test data', 'Note'];
export const KSTATUSES = ['Confirmed', 'Unverified'];

const TEMPLATE_NOTE = `<!-- The project's memory, used for every story. One section per page, workflow or piece of test data.
Test cases can refer to an entry by name ("Go to Shift Dash"); whoever executes them follows the steps here.
Status: "Confirmed" = given or checked by a tester; "Unverified" = learned during a run or exploration.
Keep this layout so the QA Workbench can read it:
## <Name>
**Type:** Page | Workflow | Test data | Note · **Portal:** <portal> · **Status:** Confirmed | Unverified
**Also called:** <other names>
**Source:** <story key / run / Exploration> · <YYYY-MM-DD>

**How to get there**        (Page; use **Steps** for a Workflow)
1. ...

**Notes**
- ...
-->`;

const clean = (s) => String(s ?? '').replace(/\r/g, '').trim();
const listItems = (lines) => lines.map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()).filter(Boolean);
const pickType = (v) => TYPES.find((t) => t.toLowerCase() === clean(v).toLowerCase()) || (/data/i.test(v) ? 'Test data' : /flow|steps/i.test(v) ? 'Workflow' : /page|screen/i.test(v) ? 'Page' : 'Note');
const pickStatus = (v) => (!/unverif/i.test(v) && /confirm|verified/i.test(v) ? 'Confirmed' : 'Unverified');

export function parseKnowledge(md) {
  const text = String(md || '').replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '');
  return text.split(/^## +/m).slice(1).map((sec) => {
    const [head, ...rest] = sec.split('\n');
    const e = { name: clean(head), type: 'Note', portal: '', status: 'Unverified', aliases: [], source: '', updated: '', screenshot: '', steps: [], notes: [] };
    let mode = 'notes';
    for (const raw of rest) {
      const line = raw.trim();
      if (!line) continue;
      const block = line.match(/^\*\*(How to get there|Steps|Path|Notes)\*\*:?$/i);
      if (block) { mode = /notes/i.test(block[1]) ? 'notes' : 'steps'; continue; }
      if (/^\*\*[^*]+:\*\*/.test(line)) {
        for (const part of line.split(/\s+·\s+(?=\*\*)/)) {
          const m = part.match(/^\*\*([^*]+?):\*\*\s*(.*)$/);
          if (!m) continue;
          const [k, v] = [m[1].toLowerCase(), clean(m[2])];
          if (k === 'type') e.type = pickType(v);
          else if (k === 'portal') e.portal = v === '-' ? '' : v;
          else if (k === 'status') e.status = pickStatus(v);
          else if (k.startsWith('also')) e.aliases = v.split(/\s*,\s*/).filter((x) => x && x !== '-');
          else if (k === 'source') { const d = v.match(/(\d{4}-\d{2}-\d{2})\s*$/); e.updated = d ? d[1] : ''; e.source = clean(d ? v.slice(0, d.index).replace(/[·\s]+$/, '') : v); }
          else if (k === 'screenshot') e.screenshot = v;
        }
        continue;
      }
      if (/^\d+[.)]\s/.test(line)) e.steps.push(...listItems([line]));
      else if (mode === 'steps' && /^[-*+]\s/.test(line)) e.steps.push(...listItems([line]));
      else e.notes.push(...(listItems([line]).length ? listItems([line]) : [line]));
    }
    return e;
  }).filter((e) => e.name);
}

export function renderEntry(e) {
  const meta = [`**Type:** ${e.type || 'Note'}`, e.portal ? `**Portal:** ${e.portal}` : null, `**Status:** ${e.status || 'Unverified'}`].filter(Boolean).join(' · ');
  const out = [`## ${clean(e.name)}`, meta];
  if (e.aliases?.length) out.push(`**Also called:** ${e.aliases.join(', ')}`);
  if (e.source || e.updated) out.push(`**Source:** ${[clean(e.source), e.updated].filter(Boolean).join(' · ')}`);
  if (e.screenshot) out.push(`**Screenshot:** ${e.screenshot}`);
  if (e.steps?.length) out.push('', e.type === 'Page' ? '**How to get there**' : '**Steps**', ...e.steps.map((s, i) => `${i + 1}. ${clean(s)}`));
  if (e.notes?.length) out.push('', '**Notes**', ...e.notes.map((n) => `- ${clean(n)}`));
  return out.join('\n');
}

export const renderKnowledge = (projectName, entries) =>
  [`# App knowledge: ${projectName}`, '', TEMPLATE_NOTE, '', ...entries.map((e) => `${renderEntry(e)}\n`)].join('\n').trimEnd() + '\n';
