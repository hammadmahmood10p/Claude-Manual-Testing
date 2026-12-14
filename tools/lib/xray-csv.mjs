// Xray test-case CSV (Link,TID,Summary,Description,Test Type), shared by the app and the CLI
// (tools/xray-csv.mjs). Every field is quoted and embedded quotes are doubled, so commas, quotes and line
// breaks inside a field can never spill into the next column. The output is parsed back and checked
// before it is returned.

export const HEADERS = ['Link', 'TID', 'Summary', 'Description', 'Test Type'];
export const CASE_TYPES = ['Positive', 'Negative', 'Edge'];

const PREFIX = /^\s*(positive|negative|edge)\s*:\s*/i;
export const stripTypePrefix = (title) => String(title || '').replace(PREFIX, '');
export const typeFromTitle = (title) => {
  const m = String(title || '').match(PREFIX);
  return m ? CASE_TYPES.find((t) => t.toLowerCase() === m[1].toLowerCase()) : '';
};
// "Negative: Verify that ..." from a type and a title with or without its prefix.
export const titleWithType = (type, title) => (CASE_TYPES.includes(type) ? `${type}: ${stripTypePrefix(title).trim()}` : String(title || '').trim());

const oneLine = (s) => String(s ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim();
const multiLine = (s) => String(s ?? '').replace(/\r\n?/g, '\n').trim();
// Summary and Description are always quoted (as in Xray's own samples); other fields only when needed.
const field = (v, always) => (always || /[",\r\n]|^\s|\s$/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

// Minimal RFC 4180 reader, used to verify what we write.
export function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); rows.push(row); row = []; cur = '';
    } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

// Provided cases came with the story (from Xray or any other tool; source "xray"); designed cases were
// written during test design.
export const isProvided = (c) => c?.source === 'xray';

// stories: [{ key, cases }]; only: 'provided' | 'designed' | all. Each story lists its provided cases
// first, then the designed ones. TIDs run 1..n through the whole file so no two tests share a TID.
export function buildXrayCsv(stories, { only } = {}) {
  const rows = [];
  for (const { key, cases } of stories) {
    const real = (cases || []).filter((c) => c?.id && !String(c.id).startsWith('<'));
    for (const c of [...real.filter(isProvided), ...real.filter((x) => !isProvided(x))]) {
      if (only === 'provided' && !isProvided(c)) continue;
      if (only === 'designed' && isProvided(c)) continue;
      rows.push([key, rows.length + 1, oneLine(c.title), multiLine(c.requirement || c.expected || ''), 'Manual']);
    }
  }
  const csv = [HEADERS.join(','), ...rows.map((r) => r.map((v, j) => field(v, j === 2 || j === 3)).join(','))].join('\r\n') + '\r\n';
  const back = parseCsv(csv);
  const ok = back.length === rows.length + 1 && back.every((r, i) => r.length === HEADERS.length
    && r.every((v, j) => v === String(i === 0 ? HEADERS[j] : rows[i - 1][j])));
  if (!ok) throw new Error('The CSV did not read back cleanly; nothing was written.');
  const problems = rows.flatMap(([, tid, summary, description]) => [
    ...(!/^((Positive|Negative|Edge):\s*)?Verify\b/.test(summary) ? [`TID ${tid}: Summary does not start with "Verify"`] : []),
    ...(!description ? [`TID ${tid}: Description is empty`] : []),
  ]);
  return { csv, count: rows.length, problems };
}
