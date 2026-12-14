import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen, Compass, Plus, Search, Pencil, Trash2, Check, ShieldCheck, CircleHelp, MapPin, Workflow, Database, StickyNote,
  Play, X, Save, CheckCircle2, AlertTriangle,
} from 'lucide-react';
import { api, fileUrl, useResource } from '../lib/api.js';
import { Button, Card, Segmented, Field, Empty, Skeleton, Callout, useToast, stagger, ease } from '../components/ui.jsx';
import { LiveRun, useRun, MODES } from './RunTab.jsx';

const TYPE_ICON = { Page: MapPin, Workflow, 'Test data': Database, Note: StickyNote };
const EXPLORE_KEY = '_explore';

export function useKnowledge(projectId) {
  return useResource(`/projects/${projectId}/knowledge`, { match: (ev) => ev.scope === 'project' && ev.project === projectId && !ev.story });
}

export default function KnowledgeTab({ id, p }) {
  const k = useKnowledge(id);
  const [run, setRun] = useRun(id, EXPLORE_KEY, null, `/projects/${id}/explore`);
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [editing, setEditing] = useState(null); // entry name, or '' for a new entry
  const [exploring, setExploring] = useState(false);
  const entries = k.data?.entries || [];
  const live = run && run.state !== 'done';

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return entries.filter((e) => (type === 'all' || e.type === type)
      && (!t || [e.name, e.portal, ...e.aliases, ...e.steps, ...e.notes].join(' ').toLowerCase().includes(t)));
  }, [entries, q, type]);
  const count = (t) => entries.filter((e) => e.type === t).length;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card className="kn-intro" {...stagger(0)}>
        <span className="kn-intro-ic"><BookOpen size={20} /></span>
        <div className="grow">
          <b>The project's memory</b>
          <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
            Pages, workflows and test data, learned once and reused by every story. Test cases can just say “Go to Shift Dash”.
            It fills up from the workflow notes on new stories, from what you tell the assistant, from runs and from exploring the app.
          </div>
        </div>
        {!live && !exploring && <Button icon={Compass} onClick={() => setExploring(true)}>Explore the app</Button>}
      </Card>

      <AnimatePresence initial={false}>
        {live && <motion.div key="live" style={{ display: 'grid', gap: 16 }} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
          <LiveRun run={run} setRun={setRun} runBase={`/projects/${id}/explore`} shotUrl={(path) => fileUrl(id, 'explore', run.run, ...path.split('/'))} />
        </motion.div>}
        {!live && exploring && <ExploreSetup key="setup" id={id} p={p} onClose={() => setExploring(false)} onStarted={(r) => { setRun(r); setExploring(false); }} />}
        {!live && !exploring && run?.state === 'done' && <ExploreFinished key="fin" run={run} onDismiss={() => setRun(null)} />}
      </AnimatePresence>

      <div className="row-gap">
        <div className="kn-search"><Search size={15} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages, workflows, test data…" /></div>
        <Segmented value={type} onChange={setType} options={[{ value: 'all', label: `All ${entries.length}` }, ...(k.data?.types || []).map((t) => ({ value: t, label: `${t} ${count(t)}` }))]} />
        <span className="spacer" />
        <Button variant="primary" icon={Plus} onClick={() => setEditing('')} disabled={editing === ''}>New entry</Button>
      </div>

      <AnimatePresence initial={false}>
        {editing === '' && <EntryEditor key="new" id={id} p={p} types={k.data?.types} onDone={() => setEditing(null)} />}
      </AnimatePresence>

      {k.loading && !k.data ? <Skeleton h={220} r={18} /> : entries.length === 0 && editing !== '' ? (
        <Card className="card-pad"><Empty icon={BookOpen} title="Nothing learned yet"
          text="Add a page or workflow yourself, write workflow notes when you create a story, or let the app explore and record what it finds."
          action={<div className="row-gap" style={{ justifyContent: 'center' }}><Button icon={Plus} onClick={() => setEditing('')}>New entry</Button><Button icon={Compass} onClick={() => setExploring(true)}>Explore the app</Button></div>} /></Card>
      ) : shown.length === 0 && entries.length > 0 ? (
        <div className="muted" style={{ padding: '8px 4px' }}>No entries match.</div>
      ) : (
        <div className="kn-grid">
          {shown.map((e, i) => (editing === e.name
            ? <EntryEditor key={`edit-${e.name}`} id={id} p={p} types={k.data?.types} entry={e} onDone={() => setEditing(null)} />
            : <EntryCard key={e.name} id={id} e={e} i={i} onEdit={() => setEditing(e.name)} />))}
        </div>
      )}
      <div className="muted" style={{ fontSize: 12 }}>Saved in projects/{id}/knowledge.md. VS Code reads and updates the same file.</div>
    </div>
  );
}

