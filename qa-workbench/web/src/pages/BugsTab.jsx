import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bug, Plus, ChevronDown, Copy, ClipboardCheck, FolderOpen, Trash2, Wand2, Save, Video, FileText, Wand, ExternalLink, Check, X } from 'lucide-react';
import { api, fileUrl, useResource } from '../lib/api.js';
import { Button, Card, Empty, Field, Segmented, useToast, stagger, ease } from '../components/ui.jsx';

const SEV_CLS = { Critical: 'fail', Major: 'fail soft', Minor: 'blocked', Trivial: 'idle' };
const STATUS = [
  { value: 'draft', label: 'Draft' },
  { value: 'logged', label: 'Logged in Jira' },
  { value: 'dropped', label: 'Not logging' },
];
const lines = (a) => (a || []).join('\n');
const fromLines = (t) => String(t).split('\n');
const isImg = (p) => /\.(png|jpe?g|webp|gif)$/i.test(p);

export function useBugs(projectId, key) {
  return useResource(`/projects/${projectId}/stories/${encodeURIComponent(key)}/bugs`, {
    match: (ev) => ev.scope === 'project' && ev.project === projectId && ev.story === key,
  });
}

export const copyText = async (text, toast, what = 'Copied') => {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('Copy failed: the browser blocked clipboard access', 'err'); }
};

