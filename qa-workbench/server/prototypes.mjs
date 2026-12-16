// Clickable prototypes (HTML mock-ups from the product owner), kept per project in a sprint library:
// projects/<id>/prototypes/<protoId>/prototype.json + site/ (the prototype's own files, any layout).
// A prototype can cover one story or a whole sprint; stories link to it in status.json → prototypes
// [{ id, focus }], where focus says which screens or flow matter for that story.
// Prototypes are served on their own local port (see index.mjs), so their scripts run normally but in an
// origin that can't reach the app's API. Each story's review of them is in prototype-review.md.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { projectDir, storyDir, readJson, writeJson, getUser, getProject, HttpError } from './workspace.mjs';

const PROTO_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
export const MAX_PROTO_FILE = 50 * 1024 * 1024;
export const MAX_PROTO_TOTAL = 300 * 1024 * 1024;
export const MAX_PROTO_FILES = 3000;
const isHtml = (f) => /\.html?$/i.test(f);

const libDir = (id) => path.join(projectDir(id), 'prototypes');
export const protoDir = (id, pid) => {
  if (!PROTO_ID.test(pid || '')) throw new HttpError(400, 'Invalid prototype id');
  const dir = path.join(libDir(id), pid);
  if (!fs.existsSync(path.join(dir, 'prototype.json'))) throw new HttpError(404, 'Prototype not found');
  return dir;
};
export const siteDir = (id, pid) => path.join(protoDir(id, pid), 'site');