// ---------------------------------------------------------------- entries
function EntryCard({ id, e, i, onEdit }) {
  const toast = useToast();
  const [confirmDel, setConfirmDel] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => { if (!confirmDel) return; const t = setTimeout(() => setConfirmDel(false), 4000); return () => clearTimeout(t); }, [confirmDel]);
  const Icon = TYPE_ICON[e.type] || StickyNote;
  const url = `/projects/${id}/knowledge/${encodeURIComponent(e.name)}`;
  const confirm = async () => { try { await api(url, { method: 'PUT', body: { ...e, status: 'Confirmed' } }); toast(`${e.name} confirmed`); } catch (err) { toast(err.message, 'err'); } };
  const del = async () => {
    if (!confirmDel) { setConfirmDel(true); return; }
    try { await api(url, { method: 'DELETE' }); toast(`${e.name} removed`); } catch (err) { toast(err.message, 'err'); }
  };
  const steps = more ? e.steps : e.steps.slice(0, 4);
  const notes = more ? e.notes : e.notes.slice(0, e.steps.length ? 2 : 4);
  const hidden = e.steps.length - steps.length + e.notes.length - notes.length;
  return (
    <Card className={`kn-card ${e.status === 'Confirmed' ? 'ok' : 'unv'}`} {...stagger(i, 0.03)} layout>
      <div className="kn-head">
        <span className="kn-type"><Icon size={15} /></span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="kn-name" title={e.name}>{e.name}</div>
          <div className="kn-meta">{e.type}{e.portal ? ` · ${e.portal}` : ''}{e.aliases.length ? ` · also “${e.aliases.join('”, “')}”` : ''}</div>
        </div>
        <span className={`badge ${e.status === 'Confirmed' ? 'pass' : 'blocked'}`} title={e.status === 'Confirmed' ? 'Given or checked by a tester' : 'Learned during a run or exploration; check it once'}>
          {e.status === 'Confirmed' ? <ShieldCheck size={12} /> : <CircleHelp size={12} />} {e.status}
        </span>
      </div>
      {e.steps.length > 0 && (
        <ol className="kn-steps">
          {steps.map((s, j) => <li key={j}><Inline text={s} /></li>)}
        </ol>
      )}
      {notes.length > 0 && <ul className="kn-notes">{notes.map((n, j) => <li key={j}><Inline text={n} /></li>)}</ul>}
      {(hidden > 0 || more) && <button className="link-btn kn-more" onClick={() => setMore(!more)}>{more ? 'Show less' : `Show ${hidden} more`}</button>}
      {e.screenshot && e.screenshotExists && (
        <a className="kn-shot" href={fileUrl(id, ...e.screenshot.split('/'))} target="_blank" rel="noreferrer"><img src={fileUrl(id, ...e.screenshot.split('/'))} alt={e.name} loading="lazy" /></a>
      )}
      <div className="kn-foot">
        <span className="muted kn-src" title={e.source}>{e.source}{e.updated ? ` · ${e.updated}` : ''}</span>
        {e.status !== 'Confirmed' && <Button size="sm" icon={Check} onClick={confirm} title="I checked this; it is right">Confirm</Button>}
        <Button size="sm" variant="ghost" icon={Pencil} onClick={onEdit} aria-label="Edit" />
        <Button size="sm" variant={confirmDel ? 'danger' : 'ghost'} icon={Trash2} onClick={del} aria-label="Delete">{confirmDel ? 'Delete?' : null}</Button>
      </div>
    </Card>
  );
}

