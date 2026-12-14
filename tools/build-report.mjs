// Builds report.html and report.pdf from <runDir>/results.json.
// Usage: npm run report -- projects/<project>/stories/<KEY>/runs/<run>
// Branding (title, logo, accent, prepared-by) comes from the nearest projects/<project>/project.json above
// the run folder; tester and browser default to the workspace user.json. Bug drafts for this run are read
// from the story's bugs.md, so edits made there (VS Code or the app) show up in the report.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { parseBugs, assignIds } from './lib/bugs.mjs';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const findUp = (dir, name) => {
  for (let d = dir; d !== path.dirname(d); d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, name))) return path.join(d, name);
  }
  return null;
};
const readJson = (p, fallback) => (p && fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback);

const runDir = path.resolve(process.argv[2] || '');
const resultsPath = path.join(runDir, 'results.json');
if (!fs.existsSync(resultsPath)) {
  console.error(`results.json not found in ${runDir}`);
  process.exit(1);
}

const run = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
const runName = path.basename(runDir);
const projectFile = findUp(runDir, 'project.json');
const projectJson = readJson(projectFile, {});
const user = readJson(path.join(workspace, 'user.json'), {});
const branding = projectJson.branding || {};
const project = {
  name: branding.reportTitle || projectJson.name || 'Test',
  accent: /^#[0-9a-f]{6}$/i.test(branding.accent || '') ? branding.accent : '#c2571f',
  preparedBy: branding.preparedBy || '',
  tester: run.tester || user.name || '',
  browser: run.browser || user.browser || '',
};

// Logo embedded as a data URI so the HTML stays portable and the PDF always has it.
const logo = (() => {
  if (!branding.logo || !projectFile) return '';
  const p = path.resolve(path.dirname(projectFile), branding.logo);
  if (!p.startsWith(path.dirname(projectFile)) || !fs.existsSync(p)) return '';
  const ext = path.extname(p).slice(1).toLowerCase();
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[ext];
  return mime ? `data:${mime};base64,${fs.readFileSync(p).toString('base64')}` : '';
})();