export default function BugsTab({ projectId, s, agent }) {
  const apiBase =`/projects/${projectId}/stories/${encodeURIComponent(s.key)}`;
  const toast = useToast();
  const bugs = useBugs(projectId, s.key);
  const [open, setOpen] = useState(null);
  const [drafting, setDrafting] = useState(false);
  const list = bugs.data?.bugs || [];
  const runsWithFailures = s.runs.filter((r) => r.counts.Failed > 0);
  const counts = { draft: list.filter((b) => b.status === 'draft').length, logged: list.filter((b) => b.status === 'logged').length };

  const create = async () => {
    try {
      const r = await api(`${apiBase}/bugs`, { method: 'POST', body: { title: 'New bug', severity: 'Major', environment: s.runs[0]?.environment || '' } });
      const id = r.bugs.at(-1).id; bugs.reload(); setOpen(id);
    } catch (e) { toast(e.message, 'err'); }
  };
  const draft = async (run) => {
    setDrafting(true);
    try {
      const r = await api(`${apiBase}/runs/${encodeURIComponent(run)}/bugs`, { method: 'POST', body: {} });
      toast(r.created.length ? `Drafted ${r.created.join(', ')} from ${run}` : `Every failed test in ${run} already has a bug draft`);
      bugs.reload();
      if (r.created.length === 1) setOpen(r.created[0]);
    } catch (e) { toast(e.message, 'err'); } finally { setDrafting(false); }
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card {...stagger(0)}>
        <div className="card-head">
          <Bug size={16} /><h3>Bug drafts</h3>
          <span className="muted" style={{ fontSize: 12.5 }}>{list.length ? `${counts.draft} draft · ${counts.logged} logged in Jira` : 'Saved in bugs.md, ready to copy into Jira'}</span>
          <div className="actions">
            {runsWithFailures.slice(0, 2).map((r) => (
              <Button key={r.name} size="sm" icon={Wand} disabled={drafting} onClick={() => draft(r.name)} title="One draft per failed test, with its evidence attached">
                Draft from {r.name} ({r.counts.Failed} failed)
              </Button>
            ))}
            <Button size="sm" variant="primary" icon={Plus} onClick={create}>New bug</Button>
          </div>
        </div>
        <div className="card-body muted" style={{ fontSize: 13 }}>
          Copy the title and description into Jira, then use <b>Show files</b> to drag the recording and screenshots into the Jira issue. Mark it <b>Logged in Jira</b> with the key so reports link to it.
        </div>
      </Card>

      {bugs.data && list.length === 0 && (
        <Card className="card-pad"><Empty icon={Bug} title="No bug drafts" text={runsWithFailures.length ? 'Draft them from a run with failed tests, or write one by hand.' : 'Failed tests from a run can be turned into Jira-ready drafts here.'} /></Card>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        <AnimatePresence initial={false}>
          {list.map((b, i) => (
            <BugCard key={b.id} i={i} b={b} base={apiBase} projectId={projectId} s={s} agent={agent} options={bugs.data}
              open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} reload={bugs.reload} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function BugCard({ b, i, base: apiBase, projectId, s, agent, options, open, onToggle, reload }) {
  const toast = useToast();
  const [f, setF] = useState(b);
  const [base, setBase] = useState(b); // the version this form was loaded from
  const [saving, setSaving] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [note, setNote] = useState('');
  const dirty = JSON.stringify(strip(f)) !== JSON.stringify(strip(base));
  // Changes from the file (assistant, VS Code) flow in unless the tester is mid-edit.
  useEffect(() => { if (!dirty) { setF(b); setBase(b); } }, [b]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!confirmDel) return; const t = setTimeout(() => setConfirmDel(false), 4000); return () => clearTimeout(t); }, [confirmDel]);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const busy = agent.live.busy;
  const file = (p) => fileUrl(projectId, 'stories', s.key, ...p.split('/'));

  const save = async (patch) => {
    setSaving(true);
    try { await api(`${apiBase}/bugs/${b.id}`, { method: 'PUT', body: { ...strip(f), ...patch } }); setBase(f); reload(); toast(`${b.id} saved`); } catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };
  const del = async () => {
    if (!confirmDel) { setConfirmDel(true); return; }
    try { await api(`${apiBase}/bugs/${b.id}`, { method: 'DELETE' }); reload(); toast(`${b.id} deleted`); } catch (e) { toast(e.message, 'err'); }
  };
  const copyDesc = async () => {
    if (dirty) await save();
    try { const r = await api(`${apiBase}/bugs/${b.id}/text`); copyText(r.text, toast, 'Description copied. Paste it into the Jira description'); } catch (e) { toast(e.message, 'err'); }
  };
  const reveal = async (p) => { try { await api(`${apiBase}/reveal`, { method: 'POST', body: { path: p } }); toast('Opened in File Explorer'); } catch (e) { toast(e.message, 'err'); } };

  return (
    <motion.div layout className={`card bug-card ${open ? 'open' : ''} st-${b.status}`} {...stagger(i, 0.03)} exit={{ opacity: 0, height: 0, transition: { duration: 0.2 } }}>
      <div className="bug-head" onClick={onToggle}>
        <motion.span animate={{ rotate: open ? 0 : -90 }} transition={{ duration: 0.2 }} className="muted"><ChevronDown size={16} /></motion.span>
        <span className="key">{b.id}</span>
        <span className="grow bug-title">{b.title}</span>
        <span className={`sev-pill ${SEV_CLS[b.severity] || 'idle'}`}>{b.severity}</span>
        {b.status === 'logged' ? <span className="badge pass"><Check size={11} /> {b.jira}</span> : b.status === 'dropped' ? <span className="badge idle">Not logging</span> : <span className="badge outline">Draft</span>}
        {b.foundIn && <span className="muted mono" style={{ fontSize: 11.5 }}>{b.foundIn}</span>}
        <span onClick={(e) => e.stopPropagation()} className="row-gap" style={{ gap: 4 }}>
          <Button size="sm" variant="ghost" icon={Copy} title="Copy title" onClick={() => copyText(b.title, toast, 'Title copied')} />
          <Button size="sm" variant="ghost" icon={ClipboardCheck} title="Copy description for Jira" onClick={copyDesc} />
        </span>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease }} style={{ overflow: 'hidden' }}>
            <div className="bug-body">
              <div className="bug-form">
                <Field label="Title" className="full"><input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
                <div className="field">
                  <label>Severity</label>
                  <Segmented value={f.severity} onChange={(v) => set({ severity: v })} options={(options?.severities || []).map((x) => ({ value: x, label: x }))} />
                </div>
                <Field label="Priority">
                  <select className="select" value={f.priority} onChange={(e) => set({ priority: e.target.value })}>
                    <option value="">Not set</option>{(options?.priorities || []).map((x) => <option key={x}>{x}</option>)}
                  </select>
                </Field>
                <Field label="Environment" hint="Environment · browser or device · build"><input className="input" value={f.environment} onChange={(e) => set({ environment: e.target.value })} /></Field>
                <Field label="Found in" hint={f.run ? `Run ${f.run}` : 'Test case id'}><input className="input mono" value={f.foundIn} onChange={(e) => set({ foundIn: e.target.value })} /></Field>
                <Field label="Preconditions" hint="One per line"><textarea className="textarea" rows={2} value={lines(f.preconditions)} onChange={(e) => set({ preconditions: fromLines(e.target.value) })} /></Field>
                <Field label="Steps to reproduce" hint="One step per line; numbered in Jira"><textarea className="textarea" rows={4} value={lines(f.steps)} onChange={(e) => set({ steps: fromLines(e.target.value) })} /></Field>
                <Field label="Expected"><textarea className="textarea" rows={2} value={f.expected} onChange={(e) => set({ expected: e.target.value })} /></Field>
                <Field label="Actual"><textarea className="textarea" rows={2} value={f.actual} onChange={(e) => set({ actual: e.target.value })} /></Field>
                <Field label="Notes" className="full"><textarea className="textarea" rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Optional: frequency, workaround, logs" /></Field>
              </div>
              <div className="bug-side">
                <div className="field">
                  <label>Status</label>
                  <Segmented value={f.status} onChange={(v) => set({ status: v })} options={STATUS} />
                  <AnimatePresence initial={false}>
                    {f.status === 'logged' && (
                      <motion.div key="jira" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}>
                        <input className="input mono" style={{ marginTop: 8 }} placeholder="Jira key, e.g. SM-1234" value={f.jira} onChange={(e) => set({ jira: e.target.value.toUpperCase() })} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <div className="field">
                  <label>Attachments</label>
                  {f.attachments.length === 0 ? <span className="muted" style={{ fontSize: 12.5 }}>None</span> : (
                    <div className="bug-files">
                      {(b.files || []).map((x) => (
                        <div key={x.path} className={`bug-file ${x.exists ? '' : 'missing'}`}>
                          <a href={x.exists ? file(x.path) : undefined} target="_blank" rel="noreferrer" className="thumb">
                            {isImg(x.path) && x.exists ? <img src={file(x.path)} alt="" loading="lazy" /> : /\.(webm|mp4|gif)$/i.test(x.path) ? <Video size={18} /> : <FileText size={18} />}
                          </a>
                          <span title={x.path}>{x.path.split('/').pop()}{!x.exists && ' (missing)'}</span>
                          <button className="x" title="Remove from this bug" onClick={() => set({ attachments: f.attachments.filter((a) => a !== x.path) })}><X size={12} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                  {f.attachments.length > 0 && <Button size="sm" icon={FolderOpen} onClick={() => reveal(f.attachments.find((a) => b.files?.find((x) => x.path === a && x.exists)) || '.')}>Show files</Button>}
                </div>
                <div className="field">
                  <label>Improve the wording</label>
                  <div className="row-gap">
                    <input className="input grow" value={note} placeholder="Optional focus, e.g. clearer steps" onChange={(e) => setNote(e.target.value)} disabled={busy} />
                    <Button size="sm" icon={Wand2} disabled={busy || dirty} title={dirty ? 'Save your edits first' : 'The assistant rewrites this bug in bugs.md'} onClick={() => { agent.send({ action: 'polish-bug', caseId: b.id, note: note.trim() || undefined }); setNote(''); toast(`Polishing ${b.id}. Follow it in the assistant panel`); }}>{busy ? 'Busy…' : 'Polish'}</Button>
                  </div>
                </div>
              </div>
            </div>
            <div className="bug-foot">
              <Button size="sm" variant="ghost" icon={Trash2} onClick={del} className={confirmDel ? 'danger' : ''}>{confirmDel ? 'Click again to delete' : 'Delete'}</Button>
              <span className="spacer" />
              {b.run && s.runs.some((r) => r.name === b.run && r.hasReport) && <a className="btn sm ghost" href={fileUrl(projectId, 'stories', s.key, 'runs', b.run, 'report.html') + `#${b.id}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> In report</a>}
              {dirty && <Button size="sm" onClick={() => { setF(b); setBase(b); }}>Discard</Button>}
              <Button size="sm" icon={ClipboardCheck} onClick={copyDesc}>Copy for Jira</Button>
              <Button size="sm" variant="primary" icon={Save} disabled={!dirty || saving} onClick={() => save()}>{saving ? 'Saving…' : 'Save'}</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

const strip = ({ files, ...b }) => b;