// **bold** and `code` inside a step or note, as written in knowledge.md.
const Inline = ({ text }) => String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => (
  part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b>
    : part.startsWith('`') && part.endsWith('`') && part.length > 2 ? <code key={i}>{part.slice(1, -1)}</code> : part));

const lines = (a) => (a || []).join('\n');
function EntryEditor({ id, p, types = ['Page', 'Workflow', 'Test data', 'Note'], entry, onDone }) {
  const toast = useToast();
  const [f, setF] = useState(() => ({
    name: entry?.name || '', type: entry?.type || 'Page', portal: entry?.portal || '', status: entry?.status || 'Confirmed',
    aliases: (entry?.aliases || []).join(', '), steps: lines(entry?.steps), notes: lines(entry?.notes),
  }));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const portals = (p?.project?.portals || []).map((x) => x.name);
  const save = async () => {
    setSaving(true);
    const body = { ...entry, ...f, aliases: f.aliases.split(','), steps: f.steps.split('\n'), notes: f.notes.split('\n') };
    try {
      await api(entry ? `/projects/${id}/knowledge/${encodeURIComponent(entry.name)}` : `/projects/${id}/knowledge`, { method: entry ? 'PUT' : 'POST', body });
      toast(`${f.name.trim()} saved`);
      onDone();
    } catch (e) { toast(e.message, 'err'); setSaving(false); }
  };
  const stepsLabel = f.type === 'Page' ? 'How to get there' : f.type === 'Workflow' ? 'Steps' : 'Steps (optional)';
  return (
    <motion.div className="card kn-editor" layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.25, ease } }} exit={{ opacity: 0, height: 0, transition: { duration: 0.15 } }}>
      <div className="kn-form">
        <Field label="Name" hint="What testers call it, e.g. Shift Dash"><input className="input" autoFocus value={f.name} onChange={set('name')} placeholder="Shift Dash" /></Field>
        <Field label="Also called" hint="Other names, comma separated"><input className="input" value={f.aliases} onChange={set('aliases')} placeholder="Shift Dashboard" /></Field>
        <div className="field"><label>Type</label><Segmented value={f.type} onChange={set('type')} options={types.map((t) => ({ value: t, label: t, icon: TYPE_ICON[t] }))} /></div>
        <Field label="Portal">
          <select className="input" value={f.portal} onChange={set('portal')}>
            <option value="">Any / not specific</option>
            {[...new Set([...portals, f.portal].filter(Boolean))].map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </Field>
        <Field label={stepsLabel} hint="One step per line" className="full">
          <textarea className="input textarea mono-ish" rows={4} value={f.steps} onChange={set('steps')} placeholder={'Click "Facilities" in the menu\nSearch the facility and open it\nOpen "Shift Dash"'} />
        </Field>
        <Field label="Notes" hint="One per line: what the page offers, gotchas, test data" className="full">
          <textarea className="input textarea" rows={3} value={f.notes} onChange={set('notes')} placeholder="Has Upcoming and Past views" />
        </Field>
        <div className="field"><label>Status</label><Segmented value={f.status} onChange={set('status')} options={[{ value: 'Confirmed', label: 'Confirmed', icon: ShieldCheck }, { value: 'Unverified', label: 'Unverified', icon: CircleHelp }]} /></div>
      </div>
      <div className="bug-foot">
        <span className="spacer" />
        <Button icon={X} onClick={onDone}>Cancel</Button>
        <Button variant="primary" icon={Save} disabled={saving || !f.name.trim()} onClick={save}>{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------- exploration
function ExploreSetup({ id, p, onClose, onStarted }) {
  const toast = useToast();
  const [goal, setGoal] = useState('');
  const [portal, setPortal] = useState('');
  const [env, setEnv] = useState(null);
  const [mode, setMode] = useState('standard');
  const [starting, setStarting] = useState(false);
  const envs = Object.keys(p?.environments?.environments || {});
  const envName = env || p?.environments?.current || envs[0];
  const portals = p?.project?.portals || [];
  const missing = (p?.secrets || []).filter((x) => (!portal || x.portal === portal) && (!x.user.set || !x.pass.set));
  const start = async () => {
    setStarting(true);
    try { onStarted(await api(`/projects/${id}/explore`, { method: 'POST', body: { goal, portal: portal || undefined, env: envName, mode } })); }
    catch (e) { toast(e.message, 'err'); setStarting(false); }
  };
  return (
    <motion.div className="card" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.25, ease } }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
      <div className="card-head"><Compass size={16} /><h3>Explore the app</h3><span className="muted" style={{ fontSize: 12.5 }}>read-only: looks around and records what it finds</span>
        <div className="actions"><Button size="sm" variant="ghost" icon={X} onClick={onClose} aria-label="Close" /></div></div>
      <div className="card-body run-setup">
        <Field label="What should it learn?" hint="Pages, menus and flows to find. The more you say, the less it wanders.">
          <textarea className="input textarea" rows={5} autoFocus value={goal} onChange={(e) => setGoal(e.target.value)}
            placeholder={'Where Shift Dash is for a facility and what it shows (Upcoming / Past).\nHow a shift is created and how a caregiver is assigned to it (look only, don\'t save).\nThe main menu sections of OPS.'} />
        </Field>
        <div className="run-options">
          <Field label="Portal">
            <select className="input" value={portal} onChange={(e) => setPortal(e.target.value)}>
              <option value="">All portals</option>
              {portals.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
          <Field label="Environment">
            {envs.length ? <select className="input" value={envName || ''} onChange={(e) => setEnv(e.target.value)}>{envs.map((n) => <option key={n} value={n}>{n}{n === p?.environments?.current ? ' (current)' : ''}</option>)}</select>
              : <span className="muted" style={{ fontSize: 13 }}>No environments yet.</span>}
          </Field>
          <div className="field"><label>Ask for approval</label><Segmented value={mode} onChange={setMode} options={MODES.filter((m) => m.value !== 'off')} /></div>
          {missing.length > 0 && <Callout warn icon={AlertTriangle}>Credentials not set for {missing.map((x) => x.name).join(', ')}.</Callout>}
          <div className="run-go">
            <span className="muted" style={{ fontSize: 12.5 }}>Chrome opens on this PC. Nothing is created or changed in the app.</span>
            <Button variant="primary" icon={Play} disabled={starting || goal.trim().length < 8 || !envName} onClick={start}>{starting ? 'Starting…' : 'Start exploring'}</Button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function ExploreFinished({ run, onDismiss }) {
  return (
    <motion.div className={`card run-finished ${run.error ? 'err' : ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
      <span className="fin-ic">{run.error ? <AlertTriangle size={22} /> : <CheckCircle2 size={22} />}</span>
      <div className="grow" style={{ minWidth: 0 }}>
        <b>Exploration {run.run} {run.error ? 'ended' : 'finished'}</b>
        <div className="muted" style={{ fontSize: 13, marginTop: 2, whiteSpace: 'pre-wrap' }}>{run.error || run.summary || 'App knowledge is updated.'}</div>
        {!run.error && <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>New entries are “Unverified”. Check them below and click Confirm.</div>}
      </div>
      <div className="fin-actions"><Button icon={X} onClick={onDismiss}>Dismiss</Button></div>
    </motion.div>
  );
}

// Names already known, for hints in other places (e.g. the New story dialog).
export function KnownList({ projectId }) {
  const k = useKnowledge(projectId);
  const names = (k.data?.entries || []).map((e) => e.name);
  if (!names.length) return null;
  return (
    <div className="kn-known">
      <span className="muted">Already known, just use the name:</span>
      {names.slice(0, 14).map((n) => <span key={n} className="chip">{n}</span>)}
      {names.length > 14 && <span className="muted">+{names.length - 14} more</span>}
    </div>
  );
}