// Bug drafts from the story's bugs.md that belong to this run (stories only; smoke runs have none).
const storyDir = path.basename(path.dirname(runDir)) === 'runs' ? path.dirname(path.dirname(runDir)) : null;
const tests = run.tests || [];
const testIds = new Set(tests.map((t) => t.id));
const bugs = (() => {
  if (!storyDir || !fs.existsSync(path.join(storyDir, 'bugs.md'))) return [];
  const all = assignIds(parseBugs(fs.readFileSync(path.join(storyDir, 'bugs.md'), 'utf8')));
  return all.filter((b) => b.status !== 'dropped' && (b.run ? b.run === runName : testIds.has(b.foundIn)));
})();
const bugFor = (t) => bugs.filter((b) => b.foundIn === t.id);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = (s) => esc(s).replace(/\n/g, '<br>');
const STATUSES = ['Passed', 'Failed', 'Blocked', 'Not Executed'];
const slug = (s) => String(s || '').toLowerCase().replace(/\s+/g, '-');
const counts = Object.fromEntries(STATUSES.map((s) => [s, tests.filter((t) => t.status === s).length]));
const executed = tests.length - counts['Not Executed'];
const passRate = executed ? Math.round((counts.Passed / executed) * 100) : 0;
const legacyDefects = tests.filter((t) => t.defect && !bugFor(t).length);
const fileRel = (p) => (storyDir && /^runs\//.test(p) ? path.relative(runDir, path.join(storyDir, p)).replace(/\\/g, '/') : p);

const list = (items, ordered = false) =>
  items?.length ? `<${ordered ? 'ol' : 'ul'}>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>` : '<p class="muted">-</p>';
const bugTag = (b) => `${esc(b.id)}${b.jira ? ` / ${esc(b.jira)}` : ''}`;

const evidence = (t) => {
  const e = t.evidence || {};
  const parts = [];
  if (e.video?.toLowerCase().endsWith('.gif')) {
    parts.push(`<figure class="wide"><img src="${esc(e.video)}" alt="Screen recording"><figcaption>Screen recording · <code>${esc(e.video)}</code></figcaption></figure>`);
  } else if (e.video) {
    const first = e.screenshots?.[0];
    const poster = typeof first === 'string' ? first : first?.path;
    parts.push(`<figure class="video wide">
      <video controls preload="metadata" src="${esc(e.video)}"${poster ? ` poster="${esc(poster)}"` : ''}></video>
      <figcaption>Screen recording · <code>${esc(e.video)}</code></figcaption>
    </figure>`);
  }
  for (const s of e.screenshots || []) {
    const p = typeof s === 'string' ? s : s.path;
    const cap = typeof s === 'string' ? path.basename(s) : s.caption || path.basename(p);
    parts.push(`<figure><a href="${esc(p)}" target="_blank"><img src="${esc(p)}" alt="${esc(cap)}"></a><figcaption>${esc(cap)}</figcaption></figure>`);
  }
  if (e.trace) parts.push(`<p class="muted wide">Playwright trace: <code>${esc(e.trace)}</code> (open with <code>npx playwright show-trace</code>)</p>`);
  return parts.length ? `<h4>Evidence</h4><div class="evidence">${parts.join('')}</div>` : '';
};

const bugBlock = (b, { full = false } = {}) => `<div class="defect" id="${esc(b.id)}">
  <div class="defect-head"><span class="defect-id">${bugTag(b)}</span><span class="sev sev-${slug(b.severity)}">${esc(b.severity || 'Major')}</span>${b.priority ? `<span class="pill">${esc(b.priority)} priority</span>` : ''}<span class="pill">${b.status === 'logged' ? `Logged in Jira` : 'Draft'}</span></div>
  <h4 class="defect-title">${esc(b.title)}</h4>
  ${full && b.environment ? `<p><strong>Environment:</strong> ${esc(b.environment)}</p>` : ''}
  ${full && b.foundIn ? `<p><strong>Found in:</strong> <a href="#${esc(b.foundIn)}">${esc(b.foundIn)}</a></p>` : ''}
  ${b.preconditions?.length ? `<p><strong>Preconditions</strong></p>${list(b.preconditions)}` : ''}
  ${b.steps?.length ? `<p><strong>Steps to reproduce</strong></p>${list(b.steps, true)}` : ''}
  <div class="grid2"><div><p><strong>Expected</strong></p><p>${nl(b.expected) || '-'}</p></div><div><p><strong>Actual</strong></p><p>${nl(b.actual) || '-'}</p></div></div>
  ${full && b.attachments?.length ? `<p><strong>Attachments:</strong> ${b.attachments.map((a) => `<a href="${esc(fileRel(a))}">${esc(a.split('/').pop())}</a>`).join(', ')}</p>` : ''}
  ${b.notes ? `<p><strong>Notes:</strong> ${nl(b.notes)}</p>` : ''}
</div>`;

const legacyDefectBlock = (d) => bugBlock({ id: 'Defect', jira: d.jira || '', title: d.title, severity: d.severity, priority: d.priority, status: d.jira ? 'logged' : 'draft', steps: d.steps, expected: d.expected, actual: d.actual, notes: d.notes });

const testBlock = (t) => `<section class="test" id="${esc(t.id)}">
  <header>
    <div>
      <span class="tid">${esc(t.id)}</span>
      <h3>${esc(t.title)}</h3>
      <p class="meta">${[t.type === 'story-scenario' ? 'Story scenario' : 'Test case', t.portal, t.role].filter(Boolean).map(esc).join(' &middot; ')}</p>
    </div>
    <span class="badge ${slug(t.status)}">${esc(t.status)}</span>
  </header>
  ${t.preconditions?.length ? `<h4>Preconditions</h4>${list(t.preconditions)}` : ''}
  <h4>Steps</h4>${list(t.steps, true)}
  <div class="grid2">
    <div><h4>Expected result</h4><p>${nl(t.expected)}</p></div>
    <div><h4>Actual result</h4><p>${nl(t.actual) || '<span class="muted">-</span>'}</p></div>
  </div>
  ${t.notes ? `<h4>Notes</h4><p>${nl(t.notes)}</p>` : ''}
  ${bugFor(t).length ? `<h4>Bug</h4><p>${bugFor(t).map((b) => `<a href="#${esc(b.id)}">${bugTag(b)}</a> &middot; ${esc(b.title)} <span class="sev sev-${slug(b.severity)}">${esc(b.severity)}</span>`).join('<br>')}</p>` : ''}
  ${evidence(t)}
  ${t.defect && !bugFor(t).length ? legacyDefectBlock(t.defect) : ''}
</section>`;

const bar = STATUSES.filter((s) => counts[s]).map((s) => `<span class="seg ${slug(s)}" style="flex:${counts[s]}" title="${s}: ${counts[s]}"></span>`).join('');
const title = `${project.name}${run.sprint ? ` — ${run.sprint}` : ''}`;
const subtitle = run.story ? `${run.story.key}: ${run.story.title}` : run.scope || '';
const generated = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} Test Report${run.story ? ` · ${esc(run.story.key)}` : ''}</title>
<style>
  :root { --ink:#22201c; --muted:#6b665d; --line:#e4e0d8; --bg:#f6f5f1; --card:#fff; --soft:#f1efe9; --accent:${project.accent};
          --pass:#2f8a4d; --fail:#c0392b; --block:#b7791f; --ne:#7a756b; }
  * { box-sizing:border-box; }
  body { margin:0; font:14px/1.55 "Segoe UI", Roboto, Arial, sans-serif; color:var(--ink); background:var(--bg); }
  main { max-width:1080px; margin:0 auto; padding:0 16px 64px; }
  .masthead { border-top:6px solid var(--accent); background:var(--card); border-bottom:1px solid var(--line); margin-bottom:24px; }
  .masthead .inner { max-width:1080px; margin:0 auto; padding:22px 16px 18px; display:flex; gap:20px; align-items:center; }
  .masthead img { max-height:46px; max-width:180px; object-fit:contain; }
  .masthead .eyebrow { font-size:11px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:var(--accent); }
  h1 { font-size:25px; margin:2px 0 2px; line-height:1.25; } h2 { font-size:18px; margin:34px 0 12px; padding-bottom:6px; border-bottom:2px solid var(--line); }
  h3 { font-size:16px; margin:2px 0; } h4 { font-size:12px; text-transform:uppercase; letter-spacing:.05em; color:var(--muted); margin:16px 0 6px; }
  .muted, .meta { color:var(--muted); } .meta { margin:0; font-size:13px; }
  .info { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:8px 24px; background:var(--card); border:1px solid var(--line); border-radius:10px; padding:14px 18px; }
  .info div span { display:block; font-size:11.5px; color:var(--muted); }
  .stats { display:grid; grid-template-columns:repeat(6,1fr); gap:10px; margin-top:14px; } @media screen and (max-width:760px){ .stats { grid-template-columns:repeat(3,1fr); } }
  .stat { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:10px 14px; border-top:3px solid var(--line); }
  .stat b { display:block; font-size:22px; } .stat span { font-size:12px; color:var(--muted); }
  .stat.passed { border-top-color:var(--pass); } .stat.failed { border-top-color:var(--fail); } .stat.blocked { border-top-color:var(--block); } .stat.not-executed { border-top-color:var(--ne); } .stat.rate { border-top-color:var(--accent); }
  .bar { display:flex; height:10px; border-radius:99px; overflow:hidden; margin-top:12px; background:var(--soft); gap:2px; }
  .seg.passed { background:var(--pass); } .seg.failed { background:var(--fail); } .seg.blocked { background:var(--block); } .seg.not-executed { background:var(--ne); }
  table { width:100%; border-collapse:collapse; background:var(--card); border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  th, td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--line); vertical-align:top; } th { background:var(--soft); font-size:12px; } td:first-child { white-space:nowrap; }
  tr:last-child td { border-bottom:0; }
  a { color:var(--accent); }
  .test { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:18px 20px; margin:16px 0; }
  .test header { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
  .tid { font-size:12px; font-weight:700; color:var(--accent); }
  .badge { padding:3px 10px; border-radius:999px; font-size:12px; font-weight:600; color:#fff; white-space:nowrap; }
  .passed.badge { background:var(--pass); } .failed.badge { background:var(--fail); } .blocked.badge { background:var(--block); } .not-executed.badge { background:var(--ne); }
  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:16px; } @media (max-width:640px){ .grid2 { grid-template-columns:1fr; } }
  ol, ul { margin:0; padding-left:20px; } p { margin:4px 0; }
  .evidence { display:grid; grid-template-columns:1fr 1fr; gap:14px; } .evidence .wide { grid-column:1 / -1; }
  figure { margin:0; } figure img, figure video { width:100%; border:1px solid var(--line); border-radius:6px; display:block; }
  figcaption { font-size:12px; color:var(--muted); margin-top:4px; }
  .defect { border-left:4px solid var(--fail); background:#fcf4f2; padding:12px 16px; margin-top:16px; border-radius:6px; break-inside:avoid; }
  .defect-head { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
  .defect-id { font-weight:700; color:var(--fail); font-size:13px; }
  .defect-title { text-transform:none; letter-spacing:0; font-size:15px; color:var(--ink); margin:6px 0 8px; }
  .sev { font-size:11.5px; font-weight:700; padding:1px 8px; border-radius:99px; background:var(--soft); color:var(--muted); }
  .sev-critical { background:var(--fail); color:#fff; } .sev-major { background:#f6d9d3; color:var(--fail); } .sev-minor { background:#f5ebd3; color:var(--block); }
  .pill { font-size:11.5px; padding:1px 8px; border-radius:99px; border:1px solid var(--line); color:var(--muted); }
  code { font-size:12px; background:var(--soft); padding:1px 4px; border-radius:3px; word-break:break-all; }
  .foot { margin-top:40px; padding-top:14px; border-top:1px solid var(--line); font-size:12px; color:var(--muted); display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  @media print {
    body { background:#fff; } main { padding:0; } .masthead { border-bottom:0; margin-bottom:12px; } .masthead .inner { padding:6px 0 12px; }
    .test { border-color:#d9d5cc; break-inside:auto; } .test header, figure, tr { break-inside:avoid; } h2 { break-after:avoid; }
    figure.video video { display:none; }
    figure.video::before { content:"Screen recording attached with this report (see file path below)."; display:block; font-size:12px; color:#555; padding:10px; border:1px dashed #bbb; border-radius:6px; }
  }
</style></head>
<body>
<div class="masthead"><div class="inner">
  ${logo ? `<img src="${logo}" alt="${esc(project.name)} logo">` : ''}
  <div>
    <div class="eyebrow">Test Execution Report</div>
    <h1>${esc(title)}</h1>
    <div class="muted">${esc(subtitle)}</div>
  </div>
</div></div>
<main>
  <div class="info">
    <div><span>Tested by</span>${esc(project.tester)}</div>
    <div><span>Execution date</span>${esc(run.date)}</div>
    <div><span>Environment</span>${esc(run.environment)}</div>
    <div><span>Browser / device</span>${esc(project.browser)}</div>
    ${run.build ? `<div><span>Build / release</span>${esc(run.build)}</div>` : ''}
    ${storyDir ? `<div><span>Run</span>${esc(runName)}</div>` : ''}
  </div>
  <div class="stats">
    <div class="stat"><b>${tests.length}</b><span>Total</span></div>
    ${STATUSES.map((s) => `<div class="stat ${slug(s)}"><b>${counts[s]}</b><span>${s}</span></div>`).join('')}
    <div class="stat rate"><b>${passRate}%</b><span>Pass rate (executed)</span></div>
  </div>
  ${tests.length ? `<div class="bar">${bar}</div>` : ''}
  ${run.summary ? `<h2>Summary</h2><p>${nl(run.summary)}</p>` : ''}
  <h2>Results overview</h2>
  <table><thead><tr><th>ID</th><th>Title</th><th>Portal / Role</th><th>Status</th><th>Bug</th></tr></thead><tbody>
  ${tests.map((t) => `<tr><td><a href="#${esc(t.id)}">${esc(t.id)}</a></td><td>${esc(t.title)}</td><td>${esc([t.portal, t.role].filter(Boolean).join(' / '))}</td><td><span class="badge ${slug(t.status)}">${esc(t.status)}</span></td><td>${bugFor(t).map((b) => `<a href="#${esc(b.id)}">${bugTag(b)}</a>`).join(', ') || (t.defect ? esc(t.defect.jira || t.defect.title) : '')}</td></tr>`).join('')}
  </tbody></table>
  ${bugs.length || legacyDefects.length ? `<h2>Bugs found (${bugs.length + legacyDefects.length})</h2><table><thead><tr><th>Bug</th><th>Title</th><th>Severity</th><th>Status</th><th>Test</th></tr></thead><tbody>
    ${bugs.map((b) => `<tr><td><a href="#${esc(b.id)}">${bugTag(b)}</a></td><td>${esc(b.title)}</td><td><span class="sev sev-${slug(b.severity)}">${esc(b.severity)}</span></td><td>${b.status === 'logged' ? 'Logged in Jira' : 'Draft'}</td><td><a href="#${esc(b.foundIn)}">${esc(b.foundIn)}</a></td></tr>`).join('')}
    ${legacyDefects.map((t) => `<tr><td>${esc(t.defect.jira || '-')}</td><td>${esc(t.defect.title)}</td><td><span class="sev sev-${slug(t.defect.severity)}">${esc(t.defect.severity)}</span></td><td>${t.defect.jira ? 'Logged in Jira' : 'Draft'}</td><td><a href="#${esc(t.id)}">${esc(t.id)}</a></td></tr>`).join('')}
  </tbody></table>` : ''}
  <h2>Detailed results</h2>
  ${tests.map(testBlock).join('')}
  ${bugs.length ? `<h2>Bug details</h2>${bugs.map((b) => bugBlock(b, { full: true })).join('')}` : ''}
  <div class="foot"><span>${project.preparedBy ? `Prepared by ${esc(project.preparedBy)} · ` : ''}Tested by ${esc(project.tester)}</span><span>Generated ${esc(generated)}</span></div>
</main></body></html>`;

const htmlPath = path.join(runDir, 'report.html');
fs.writeFileSync(htmlPath, html);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.goto('file:///' + htmlPath.replace(/\\/g, '/'), { waitUntil: 'load' });
await page.pdf({
  path: path.join(runDir, 'report.pdf'),
  format: 'A4',
  printBackground: true,
  margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' },
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: `<div style="font-size:8px;width:100%;padding:0 12mm;display:flex;justify-content:space-between;color:#777"><span>${esc(title)}${run.story ? ` · ${esc(run.story.key)}` : ''}${project.preparedBy ? ` · ${esc(project.preparedBy)}` : ''}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
});
await browser.close();
console.log(`Report written:\n  ${htmlPath}\n  ${path.join(runDir, 'report.pdf')}`);
