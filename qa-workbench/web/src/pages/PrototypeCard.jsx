import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MonitorPlay, Plus, ExternalLink, X, Trash2, FolderOpen, FileArchive, Files, ScanSearch, ChevronDown, ChevronUp, Library, UploadCloud, CheckCircle2, AlertTriangle } from 'lucide-react';
import { api, fileUrl, useResource } from '../lib/api.js';
import Markdown from '../components/Markdown.jsx';
import { Button, Card, Field, Modal, Segmented, useToast, stagger, ease, timeAgo } from '../components/ui.jsx';
import { LiveRun, useRun } from './RunTab.jsx';

const reviewKey = (key) => `_review~${key}`;
const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const protoUrl = (port, projectId, p, page = p.entry) => `http://localhost:${port}/${projectId}/${p.id}/${String(page || '').split('/').map(encodeURIComponent).join('/')}`;

// Step 3 of Intake: the story's clickable prototypes (from the sprint's prototype library) and a review of
// them against the extracted requirements, in a visible Chrome window. The review is saved as
// prototype-review.md and used by test design and test runs.
export default function PrototypeCard({ projectId, s, extracted, ...motionProps }) {
  const base = `/projects/${projectId}/stories/${encodeURIComponent(s.key)}`;
  const toast = useToast();
  const data = useResource(`${base}/prototypes`, { match: (ev) => ev.project === projectId });
  const [run, setRun] = useRun(projectId, reviewKey(s.key), null, `${base}/prototype-review`);
  const [adding, setAdding] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const linked = data.data?.linked || [];
  const review = data.data?.review;
  const port = data.data?.port;
  const live = run && run.state !== 'done';

  const saveLinks = async (list) => {
    try { await api(`${base}/prototypes`, { method: 'PUT', body: { prototypes: list.map(({ id, focus }) => ({ id, focus })) } }); data.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const start = async () => {
    try { setRun(await api(`${base}/prototype-review`, { method: 'POST', body: {} })); } catch (e) { toast(e.message, 'err'); }
  };

  return (
    <Card {...motionProps}>
      <div className="card-head">
        <MonitorPlay size={16} /><h3>3 · Clickable prototype</h3><span className="badge outline">Optional</span>
        <span className="muted" style={{ fontSize: 12.5 }}>Skip it when there is no prototype</span>
        <div className="actions"><Button size="sm" icon={Plus} onClick={() => setAdding(true)} disabled={live}>Add prototype</Button></div>
      </div>
      <div className="card-body" style={{ display: 'grid', gap: 12 }}>
        {!linked.length && !data.loading && (
          <div className="proto-empty muted">No prototype for this story? Skip this step: test design works from the requirements alone. When the product owner shares one, add it here (a single file, a folder or a .zip) or pick one already added for this sprint, even after the cases are designed.</div>
        )}
        {linked.length > 0 && (
          <div className="proto-list">
            <AnimatePresence initial={false}>
              {linked.map((p) => (
                <motion.div key={p.id} className="proto-row" layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2, ease }}>
                  <span className="proto-ic"><MonitorPlay size={18} /></span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row-gap" style={{ flexWrap: 'wrap' }}>
                      <b>{p.name}</b>
                      <span className="muted" style={{ fontSize: 12 }}>{p.pages.length} page{p.pages.length === 1 ? '' : 's'} · {p.fileCount} file{p.fileCount === 1 ? '' : 's'} · {kb(p.size)}</span>
                      {p.stories.length > 1 && <span className="badge outline" title={p.stories.join(', ')}>Shared by {p.stories.length} stories</span>}
                    </div>
                    <FocusInput value={p.focus} disabled={live} onSave={(focus) => saveLinks(linked.map((x) => (x.id === p.id ? { ...x, focus } : x)))} />
                  </div>
                  {port && p.entry && <a className="btn sm" href={protoUrl(port, projectId, p)} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open</a>}
                  <Button size="sm" variant="ghost" icon={X} disabled={live} title="Remove from this story (stays in the sprint library)" aria-label={`Remove ${p.name}`}
                    onClick={() => saveLinks(linked.filter((x) => x.id !== p.id))} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}

        {live && <div className="proto-live"><LiveRun run={run} setRun={setRun} runBase={`${base}/prototype-review`} shotUrl={(p) => fileUrl(projectId, 'stories', s.key, 'prototype-review', run.run, ...p.split('/'))} /></div>}

        {!live && run?.state === 'done' && (
          <motion.div className={`card run-finished ${run.error ? 'err' : ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <span className="fin-ic">{run.error ? <AlertTriangle size={22} /> : <CheckCircle2 size={22} />}</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <b>Prototype review {run.run} {run.error ? 'ended' : 'finished'}</b>
              <div className="muted" style={{ fontSize: 13, marginTop: 2, whiteSpace: 'pre-wrap' }}>{run.error || run.summary || 'The review is below.'}</div>
              {run.warnings?.map((w) => <div key={w} className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{w}</div>)}
            </div>
            <div className="fin-actions"><Button icon={X} onClick={() => setRun(null)}>Dismiss</Button></div>
          </motion.div>
        )}

        {review && !live && (
          <div className="proto-review">
            <button type="button" className="proto-review-head" onClick={() => setShowReview((v) => !v)}>
              <ScanSearch size={15} /><b>Prototype review</b>
              <span className="muted" style={{ fontSize: 12.5 }}>{review.run ? `${review.run} · ` : ''}updated {timeAgo(review.updatedAt)} · {review.shots.length} screenshot{review.shots.length === 1 ? '' : 's'}</span>
              <span className="spacer" />{showReview ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            <AnimatePresence initial={false}>
              {showReview && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1, transition: { duration: 0.25, ease } }} exit={{ height: 0, opacity: 0, transition: { duration: 0.15 } }} style={{ overflow: 'hidden' }}>
                  <div className="proto-review-body">
                    <Markdown text={review.text.replace(/^#\s+.*\n/, '')} />
                    {review.shots.length > 0 && (
                      <div className="proto-shots">
                        {review.shots.map((f) => {
                          const url = fileUrl(projectId, 'stories', s.key, 'prototype-review', review.run, 'screenshots', f);
                          return <a key={f} href={url} target="_blank" rel="noreferrer" title={f}><img src={url} alt={f} loading="lazy" /><span>{f.replace(/\.(png|jpe?g|webp)$/i, '')}</span></a>;
                        })}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {!live && (
          <div className="row-gap">
            <span className="muted" style={{ fontSize: 12.5 }}>
              {!linked.length ? 'Optional. Without a prototype, continue to test design as usual.'
                : !extracted ? 'Extract the requirements first: the review checks the prototype against them.'
                : 'Opens the prototype in Chrome and tries every requirement. Differences become open questions; test design uses the review.'}
            </span>
            <span className="spacer" />
            <Button variant={review ? undefined : 'primary'} icon={ScanSearch} disabled={!linked.length || !extracted} onClick={start}>{review ? 'Review again' : 'Review prototype'}</Button>
          </div>
        )}
      </div>
      <AddPrototypeModal open={adding} onClose={() => setAdding(false)} projectId={projectId} s={s} linked={linked}
        onAdd={async (p, focus) => { await saveLinks([...linked, { id: p.id, focus }]); setAdding(false); toast(`${p.name} added to ${s.key}`); }} />
    </Card>
  );
}

function FocusInput({ value, onSave, disabled }) {
  const [v, setV] = useState(value || '');
  useEffect(() => setV(value || ''), [value]);
  const save = () => { if (v.trim() !== (value || '')) onSave(v.trim()); };
  return (
    <input className="input proto-focus" value={v} disabled={disabled} placeholder="Which screens or flow this story covers, e.g. Profile > Edit photo (optional)"
      onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setV(value || ''); }} />
  );
}

// Files from a drop: folders are read recursively and keep their relative paths.
const readEntry = (entry, prefix = '') => new Promise((resolve) => {
  if (entry.isFile) return entry.file((f) => resolve([{ file: f, path: prefix + f.name }]), () => resolve([]));
  if (!entry.isDirectory) return resolve([]);
  const reader = entry.createReader();
  const all = [];
  const next = () => reader.readEntries(async (batch) => {
    if (!batch.length) { const nested = await Promise.all(all.map((e) => readEntry(e, `${prefix}${entry.name}/`))); return resolve(nested.flat()); }
    all.push(...batch); next();
  }, () => resolve([]));
  next();
});
const dropped = async (e) => {
  const entries = [...(e.dataTransfer.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (entries.length) return (await Promise.all(entries.map((x) => readEntry(x)))).flat();
  return [...e.dataTransfer.files].map((f) => ({ file: f, path: f.name }));
};
// A folder upload keeps paths inside the folder: "proto/index.html" becomes "index.html".
const stripTop = (items) => {
  const tops = new Set(items.map((i) => i.path.split('/')[0]));
  return tops.size === 1 && items.every((i) => i.path.includes('/')) ? items.map((i) => ({ ...i, path: i.path.split('/').slice(1).join('/') })) : items;
};
const nameFrom = (items) => {
  const first = items[0]?.path || '';
  const raw = first.includes('/') ? first.split('/')[0] : items.length === 1 ? first : '';
  return raw.replace(/\.(zip|html?)$/i, '').replace(/[_-]+/g, ' ').trim();
};

function AddPrototypeModal({ open, onClose, projectId, s, linked, onAdd }) {
  const toast = useToast();
  const lib = useResource(open ? `/projects/${projectId}/prototypes` : null, { match: (ev) => ev.project === projectId });
  const project = useResource(open ? `/projects/${projectId}` : null);
  const sprints = Object.entries(project.data?.environments?.environments || {});
  const [mode, setMode] = useState('upload');
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [sprint, setSprint] = useState(s.sprint || '');
  const [focus, setFocus] = useState('');
  const [busy, setBusy] = useState(null);
  const [made, setMade] = useState(null); // uploaded prototype waiting for its start page
  const [entry, setEntry] = useState('');
  const [drag, setDrag] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const folderRef = useRef(null), filesRef = useRef(null), zipRef = useRef(null);

  const library = (lib.data?.prototypes || []).filter((p) => !linked.some((l) => l.id === p.id));
  const inSprint = library.filter((p) => p.sprint === (s.sprint || null));
  const shown = showAll || !s.sprint ? library : inSprint;
  useEffect(() => {
    if (!open) return;
    setItems([]); setName(''); setFocus(''); setMade(null); setEntry(''); setBusy(null); setSprint(s.sprint || ''); setShowAll(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && lib.data) setMode(inSprint.length ? 'library' : 'upload'); }, [open, !!lib.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (list) => {
    if (!list.length) return;
    const zip = list.length === 1 && /\.zip$/i.test(list[0].path);
    const next = zip ? list : stripTop(list);
    setItems(next);
    if (!name.trim()) setName(nameFrom(list) || 'Prototype');
  };
  const htmlCount = items.filter((i) => /\.html?$/i.test(i.path)).length;
  const isZip = items.length === 1 && /\.zip$/i.test(items[0].path);
  const total = items.reduce((a, i) => a + i.file.size, 0);

  const upload = async () => {
    if (!isZip && !htmlCount) { toast('Add at least one HTML page (or a .zip that has one)', 'err'); return; }
    let p;
    try {
      setBusy({ done: 0, total: isZip ? 1 : items.length });
      p = await api(`/projects/${projectId}/prototypes`, { method: 'POST', body: { name, sprint: sprint || null } });
      const put = async (url, body, type) => {
        const res = await fetch(`/api/projects/${projectId}/prototypes/${p.id}/${url}`, { method: 'PUT', headers: { 'x-qa-workbench': '1', 'content-type': type || 'application/octet-stream' }, body });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'Upload failed');
      };
      if (isZip) await put('zip', items[0].file, 'application/zip');
      else {
        let done = 0;
        const queue = [...items];
        const worker = async () => { while (queue.length) { const it = queue.shift(); await put(`file?path=${encodeURIComponent(it.path)}`, it.file, it.file.type); setBusy((b) => ({ ...b, done: ++done })); } };
        await Promise.all([worker(), worker(), worker(), worker()]);
      }
      const fresh = (await api(`/projects/${projectId}/prototypes`)).prototypes.find((x) => x.id === p.id);
      setBusy(null);
      if (!fresh?.pages.length) throw new Error('No HTML page found in what was added');
      if (fresh.pages.length > 1) { setMade(fresh); setEntry(fresh.entry || fresh.pages[0]); return; }
      await onAdd(fresh, focus.trim());
    } catch (e) {
      setBusy(null);
      toast(e.message, 'err');
      if (p) { try { await api(`/projects/${projectId}/prototypes/${p.id}`, { method: 'DELETE' }); } catch { /* keep going */ } }
    }
  };
  const finish = async () => {
    try {
      const p = entry !== made.entry ? await api(`/projects/${projectId}/prototypes/${made.id}`, { method: 'PATCH', body: { entry } }) : made;
      await onAdd(p, focus.trim());
    } catch (e) { toast(e.message, 'err'); }
  };
  const remove = async (p) => {
    if (!window.confirm(`Delete "${p.name}" from the prototype library? Its files are removed from this PC.`)) return;
    try { await api(`/projects/${projectId}/prototypes/${p.id}`, { method: 'DELETE' }); lib.reload(); } catch (e) { toast(e.message, 'err'); }
  };

  const footer = made ? (
    <><span className="spacer" /><Button onClick={onClose}>Close</Button><Button variant="primary" icon={Plus} onClick={finish}>Add to {s.key}</Button></>
  ) : mode === 'upload' ? (
    <><span className="muted" style={{ fontSize: 12.5 }}>{busy ? `Uploading ${busy.done}/${busy.total}…` : items.length ? `${isZip ? '1 .zip' : `${items.length} file${items.length === 1 ? '' : 's'}, ${htmlCount} page${htmlCount === 1 ? '' : 's'}`} · ${kb(total)}` : ''}</span>
      <span className="spacer" /><Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" icon={UploadCloud} disabled={!items.length || !name.trim() || !!busy} onClick={upload}>{busy ? 'Uploading…' : 'Upload and add'}</Button></>
  ) : <><span className="spacer" /><Button onClick={onClose}>Close</Button></>;

  return (
    <Modal open={open} onClose={busy ? undefined : onClose} wide title={`Add a prototype to ${s.key}`} subtitle="Prototypes are kept in the project's library, so one prototype can serve every story of a sprint." footer={footer}>
      {made ? (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="muted" style={{ fontSize: 13 }}><b>{made.name}</b> has {made.pages.length} pages. Which one does it start on?</div>
          <Field label="Start page">
            <select className="select" value={entry} onChange={(e) => setEntry(e.target.value)}>
              {made.pages.map((pg) => <option key={pg} value={pg}>{pg}</option>)}
            </select>
          </Field>
          {port(lib) && <a className="btn sm" style={{ justifySelf: 'start' }} href={protoUrl(lib.data.port, projectId, made, entry)} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Preview this page</a>}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          <Segmented value={mode} onChange={setMode} options={[{ value: 'library', label: `From the library${library.length ? ` (${library.length})` : ''}` }, { value: 'upload', label: 'Upload new' }]} />
          {mode === 'library' ? (
            <div style={{ display: 'grid', gap: 10 }}>
              {s.sprint && library.length > inSprint.length && (
                <label className="row-gap muted" style={{ fontSize: 12.5 }}><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show prototypes from other sprints too</label>
              )}
              {!shown.length ? <div className="proto-empty muted">{library.length ? 'No prototype for this sprint yet.' : 'The library is empty. Upload the first prototype.'}</div> : (
                <div className="proto-list">
                  {shown.map((p) => (
                    <div key={p.id} className="proto-row">
                      <span className="proto-ic"><Library size={17} /></span>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="row-gap" style={{ flexWrap: 'wrap' }}><b>{p.name}</b>
                          {p.sprint && <span className="badge outline">{project.data?.environments?.environments?.[p.sprint]?.sprint || p.sprint}</span>}
                          <span className="muted" style={{ fontSize: 12 }}>{p.pages.length} page{p.pages.length === 1 ? '' : 's'} · {kb(p.size)}{p.stories.length ? ` · used by ${p.stories.join(', ')}` : ''}</span></div>
                      </div>
                      {lib.data?.port && p.entry && <a className="btn sm ghost" href={protoUrl(lib.data.port, projectId, p)} target="_blank" rel="noreferrer" title="Open"><ExternalLink size={14} /></a>}
                      {!p.stories.length && <Button size="sm" variant="ghost" icon={Trash2} title="Delete from the library" aria-label={`Delete ${p.name}`} onClick={() => remove(p)} />}
                      <Button size="sm" variant="primary" icon={Plus} onClick={() => onAdd(p, focus.trim())}>Add</Button>
                    </div>
                  ))}
                </div>
              )}
              <Field label="For this story (optional)" hint="Which screens or flow of the prototype this story is about. Helps when one prototype covers the whole sprint.">
                <input className="input" value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. Profile > Edit photo, upload and crop" />
              </Field>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              <motion.div className={`dropzone ${drag ? 'over' : ''}`} animate={{ scale: drag ? 1.01 : 1 }} transition={{ duration: 0.15 }}
                onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                onDrop={async (e) => { e.preventDefault(); setDrag(false); pick(await dropped(e)); }}>
                <motion.span className="dz-icon" animate={drag ? { y: -4 } : { y: 0 }}><UploadCloud size={26} /></motion.span>
                <b>{drag ? 'Drop to add' : 'Drop the prototype here: a folder, its files, or a .zip'}</b>
                <div className="row-gap" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
                  <Button size="sm" icon={FolderOpen} onClick={() => folderRef.current?.click()}>Choose folder</Button>
                  <Button size="sm" icon={Files} onClick={() => filesRef.current?.click()}>Choose files</Button>
                  <Button size="sm" icon={FileArchive} onClick={() => zipRef.current?.click()}>Choose .zip</Button>
                </div>
                <span className="muted" style={{ fontSize: 12 }}>If it has subfolders (css, images, scripts), add the whole folder or the .zip so its links keep working.</span>
                <input ref={folderRef} type="file" hidden webkitdirectory="" directory="" multiple onChange={(e) => { pick([...e.target.files].map((f) => ({ file: f, path: f.webkitRelativePath || f.name }))); e.target.value = ''; }} />
                <input ref={filesRef} type="file" hidden multiple onChange={(e) => { pick([...e.target.files].map((f) => ({ file: f, path: f.name }))); e.target.value = ''; }} />
                <input ref={zipRef} type="file" hidden accept=".zip" onChange={(e) => { pick([...e.target.files].map((f) => ({ file: f, path: f.name }))); e.target.value = ''; }} />
              </motion.div>
              {items.length > 0 && (
                <div className="proto-files">
                  {items.slice(0, 8).map((i) => <span key={i.path} className={`chip ${/\.html?$/i.test(i.path) ? 'html' : ''}`}>{i.path}</span>)}
                  {items.length > 8 && <span className="muted" style={{ fontSize: 12 }}>+{items.length - 8} more</span>}
                  <Button size="sm" variant="ghost" icon={X} onClick={() => setItems([])}>Clear</Button>
                </div>
              )}
              <div className="form-grid">
                <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Profile Picture prototype" /></Field>
                <Field label="Sprint" hint="Other stories of this sprint can reuse it">
                  <select className="select" value={sprint} onChange={(e) => setSprint(e.target.value)}>
                    <option value="">No sprint</option>
                    {sprints.map(([k, v]) => <option key={k} value={k}>{v.sprint || k}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="For this story (optional)" hint="Which screens or flow of the prototype this story is about.">
                <input className="input" value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. Profile > Edit photo, upload and crop" />
              </Field>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
const port = (lib) => !!lib.data?.port;