// Every file of a prototype, as forward-slash paths relative to site/.
const walk = (dir, base = '') => {
  let out = [];
  let entries = [];
  try { entries = fs.readdirSync(path.join(dir, base), { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out = out.concat(walk(dir, rel));
    else if (e.isFile()) out.push({ path: rel, size: fs.statSync(path.join(dir, rel)).size });
  }
  return out;
};

// A relative path from an upload or a zip, made safe: no drive letters, no "..", no hidden segments.
const safeRel = (p) => {
  const parts = String(p || '').replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  if (!parts.length || parts.some((x) => x === '..' || x.startsWith('.') || /[<>:"|?*\x00-\x1f]/.test(x) || x.length > 120)) return null;
  return parts.join('/');
};

// The page a prototype opens on: index.html nearest the top, else the shallowest HTML page.
const guessEntry = (files) => {
  const html = files.map((f) => f.path).filter(isHtml).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  return html.find((f) => /(^|\/)index\.html?$/i.test(f)) || html[0] || null;
};

const linkedStories = (id) => {
  const map = {};
  const sdir = path.join(projectDir(id), 'stories');
  let keys = [];
  try { keys = fs.readdirSync(sdir); } catch { return map; }
  for (const k of keys) {
    for (const l of readJson(path.join(sdir, k, 'status.json'), {})?.prototypes || []) (map[l.id] = map[l.id] || []).push(k);
  }
  return map;
};

const summary = (id, pid, links) => {
  const dir = path.join(libDir(id), pid);
  const meta = readJson(path.join(dir, 'prototype.json'), {});
  const files = walk(path.join(dir, 'site'));
  return {
    id: pid, name: meta.name || pid, sprint: meta.sprint || null, entry: meta.entry || guessEntry(files),
    pages: files.map((f) => f.path).filter(isHtml), fileCount: files.length, size: files.reduce((a, f) => a + f.size, 0),
    addedAt: meta.addedAt || null, addedBy: meta.addedBy || null, stories: links?.[pid] || [],
  };
};

export const listPrototypes = (id) => {
  const links = linkedStories(id);
  let ids = [];
  try { ids = fs.readdirSync(libDir(id)).filter((p) => PROTO_ID.test(p) && fs.existsSync(path.join(libDir(id), p, 'prototype.json'))); } catch { return []; }
  return ids.map((pid) => summary(id, pid, links)).sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
};
export const getPrototype = (id, pid) => { protoDir(id, pid); return summary(id, pid, linkedStories(id)); };

const slug = (s) => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'prototype';
const checkSprint = (id, sprint) => {
  if (!sprint) return null;
  if (!getProject(id).environments.environments?.[sprint]) throw new HttpError(400, 'Unknown sprint');
  return sprint;
};

export const createPrototype = (id, { name, sprint }) => {
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!name) throw new HttpError(400, 'Give the prototype a name');
  sprint = checkSprint(id, sprint);
  let pid = slug(name);
  for (let n = 2; fs.existsSync(path.join(libDir(id), pid)); n++) pid = `${slug(name).slice(0, 55)}-${n}`;
  const dir = path.join(libDir(id), pid);
  fs.mkdirSync(path.join(dir, 'site'), { recursive: true });
  writeJson(path.join(dir, 'prototype.json'), { name, sprint, entry: null, addedAt: new Date().toISOString(), addedBy: getUser().name || null });
  return getPrototype(id, pid);
};

export const updatePrototype = (id, pid, patch = {}) => {
  const dir = protoDir(id, pid);
  const meta = readJson(path.join(dir, 'prototype.json'), {});
  if (patch.name !== undefined) {
    meta.name = String(patch.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!meta.name) throw new HttpError(400, 'Give the prototype a name');
  }
  if (patch.sprint !== undefined) meta.sprint = checkSprint(id, patch.sprint);
  if (patch.entry !== undefined) {
    const entry = safeRel(patch.entry);
    if (!entry || !isHtml(entry) || !fs.existsSync(path.join(dir, 'site', entry))) throw new HttpError(400, 'The start page must be one of the prototype\'s HTML pages');
    meta.entry = entry;
  }
  writeJson(path.join(dir, 'prototype.json'), meta);
  return getPrototype(id, pid);
};

const room = (dir, adding, count = 1) => {
  const files = walk(dir);
  if (files.length + count > MAX_PROTO_FILES) throw new HttpError(413, `A prototype can have at most ${MAX_PROTO_FILES} files`);
  if (files.reduce((a, f) => a + f.size, 0) + adding > MAX_PROTO_TOTAL) throw new HttpError(413, `A prototype can be at most ${MAX_PROTO_TOTAL / 1024 / 1024} MB`);
};
const setDefaultEntry = (dir) => {
  const meta = readJson(path.join(dir, 'prototype.json'), {});
  if (meta.entry && fs.existsSync(path.join(dir, 'site', meta.entry))) return;
  meta.entry = guessEntry(walk(path.join(dir, 'site')));
  writeJson(path.join(dir, 'prototype.json'), meta);
};

export const addPrototypeFile = (id, pid, relPath, buffer) => {
  const dir = protoDir(id, pid);
  const rel = safeRel(relPath);
  if (!rel) throw new HttpError(400, `Not a usable file path: ${relPath}`);
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new HttpError(400, 'Empty file');
  if (buffer.length > MAX_PROTO_FILE) throw new HttpError(413, `Files can be at most ${MAX_PROTO_FILE / 1024 / 1024} MB`);
  room(path.join(dir, 'site'), buffer.length);
  const to = path.join(dir, 'site', rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, buffer);
  setDefaultEntry(dir);
  return { path: rel };
};

// Minimal .zip reader (stored and deflated entries, which is what Windows, macOS and design tools write).
const readZip = (buf) => {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new HttpError(400, 'This is not a valid .zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) throw new HttpError(400, 'This .zip is too large (zip64); unzip it and add the folder instead');
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new HttpError(400, 'This .zip file is damaged');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString(flags & 0x800 ? 'utf8' : 'latin1');
    p += 46 + nlen + elen + clen;
    if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\.DS_Store$/.test(name)) continue;
    if (flags & 1) throw new HttpError(400, 'Password-protected .zip files are not supported');
    if (usize > MAX_PROTO_FILE) throw new HttpError(413, `${name} is larger than ${MAX_PROTO_FILE / 1024 / 1024} MB`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: MAX_PROTO_FILE });
    else throw new HttpError(400, `${name} uses a compression this app can't read; unzip it and add the folder instead`);
    out.push({ name, data });
  }
  return out;
};

export const addPrototypeZip = (id, pid, buffer) => {
  const dir = protoDir(id, pid);
  const entries = readZip(buffer).map((e) => ({ rel: safeRel(e.name), data: e.data })).filter((e) => e.rel);
  if (!entries.length) throw new HttpError(400, 'The .zip has no files');
  // A zip of one folder: keep its contents, not the wrapping folder.
  const tops = new Set(entries.map((e) => e.rel.split('/')[0]));
  const strip = tops.size === 1 && entries.every((e) => e.rel.includes('/'));
  room(path.join(dir, 'site'), entries.reduce((a, e) => a + e.data.length, 0), entries.length);
  for (const e of entries) {
    const rel = strip ? e.rel.split('/').slice(1).join('/') : e.rel;
    const to = path.join(dir, 'site', rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, e.data);
  }
  setDefaultEntry(dir);
  return { files: entries.length };
};

export const deletePrototype = (id, pid) => {
  const dir = protoDir(id, pid);
  const stories = linkedStories(id)[pid] || [];
  if (stories.length) throw new HttpError(409, `Still used by ${stories.join(', ')}. Remove it from ${stories.length === 1 ? 'that story' : 'those stories'} first.`);
  fs.rmSync(dir, { recursive: true, force: true });
  return { ok: true };
};

// ---------- story links ----------
export const setStoryPrototypes = (id, key, list) => {
  const dir = storyDir(id, key);
  const seen = new Set();
  const clean = (Array.isArray(list) ? list : []).filter((l) => l && !seen.has(l.id) && seen.add(l.id)).map((l) => {
    protoDir(id, l.id);
    return { id: l.id, focus: String(l.focus || '').replace(/\s+/g, ' ').trim().slice(0, 400) };
  });
  const file = path.join(dir, 'status.json');
  const st = readJson(file, {});
  st.prototypes = clean;
  st.updatedAt = new Date().toISOString();
  writeJson(file, st);
  return storyPrototypes(id, key);
};

export const storyPrototypes = (id, key) => {
  const dir = storyDir(id, key);
  const links = linkedStories(id);
  const linked = (readJson(path.join(dir, 'status.json'), {})?.prototypes || [])
    .filter((l) => PROTO_ID.test(l.id || '') && fs.existsSync(path.join(libDir(id), l.id, 'prototype.json')))
    .map((l) => ({ ...summary(id, l.id, links), focus: l.focus || '' }));
  return { linked, review: latestReview(dir) };
};

// The story's prototype review: prototype-review.md plus the screenshots of the review folder it names.
const latestReview = (dir) => {
  const file = path.join(dir, 'prototype-review.md');
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const runsDir = path.join(dir, 'prototype-review');
  let runs = [];
  try { runs = fs.readdirSync(runsDir).filter((r) => fs.statSync(path.join(runsDir, r)).isDirectory()).sort(); } catch { /* none */ }
  const named = text.match(/prototype-review\/([0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]+)/)?.[1];
  const run = named && runs.includes(named) ? named : runs.at(-1) || null;
  let shots = [];
  if (run) { try { shots = fs.readdirSync(path.join(runsDir, run, 'screenshots')).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort(); } catch { /* none */ } }
  return { text, run, shots, updatedAt: fs.statSync(file).mtime.toISOString() };
};
