// Small markdown renderer for story files and assistant replies: headings, lists, tables, quotes,
// code, bold/italic/inline code and links. HTML comments are dropped; raw HTML is never rendered.
import { Fragment, lazy, Suspense } from 'react';

const Mermaid = lazy(() => import('./Mermaid.jsx'));
export const slugify = (s) => String(s).toLowerCase().replace(/[`*_]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const inline = (text, key = 0) => {
  const out = [];
  const re = /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<strong key={`${key}-${i++}`}>{inline(t.slice(2, -2), `${key}-${i++}`)}</strong>);
    else if (t.startsWith('~~')) out.push(<del key={`${key}-${i++}`}>{t.slice(2, -2)}</del>);
    else if (t.startsWith('`')) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>);
    else if (t.startsWith('[')) {
      const [, label, url] = t.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (/^https?:\/\//.test(url)) out.push(<a key={`${key}-${i++}`} href={url} target="_blank" rel="noreferrer">{label}</a>);
      else if (/^#[\w-]+$/.test(url)) out.push(<a key={`${key}-${i++}`} href={url} onClick={(e) => { e.preventDefault(); document.getElementById(url.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{label}</a>);
      else if (/^[\w-]+\.md(#[\w-]+)?$/.test(url)) out.push(<a key={`${key}-${i++}`} href={`#/guides/${url.replace(/\.md.*$/, '')}`}>{label}</a>);
      else out.push(label);
    } else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
};

// Lines joined with spaces, except where a line ends in two spaces (a hard line break).
const lineBreaks = (raw) => raw.map((l, k) => (
  <Fragment key={k}>{k > 0 && (/ {2,}$/.test(raw[k - 1]) ? <br /> : ' ')}{inline(l.trim(), k)}</Fragment>
));

// Lists, nested by indentation, with blank lines allowed between items (as pasted from Jira). Markers:
// - * +, 1. 1), and the outline styles Jira stories use: a. b. / A. B. and i. ii. / I. II.
const ITEM = /^(\s*)([-*+]|\d+[.)]|[a-zA-Z][.)]|[ivxlcdm]{2,6}[.)]|[IVXLCDM]{2,6}[.)])\s+(.*)$/;
const indentOf = (l) => l.replace(/\t/g, '    ').match(/^ */)[0].length;
const nextFilled = (lines, i) => { while (i < lines.length && !lines[i].trim()) i++; return i; };
const ROMAN = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
const romanValue = (r) => [...r.toLowerCase()].reduce((t, ch, k, all) => t + (ROMAN[ch] < (ROMAN[all[k + 1]] || 0) ? -ROMAN[ch] : ROMAN[ch]), 0);
const isRoman = (t) => /^[ivxlcdm]+$/i.test(t);
// A list's style comes from its first marker: i/ii/iv start a roman list, other letters an alphabetic
// one; later markers are read in that style (so i. after h. is the ninth letter, not roman one).
const markerKind = (mk) => {
  const t = mk.replace(/[.)]$/, '');
  if (/^[-*+]$/.test(mk)) return 'ul';
  if (/^\d/.test(t)) return '1';
  const lower = t === t.toLowerCase();
  if (t.length > 1 || /^i$/i.test(t)) return lower ? 'i' : 'I';
  return lower ? 'a' : 'A';
};
const fits = (kind, mk) => {
  const t = mk.replace(/[.)]$/, '');
  if (kind === 'ul') return /^[-*+]$/.test(mk);
  if (kind === '1') return /^\d+$/.test(t);
  if (kind === 'a' || kind === 'A') return t.length === 1 && /[a-z]/i.test(t) && (t === t.toLowerCase()) === (kind === 'a');
  return isRoman(t) && (t === t.toLowerCase()) === (kind === 'i');
};
const valueOf = (kind, mk) => {
  const t = mk.replace(/[.)]$/, '');
  if (kind === '1') return parseInt(t, 10);
  if (kind === 'a' || kind === 'A') return t.toLowerCase().charCodeAt(0) - 96;
  if (kind === 'i' || kind === 'I') return romanValue(t);
  return 1;
};
function parseList(lines, i, base) {
  const first = lines[i].match(ITEM)[2];
  const kind = markerKind(first);
  const list = { kind, ordered: kind !== 'ul', start: valueOf(kind, first), items: [] };
  while (i < lines.length) {
    const j = nextFilled(lines, i);
    const m = j < lines.length && lines[j].match(ITEM);
    if (!m || indentOf(lines[j]) !== base || !fits(kind, m[2])) break;
    i = j + 1;
    const item = { text: [m[3]], children: [] };
    while (i < lines.length) {
      const k = nextFilled(lines, i);
      if (k >= lines.length || indentOf(lines[k]) <= base) break;
      if (ITEM.test(lines[k])) { const sub = parseList(lines, k, indentOf(lines[k])); item.children.push(sub.list); i = sub.i; }
      else { item.text.push(lines[k]); i = k + 1; }
    }
    list.items.push(item);
  }
  return { list, i };
}
const LIST_STYLE = { a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' };
function ListView({ list }) {
  const L = list.ordered ? 'ol' : 'ul';
  return (
    <L start={list.ordered && list.start !== 1 ? list.start : undefined} style={LIST_STYLE[list.kind] ? { listStyleType: LIST_STYLE[list.kind] } : undefined}>
      {list.items.map((it, k) => <li key={k}>{lineBreaks(it.text)}{it.children.map((c, j) => <ListView key={j} list={c} />)}</li>)}
    </L>
  );
}

export default function Markdown({ text, className = '' }) {
  const lines = String(text || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim().toLowerCase();
      const body = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      blocks.push(lang === 'mermaid'
        ? <Suspense key={blocks.length} fallback={<div className="mmd loading" />}><Mermaid code={body.join('\n')} /></Suspense>
        : <pre key={blocks.length}><code>{body.join('\n')}</code></pre>);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { const T = `h${Math.min(h[1].length + 1, 6)}`; blocks.push(<T key={blocks.length} id={slugify(h[2])}>{inline(h[2])}</T>); i++; continue; }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|?\s*$/.test(r));
      const [head, ...rest] = body;
      blocks.push(
        <div className="md-table" key={blocks.length}><table>
          <thead><tr>{cells(head).map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rest.map((r, k) => <tr key={k}>{cells(r).map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
      continue;
    }
    if (ITEM.test(line)) {
      const res = parseList(lines, i, indentOf(line));
      i = res.i;
      blocks.push(<ListView key={blocks.length} list={res.list} />);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { blocks.push(<hr key={blocks.length} />); i++; continue; }
    if (line.startsWith('>')) {
      const q = [];
      while (i < lines.length && lines[i].startsWith('>')) q.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push(<blockquote key={blocks.length}>{inline(q.join(' '))}</blockquote>);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*\||>|```)/.test(lines[i]) && !ITEM.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={blocks.length}>{lineBreaks(para)}</p>);
  }
  return <div className={`md ${className}`}>{blocks}</div>;
}

// Extract the bullet items under a "## <title>" heading (e.g. Open questions).
export const sectionItems = (text, title) => {
  const m = String(text || '').replace(/<!--[\s\S]*?-->/g, '').match(new RegExp(`^##\\s+${title}\\s*$([\\s\\S]*?)(?=^##\\s|$(?![\\s\\S]))`, 'mi'));
  if (!m) return [];
  return m[1].split('\n').map((l) => l.replace(/^\s*([-*]|\d+\.)\s+/, '').trim()).filter((l) => l && l !== '-');
};
