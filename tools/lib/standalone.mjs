// Turns a run's report.html into one self-contained file for sharing: screenshots, GIFs and (within a size
// budget) videos are embedded as data URIs, so the file opens anywhere without the run folder next to it.
import fs from 'node:fs';
import path from 'node:path';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', webm: 'video/webm', mp4: 'video/mp4' };
const VIDEO_BUDGET = 150 * 1024 * 1024; // total video bytes embedded; larger runs keep a note instead

export function standaloneReport(runDir) {
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
  const local = (ref) => {
    if (!ref || /^(?:[a-z]+:|#|\/)/i.test(ref)) return null;
    const abs = path.resolve(runDir, decodeURIComponent(ref));
    // Evidence lives in the run folder, bug attachments may point at a sibling run of the same story.
    if (!abs.startsWith(path.dirname(path.dirname(runDir)) + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
    return abs;
  };
  const dataUri = (abs) => {
    const mime = MIME[path.extname(abs).slice(1).toLowerCase()];
    return mime ? `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}` : null;
  };
  let videoBytes = 0;
  let skipped = 0;

  let out = html.replace(/<video([^>]*?)\ssrc="([^"]+)"([^>]*)><\/video>/g, (m, a, src, b) => {
    const abs = local(src);
    if (!abs) return m;
    const size = fs.statSync(abs).size;
    if (videoBytes + size > VIDEO_BUDGET) { skipped++; return `<p class="muted">Recording ${path.basename(abs)} is not embedded (too large for one file); it is in the full report package.</p>`; }
    videoBytes += size;
    return `<video${a.replace(/\sposter="[^"]*"/, '')} src="${dataUri(abs)}"${b}></video>`;
  });
  out = out.replace(/\ssrc="([^"]+)"/g, (m, src) => { const abs = local(src); const d = abs && dataUri(abs); return d ? ` src="${d}"` : m; });
  // Links to local files can't follow the file around: keep the text, drop the link.
  out = out.replace(/<a href="([^"#][^"]*)"(?: target="_blank")?>([\s\S]*?)<\/a>/g, (m, href, inner) => (local(href) || !/^[a-z]+:/i.test(href) ? inner : m));
  if (skipped) out = out.replace('</main>', `<p class="muted">${skipped} recording(s) were too large to embed; download the full report package to get them.</p></main>`);
  return out;
}
