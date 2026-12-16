// Turns the rich text on the clipboard (Jira, Confluence, Google Docs, Word…) into Markdown, so pasted
// stories keep their headings, nested lists, tables, bold text and line breaks. Text is never escaped:
// the words must stay exactly as written.

const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'DL', 'DT', 'DD', 'FIGURE']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'NOSCRIPT', 'TEMPLATE', 'BUTTON', 'svg', 'SVG']);
const tidy = (s) => s.replace(/[ \t ]+/g, ' ');

function inline(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { out += tidy(n.nodeValue.replace(/\n/g, ' ')); continue; }
    if (n.nodeType !== 1 || SKIP.has(n.nodeName)) continue;
    const tag = n.nodeName;
    if (tag === 'BR') { out += '  \n'; continue; }
    if (tag === 'IMG') { if (n.alt) out += n.alt; continue; }
    if (BLOCK.has(tag)) { out += ` ${inline(n)} `; continue; } // a block inside a table cell or heading
    const inner = inline(n);
    const css = (n.getAttribute('style') || '').toLowerCase();
    const bold = tag === 'STRONG' || tag === 'B' || /font-weight:\s*(bold|[6-9]00)/.test(css);
    const italic = tag === 'EM' || tag === 'I' || /font-style:\s*italic/.test(css);
    const strike = tag === 'DEL' || tag === 'S' || tag === 'STRIKE' || /line-through/.test(css);
    if (!inner.trim()) { out += inner; continue; }
    const wrap = (mark, s) => { const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/); return `${m[1]}${mark}${m[2]}${mark}${m[3]}`; };
    if (tag === 'CODE' || tag === 'KBD' || tag === 'SAMP') out += `\`${inner.trim()}\``;
    else if (tag === 'A' && /^https?:/i.test(n.getAttribute('href') || '') && inner.trim() !== n.getAttribute('href')) out += `[${inner.trim()}](${n.getAttribute('href')})`;
    else {
      let s = inner;
      if (strike) s = wrap('~~', s);
      if (italic) s = wrap('*', s);
      if (bold) s = wrap('**', s);
      out += s;
    }
  }
  return out;
}

const clean = (s) => s.split('\n').map((l) => l.replace(/^ +(?=\S)/, '').replace(/ +$/, (m) => (m.length >= 2 ? '  ' : ''))).join('\n').trim();

// Ordered-list numbering: the list's own type / list-style-type, else (Jira) its nesting depth.
let depthStyles = false;
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const roman = (n) => ROMAN.reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
const alpha = (n) => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); } return s; };
const listStyle = (node, depth) => {
  const css = (node.getAttribute('style') || '').match(/list-style-type\s*:\s*([a-z-]+)/i)?.[1];
  const type = node.getAttribute('type');
  if (type && /^[aAiI1]$/.test(type)) return type;
  if (css) return { 'lower-alpha': 'a', 'lower-latin': 'a', 'upper-alpha': 'A', 'upper-latin': 'A', 'lower-roman': 'i', 'upper-roman': 'I' }[css.toLowerCase()] || '1';
  return depthStyles ? ['1', 'a', 'i'][depth % 3] : '1';
};
const numberAs = (style, n) => (style === 'a' ? alpha(n) : style === 'A' ? alpha(n).toUpperCase() : style === 'i' ? roman(n) : style === 'I' ? roman(n).toUpperCase() : String(n));

function list(node, depth) {
  const ordered = node.nodeName === 'OL';
  const style = ordered ? listStyle(node, depth) : null;
  let n = Number(node.getAttribute('start')) || 1;
  const pad = '   '.repeat(depth);
  const lines = [];
  for (const li of node.children) {
    if (li.nodeName !== 'LI') { if (li.nodeName === 'UL' || li.nodeName === 'OL') lines.push(list(li, depth + 1)); continue; }
    const marker = ordered ? `${numberAs(style, n++)}.` : '-';
    const text = [];
    const nested = [];
    let run = '';
    const flush = () => { const t = clean(run); if (t) text.push(t); run = ''; };
    for (const c of li.childNodes) {
      if (c.nodeType === 1 && (c.nodeName === 'UL' || c.nodeName === 'OL')) { flush(); nested.push(list(c, depth + 1)); }
      else if (c.nodeType === 1 && BLOCK.has(c.nodeName)) { flush(); const t = clean(inline(c)); if (t) text.push(t); }
      else if (c.nodeType === 3) run += tidy(c.nodeValue.replace(/\n/g, ' '));
      else if (c.nodeType === 1 && !SKIP.has(c.nodeName)) run += inline({ childNodes: [c] });
    }
    flush();
    const body = text.filter(Boolean).join('  \n').split('\n').map((l, i) => (i ? `${pad}   ${l.trim()}` : l)).join('\n');
    lines.push(`${pad}${marker} ${body}`, ...nested);
  }
  return lines.join('\n');
}

function table(node) {
  const rows = [...node.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => clean(inline(c)).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/')));
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r) => `| ${Array.from({ length: width }, (_, i) => r[i] || '').join(' | ')} |`;
  return [line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n');
}

function blocks(node, out) {
  let run = '';
  const flush = () => { const t = clean(run); if (t) out.push(t); run = ''; };
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { run += tidy(n.nodeValue.replace(/\n/g, ' ')); continue; }
    if (n.nodeType !== 1 || SKIP.has(n.nodeName)) continue;
    const tag = n.nodeName;
    if (!BLOCK.has(tag)) { run += inline({ childNodes: [n] }); continue; }
    flush();
    if (/^H[1-6]$/.test(tag)) { const t = clean(inline(n)).replace(/\s*\n\s*/g, ' ').replace(/^\*\*(.*)\*\*$/, '$1'); if (t) out.push(`${'#'.repeat(Number(tag[1]))} ${t}`); }
    else if (tag === 'UL' || tag === 'OL') { const l = list(n, 0); if (l.trim()) out.push(l); }
    else if (tag === 'TABLE') { const t = table(n); if (t) out.push(t); }
    else if (tag === 'PRE') out.push(`\`\`\`\n${n.textContent.replace(/\n$/, '')}\n\`\`\``);
    else if (tag === 'HR') out.push('---');
    else if (tag === 'BLOCKQUOTE') { const inner = []; blocks(n, inner); if (inner.length) out.push(inner.join('\n\n').split('\n').map((l) => `> ${l}`).join('\n')); }
    else if (tag === 'P' || tag === 'DT' || tag === 'DD') { const t = clean(inline(n)); if (t) out.push(t); }
    else blocks(n, out); // div, section, li outside a list…
  }
  flush();
}

export function htmlToMarkdown(html) {
  // Jira and Confluence (their editor marks copied HTML with data-pm-slice) draw nested numbered lists as
  // 1. / a. / i. by nesting depth without saying so in the HTML; keep those markers.
  depthStyles = /data-pm-slice|ak-renderer|ak-editor/i.test(html);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  blocks(doc.body, out);
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Rich text from a paste event as Markdown, or null when there is only plain text.
export function pastedMarkdown(e) {
  const html = e.clipboardData?.getData('text/html');
  if (!html || !/<(p|div|h[1-6]|ul|ol|li|table|br|strong|b|em)\b/i.test(html)) return null;
  const md = htmlToMarkdown(html);
  return md || null;
}
