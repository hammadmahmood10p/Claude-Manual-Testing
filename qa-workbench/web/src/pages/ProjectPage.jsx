import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  FileText, Server, Activity, Settings2, Plus, Play, Star, Trash2, ExternalLink, FileDown, KeyRound,
  CheckCircle2, CircleDashed, Save, Lock, Video, Pencil, BookOpen, CalendarRange,
} from 'lucide-react';
import KnowledgeTab, { KnownList } from './KnowledgeTab.jsx';
import DownloadMenu, { xrayItems } from '../components/DownloadMenu.jsx';
import PlatformPicker, { projectPlatforms } from '../components/PlatformPicker.jsx';
import { api, useResource, useEvent, fileUrl } from '../lib/api.js';
import { href, go } from '../lib/router.js';
import {
  Button, Card, Tabs, Empty, Skeleton, StageBadge, ResultBar, Modal, Field, ChipInput, Segmented,
  useToast, stagger, fadeUp, timeAgo, projectColor, PROJECT_COLORS, Callout, STAGE_META,
} from '../components/ui.jsx';

// Sprints live in environments.json (one entry per sprint environment); stories point at one through
// status.json → sprint. NO_SPRINT / ALL are filter values for the Stories tab.
const NO_SPRINT = '__none';
const ALL = '__all';
const sprintLabel = (envs, name) => envs?.environments?.[name]?.sprint || name;
const fmtDay = (d) => {
  if (!d) return '';
  const dt = new Date(`${d}T00:00:00`);
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(dt.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
export const sprintDates = (e) => (e?.startDate || e?.endDate ? [fmtDay(e.startDate), fmtDay(e.endDate)].filter(Boolean).join(' – ') : '');
const slugify = (s) => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

// The sprint the Stories tab shows, remembered per project. Falls back to the current sprint.
function useSprintFilter(id, p) {
  const keyName = `qa.sprint.${id}`;
  const [value, setRaw] = useState(() => { try { return localStorage.getItem(keyName) || ''; } catch { return ''; } });
  const set = (v) => { setRaw(v); try { localStorage.setItem(keyName, v); } catch { /* ignore */ } };
  const envs = p?.environments?.environments || {};
  const valid = value === ALL || value === NO_SPRINT || envs[value];
  return [valid ? value : p?.environments?.current || ALL, set];
}

export default function ProjectPage({ id, tab }) {
  const project = useResource(`/projects/${id}`, { match: (ev) => (ev.scope === 'project' && ev.project === id) || ev.scope === 'secrets' });
  const stories = useResource(`/projects/${id}/stories`, { match: (ev) => ev.scope === 'project' && ev.project === id });
  const p = project.data;
  const [sprint, setSprint] = useSprintFilter(id, p);

  if (project.error && !p) return <Card className="card-pad"><Empty icon={FileText} title="Project not found" text={project.error} action={<Button onClick={() => go(href.home())}>Back to projects</Button>} /></Card>;
  if (!p) return <div style={{ display: 'grid', gap: 16 }}><Skeleton h={60} /><Skeleton h={40} /><Skeleton h={300} r={18} /></div>;

  const color = projectColor(p);
  const active = tab === 'environments' ? 'sprints' : tab;
  const tabs = [
    { id: 'stories', label: 'Stories', icon: FileText, count: p.storyCount },
    { id: 'sprints', label: 'Sprints', icon: CalendarRange, count: p.envCount },
    { id: 'knowledge', label: 'App knowledge', icon: BookOpen, count: p.knowledgeCount || undefined },
    { id: 'smoke', label: 'Smoke checks', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings2 },
  ];
  const current = p.environments.environments?.[p.currentEnv];

  return (
    <>
      <div className="page-head">
        <motion.span className="project-avatar" style={{ background: color, width: 52, height: 52, fontSize: 22, borderRadius: 15 }}
          initial={{ scale: 0.8, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }}>
          {p.name.slice(0, 1).toUpperCase()}
        </motion.span>
        <div>
          <div className="eyebrow">Project</div>
          <h1>{p.name}</h1>
          <p className="row-gap" style={{ gap: 10 }}>
            <span className="row-gap" style={{ gap: 5 }}><CalendarRange size={14} /> {current ? <>Current sprint: <b>{current.sprint || p.currentEnv}</b></> : 'No sprint yet'}</span>
            <span>· {p.portals} portal{p.portals === 1 ? '' : 's'}</span>
            <span>· {(p.project.roles || []).length} roles</span>
          </p>
        </div>
      </div>
      <Tabs tabs={tabs} value={active} onChange={(t) => go(href.project(id, t))} />
      <AnimatePresence mode="wait">
        <motion.div key={active} {...fadeUp}>
          {active === 'stories' && <StoriesTab id={id} p={p} stories={stories} sprint={sprint} setSprint={setSprint} />}
          {active === 'sprints' && <SprintsTab id={id} p={p} stories={stories.data || []} openSprint={(s) => { setSprint(s); go(href.project(id, 'stories')); }} />}
          {active === 'knowledge' && <KnowledgeTab id={id} p={p} />}
          {active === 'smoke' && <SmokeTab id={id} p={p} />}
          {active === 'settings' && <SettingsTab id={id} p={p} />}
        </motion.div>
      </AnimatePresence>
    </>
  );
}

// ---------------- Stories ----------------
function StoriesTab({ id, p, stories, sprint, setSprint }) {
  const [filter, setFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const envs = p.environments;
  const sprintNames = Object.keys(envs.environments || {});
  const all = stories.data || [];
  const inSprint = (s) => (sprint === ALL ? true : sprint === NO_SPRINT ? !s.sprint || !envs.environments?.[s.sprint] : s.sprint === sprint);
  const list = all.filter(inSprint);
  const shown = filter === 'all' ? list : list.filter((s) => s.stage === filter);
  const count = (s) => list.filter((x) => x.stage === s).length;
  const unassigned = all.filter((s) => !s.sprint || !envs.environments?.[s.sprint]).length;
  const withCases = list.filter((s) => s.cases > 0).length;
  const csvQuery = sprint === ALL ? {} : { sprint: sprint === NO_SPRINT ? '' : sprint };
  const sprintEnv = envs.environments?.[sprint];

  return (
    <>
      <div className="sprint-bar">
        <CalendarRange size={16} className="muted" />
        <select className="select sprint-select" value={sprint} onChange={(e) => { setSprint(e.target.value); setFilter('all'); }} aria-label="Sprint">
          {[...sprintNames].reverse().map((n) => (
            <option key={n} value={n}>{sprintLabel(envs, n)}{n === envs.current ? ' (current)' : ''} · {all.filter((s) => s.sprint === n).length}</option>
          ))}
          {unassigned > 0 && <option value={NO_SPRINT}>No sprint · {unassigned}</option>}
          <option value={ALL}>All sprints · {all.length}</option>
        </select>
        {sprintEnv && <span className="hint mono">{sprint}{sprintDates(sprintEnv) ? ` · ${sprintDates(sprintEnv)}` : ''}</span>}
        <span className="spacer" />
        <DownloadMenu items={xrayItems(id, csvQuery)} label="Xray CSV" disabled={!withCases} title={withCases ? `Test cases of ${withCases} stor${withCases === 1 ? 'y' : 'ies'} as one Xray import file` : 'No designed test cases here yet'} />
        <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New story</Button>
      </div>
      <div className="row-gap" style={{ marginBottom: 16 }}>
        <Segmented value={filter} onChange={setFilter} options={[
          { value: 'all', label: `All ${list.length}` },
          ...Object.entries(STAGE_META).map(([k, m]) => ({ value: k, label: `${m.label} ${count(k)}` })),
        ]} />
      </div>
      {!sprintNames.length && <div style={{ marginBottom: 16 }}><Callout warn>No sprint yet. Add one under <a href={href.project(id, 'sprints')}>Sprints</a> with its environment URLs before running tests.</Callout></div>}
      <Card>
        {stories.loading && !stories.data ? (
          <div className="card-body" style={{ display: 'grid', gap: 12 }}>{[0, 1, 2].map((i) => <Skeleton key={i} h={44} />)}</div>
        ) : shown.length === 0 ? (
          <Empty icon={FileText} title={list.length ? 'No stories in this stage' : sprint === ALL || !all.length ? 'No stories yet' : 'No stories in this sprint yet'}
            text={list.length ? 'Try another filter.' : 'Create a story, then add the Jira requirements and Xray test cases as screenshots, PDFs or text.'}
            action={!list.length && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New story</Button>} />
        ) : (
          <div className="list">
            <AnimatePresence initial={false}>
              {shown.map((s, i) => (
                <motion.div key={s.key} className="row clickable" layout {...stagger(i, 0.03)} exit={{ opacity: 0 }} onClick={() => go(href.story(id, s.key))}>
                  <span className="key">{s.key}</span>
                  <div className="grow">
                    <div className="title">{s.title || <span className="muted">Untitled story</span>}</div>
                    <div className="sub">
                      {sprint === ALL ? `${s.sprint && envs.environments?.[s.sprint] ? sprintLabel(envs, s.sprint) : 'No sprint'} · ` : ''}
                      {s.platforms?.length ? `${s.platforms.join(', ')} · ` : ''}{s.cases ? `${s.approvedCases}/${s.cases} cases approved` : 'No test cases yet'}{s.updatedAt ? ` · updated ${timeAgo(s.updatedAt)}` : ''}
                    </div>
                  </div>
                  {s.lock && <span className="badge blocked" title={`Running via ${s.lock.via}`}><Lock size={12} /> {s.lock.by}</span>}
                  <ResultBar counts={s.lastRun?.counts || {}} total={s.lastRun?.total || 0} />
                  <StageBadge stage={s.stage} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </Card>
      <NewStoryModal id={id} envs={envs} project={p.project} defaultSprint={sprint === ALL || sprint === NO_SPRINT ? envs.current : sprint} open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function NewStoryModal({ id, envs, project, defaultSprint, open, onClose }) {
  const offered = projectPlatforms(project);
  const blank = () => ({ key: '', title: '', platforms: [offered[0]], notes: '', sprint: defaultSprint || '' });
  const [f, setF] = useState(blank);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  useEffect(() => { if (open) { setF(blank()); setError(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const s = await api(`/projects/${id}/stories`, { method: 'POST', body: { ...f, sprint: f.sprint || null } });
      toast(f.notes.trim() ? `Story ${s.key} created. Saving your workflow notes to App knowledge…` : `Story ${s.key} created`);
      onClose();
      go(href.story(id, s.key));
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  };
  const names = Object.keys(envs?.environments || {});
  return (
    <Modal open={open} onClose={onClose} title="New story" subtitle="Creates the story folder from the template. Inputs and test design come next."
      footer={<>{error && <span className="error-text">{error}</span>}<span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={saving || !f.key.trim()} onClick={submit}>{saving ? 'Creating…' : 'Create story'}</Button></>}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Jira key" hint="e.g. SM-1234"><input className="input mono" autoFocus value={f.key} onChange={(e) => setF({ ...f, key: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="SM-1234" /></Field>
        <Field label="Sprint">
          <select className="select" value={f.sprint} onChange={(e) => setF({ ...f, sprint: e.target.value })}>
            {[...names].reverse().map((n) => <option key={n} value={n}>{sprintLabel(envs, n)}{n === envs.current ? ' (current)' : ''}</option>)}
            <option value="">No sprint</option>
          </select>
        </Field>
        <Field label="Title" className="full"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Facility can edit an open shift" /></Field>
        <div className="field full">
          <label>Platforms</label>
          <PlatformPicker value={f.platforms} options={offered} onChange={(platforms) => setF({ ...f, platforms })} />
          <span className="hint">Pick every platform this story is tested on. Test cases are written for each one.</span>
        </div>
        <Field label="Workflow notes (optional)" className="full" hint="Where things are and how the flow goes. Saved to App knowledge, so next time a case can just say “Go to Shift Dash”.">
          <textarea className="input textarea" rows={4} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })}
            placeholder={'Shift Dash: OPS > Facilities > search the facility (Diversicare of Jimbolia) > Shift Dash.\nCreate a future Shiftmed shift 9 AM - 5 PM there, then assign a caregiver.\nShiftmed HCP: Allen West. External Worker: Tobi Hummel.'} />
        </Field>
        <div className="full"><KnownList projectId={id} /></div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ---------------- Sprints ----------------
function SprintsTab({ id, p, stories, openSprint }) {
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const toast = useToast();
  const envs = Object.entries(p.environments.environments || {}).reverse(); // newest first
  const portals = p.project.portals || [];

  const makeCurrent = async (name) => {
    try { await api(`/projects/${id}/environments/current`, { method: 'POST', body: { name } }); toast(`${sprintLabel(p.environments, name)} is now the current sprint`); } catch (e) { toast(e.message, 'err'); }
  };

  return (
    <>
      <div className="row-gap" style={{ marginBottom: 16 }}>
        <p className="muted" style={{ margin: 0 }}>Each sprint has its own environment URLs and its own stories. New stories go into the current sprint. Credentials stay the same.</p>
        <span className="spacer" />
        <Button variant="primary" icon={Plus} onClick={() => setEditing({ isNew: true })}>New sprint</Button>
      </div>
      {envs.length === 0 ? (
        <Card><Empty icon={CalendarRange} title="No sprints yet" text="Add the sprint you're testing, with the URLs of its environment." action={<Button variant="primary" icon={Plus} onClick={() => setEditing({ isNew: true })}>New sprint</Button>} /></Card>
      ) : (
        <div className="grid cols-2">
          {envs.map(([name, env], i) => {
            const current = p.environments.current === name;
            const own = stories.filter((s) => s.sprint === name);
            const cases = own.reduce((n, s) => n + (s.cases || 0), 0);
            return (
              <Card key={name} {...stagger(i)} layout style={current ? { borderColor: 'var(--accent)' } : undefined}>
                <div className="card-head">
                  <CalendarRange size={16} />
                  <h3 className="clip">{env.sprint || name}</h3>
                  {current && <span className="badge accent"><Star size={11} fill="currentColor" /> Current</span>}
                  <div className="actions">
                    {!current && <Button size="sm" onClick={() => makeCurrent(name)}>Make current</Button>}
                    <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing({ name, ...env })} aria-label="Edit sprint" title="Edit sprint" />
                    <Button size="sm" variant="ghost" icon={Trash2} className="danger" onClick={() => setDeleting({ name, ...env, stories: own.length })} aria-label="Delete sprint" title="Delete sprint" />
                  </div>
                </div>
                <div className="card-body" style={{ display: 'grid', gap: 10 }}>
                  <div className="sprint-meta">
                    <span><Server size={13} /> <span className="mono">{name}</span></span>
                    {sprintDates(env) && <span><CalendarRange size={13} /> {sprintDates(env)}</span>}
                    <button type="button" className="linkish" onClick={() => openSprint(name)}><FileText size={13} /> {own.length} stor{own.length === 1 ? 'y' : 'ies'}{cases ? ` · ${cases} cases` : ''}</button>
                  </div>
                  {portals.map((pt) => (
                    <div key={pt.id} className="row-gap" style={{ justifyContent: 'space-between' }}>
                      <span style={{ fontWeight: 650 }}>{pt.name}</span>
                      {env[pt.envKey]
                        ? <a href={env[pt.envKey]} target="_blank" rel="noreferrer" className="row-gap mono clip" style={{ gap: 5, fontSize: 12.5, minWidth: 0 }}>{env[pt.envKey].replace(/^https?:\/\//, '').replace(/\/$/, '')} <ExternalLink size={12} /></a>
                        : <span className="muted" style={{ fontSize: 12.5 }}>No URL</span>}
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <SprintModal id={id} portals={portals} env={editing} current={p.environments.environments?.[p.environments.current]} onClose={() => setEditing(null)} />
      <DeleteSprintModal id={id} sprint={deleting} onClose={() => setDeleting(null)} />
    </>
  );
}

function SprintModal({ id, portals, env, current, onClose }) {
  const [f, setF] = useState({});
  const [error, setError] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (!env) return;
    setF({ name: env.name || '', sprint: env.sprint || '', startDate: env.startDate || '', endDate: env.endDate || '', urls: Object.fromEntries(portals.map((p) => [p.envKey, env[p.envKey] || ''])), makeCurrent: !!env.isNew });
    setNameTouched(!env.isNew);
    setError('');
  }, [env, portals]);
  const save = async () => {
    try {
      await api(`/projects/${id}/environments`, { method: 'PUT', body: { ...f, from: env?.isNew ? undefined : env?.name } });
      toast(`Sprint ${f.sprint} saved`);
      onClose();
    } catch (e) { setError(e.message); }
  };
  const copyUrls = () => setF({ ...f, urls: Object.fromEntries(portals.map((p) => [p.envKey, current?.[p.envKey] || ''])) });
  const renamed = env && !env.isNew && f.name && f.name !== env.name;
  return (
    <Modal open={!!env} onClose={onClose} title={env?.isNew ? 'New sprint' : `Edit ${env?.sprint || env?.name}`}
      subtitle="Saved in environments.json, so VS Code runs see the same sprints."
      footer={<>{error && <span className="error-text">{error}</span>}<span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={Save} onClick={save} disabled={!f.name || !String(f.sprint || '').trim()}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Sprint name" hint="Shown on stories and reports"><input className="input" value={f.sprint || ''} autoFocus placeholder="Profile Picture"
          onChange={(e) => setF({ ...f, sprint: e.target.value, ...(nameTouched ? {} : { name: slugify(e.target.value) }) })} /></Field>
        <Field label="Environment name" hint={renamed ? `Stories in ${env.name} move with it` : 'Letters, numbers, dot, dash, underscore'}>
          <input className="input mono" value={f.name || ''} placeholder="prof-pic-creds" onChange={(e) => { setNameTouched(true); setF({ ...f, name: e.target.value.replace(/\s/g, '-') }); }} />
        </Field>
        <Field label="Start date (optional)"><input className="input" type="date" value={f.startDate || ''} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label="End date (optional)"><input className="input" type="date" value={f.endDate || ''} min={f.startDate || undefined} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
        {portals.map((p) => (
          <Field key={p.id} label={`${p.name} URL`} className="full">
            <input className="input" value={f.urls?.[p.envKey] || ''} onChange={(e) => setF({ ...f, urls: { ...f.urls, [p.envKey]: e.target.value } })} placeholder="https://" />
          </Field>
        ))}
        {env?.isNew && (
          <div className="full row-gap">
            <label className="row-gap" style={{ cursor: 'pointer', fontWeight: 600 }}>
              <input type="checkbox" checked={!!f.makeCurrent} onChange={(e) => setF({ ...f, makeCurrent: e.target.checked })} /> Make this the current sprint
            </label>
            <span className="spacer" />
            {current && portals.length > 0 && <Button size="sm" variant="ghost" onClick={copyUrls}>Copy URLs from the current sprint</Button>}
          </div>
        )}
      </div>
    </Modal>
  );
}

function DeleteSprintModal({ id, sprint, onClose }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const remove = async () => {
    setBusy(true);
    try { await api(`/projects/${id}/environments/${encodeURIComponent(sprint.name)}`, { method: 'DELETE' }); toast(`Sprint ${sprint.sprint || sprint.name} deleted`); onClose(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!sprint} onClose={onClose} title={`Delete ${sprint?.sprint || sprint?.name}?`}
      footer={<><span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="danger-fill" icon={Trash2} disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete sprint'}</Button></>}>
      <p style={{ marginTop: 0 }}>This removes the sprint and its environment URLs (<span className="mono">{sprint?.name}</span>) from environments.json.</p>
      <Callout icon={FileText}>{sprint?.stories
        ? <>Its {sprint.stories} stor{sprint.stories === 1 ? 'y is' : 'ies are'} kept with all test cases, runs and reports, and move to <b>No sprint</b>. You can move them to another sprint from the story page.</>
        : 'It has no stories.'}</Callout>
    </Modal>
  );
}

// ---------------- Smoke checks ----------------
function SmokeTab({ id, p }) {
  const [video, setVideo] = useState([]);
  const [log, setLog] = useState([]);
  const [running, setRunning] = useState(false);
  const consoleRef = useRef(null);
  const toast = useToast();
  const portals = p.project.portals || [];

  useEffect(() => {
    api('/smoke').then((s) => { if (s && s.project === id) { setRunning(true); setLog(s.log.map((line) => ({ line, t: '' }))); } });
  }, [id]);
  useEvent('smoke-log', (e) => { if (e.project === id) setLog((l) => [...l, { line: e.line, t: new Date().toLocaleTimeString() }]); });
  useEvent('smoke-done', (e) => {
    if (e.project !== id) return;
    setRunning(false);
    toast(e.ok ? 'Smoke check finished, report ready' : 'Smoke check stopped', e.ok ? 'ok' : 'err');
  });
  useEffect(() => { consoleRef.current?.scrollTo({ top: consoleRef.current.scrollHeight, behavior: 'smooth' }); }, [log]);

  const start = async () => {
    setLog([]);
    try { await api(`/projects/${id}/smoke`, { method: 'POST', body: { video } }); setRunning(true); } catch (e) { toast(e.message, 'err'); }
  };

  const lineCls = (l) => (/: Passed|Report ready/.test(l) ? 'ok' : /Failed|stopped|could not/i.test(l) ? 'bad' : '');

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card>
        <div className="card-head">
          <Activity size={16} /><h3>Run a smoke check</h3>
          <span className="muted" style={{ fontSize: 12.5 }}>Logs in to every portal on <b className="mono">{p.currentEnv || '—'}</b> in a visible Chrome window.</span>
        </div>
        <div className="card-body" style={{ display: 'grid', gap: 14 }}>
          {portals.length === 0 ? <p className="muted" style={{ margin: 0 }}>This project has no web portals.</p> : (
            <div className="row-gap">
              <span className="label" style={{ marginRight: 4 }}><Video size={13} style={{ verticalAlign: -2 }} /> Record video for</span>
              {portals.map((pt) => (
                <motion.button key={pt.id} whileTap={{ scale: 0.96 }} className={`toggle-card ${video.includes(pt.id) ? 'on' : ''}`} style={{ padding: '7px 12px' }}
                  onClick={() => setVideo((v) => (v.includes(pt.id) ? v.filter((x) => x !== pt.id) : [...v, pt.id]))}>
                  {pt.name}
                </motion.button>
              ))}
              <span className="spacer" />
              <Button variant="primary" icon={Play} disabled={running || !p.currentEnv || portals.length === 0} onClick={start}>{running ? 'Running…' : 'Run smoke check'}</Button>
            </div>
          )}
          <AnimatePresence>
            {log.length > 0 && (
              <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                <div className="console" ref={consoleRef}>
                  {log.map((l, i) => (
                    <motion.div key={i} className="ln" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }}>
                      <span className="t">{l.t || '›'}</span><span className={lineCls(l.line)}>{l.line}</span>
                    </motion.div>
                  ))}
                  {running && <motion.div className="ln" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1.4, repeat: Infinity }}><span className="t">…</span><span>working</span></motion.div>}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Card>

      <Card>
        <div className="card-head"><h3>History</h3><span className="muted" style={{ fontSize: 12.5 }}>{p.smokeRuns.length} run{p.smokeRuns.length === 1 ? '' : 's'}</span></div>
        {p.smokeRuns.length === 0 ? <Empty icon={Activity} title="No smoke checks yet" text="Run one at the start of each sprint to confirm the environment and accounts work." /> : (
          <div className="list">
            {p.smokeRuns.map((r, i) => (
              <motion.div key={r.name} className="row" {...stagger(i, 0.03)}>
                <span className="mono" style={{ fontWeight: 650 }}>{r.name}</span>
                <div className="grow sub">{r.environment} · {timeAgo(new Date(r.mtime).toISOString())}</div>
                <span className={`badge ${r.counts.Failed ? 'fail' : 'pass'}`}>{r.counts.Passed}/{r.total} passed</span>
                <ResultBar counts={r.counts} total={r.total} />
                {r.hasReport && <a className="btn sm" href={fileUrl(id, 'smoke', 'runs', r.name, 'report.html')} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Report</a>}
                {r.hasPdf && <a className="btn sm ghost" href={fileUrl(id, 'smoke', 'runs', r.name, 'report.pdf')} target="_blank" rel="noreferrer"><FileDown size={14} /> PDF</a>}
              </motion.div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------- Settings ----------------
function SettingsTab({ id, p }) {
  const toast = useToast();
  const [brief, setBrief] = useState(p.brief);
  const [meta, setMeta] = useState(() => metaOf(p));
  const [portals, setPortals] = useState(() => (p.project.portals || []).map((x) => ({ ...x })));
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(() => brief !== p.brief
    || JSON.stringify(meta) !== JSON.stringify(metaOf(p))
    || JSON.stringify(portals) !== JSON.stringify(p.project.portals || []), [brief, meta, portals, p]);

  const save = async () => {
    setSaving(true);
    try {
      await api(`/projects/${id}`, { method: 'PATCH', body: { brief, name: meta.name, roles: meta.roles, platforms: meta.platforms, branding: { accent: meta.accent, reportTitle: meta.reportTitle || meta.name, preparedBy: meta.preparedBy }, portals } });
      toast('Project settings saved');
    } catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };
  const setPortal = (i, patch) => setPortals((l) => l.map((x, j) => (j === i ? { ...x, ...patch, login: { ...x.login, ...(patch.login || {}) } } : x)));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <AnimatePresence>
        {dirty && (
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            className="card row-gap" style={{ padding: '10px 16px', position: 'sticky', top: 0, zIndex: 3, borderColor: 'var(--accent)', boxShadow: 'var(--shadow-md)' }}>
            <span style={{ fontWeight: 650 }}>You have unsaved changes</span><span className="spacer" />
            <Button size="sm" onClick={() => { setBrief(p.brief); setPortals((p.project.portals || []).map((x) => ({ ...x }))); setMeta(metaOf(p)); }}>Discard</Button>
            <Button size="sm" variant="primary" icon={Save} disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save changes'}</Button>
          </motion.div>
        )}
      </AnimatePresence>

      <Credentials id={id} secrets={p.secrets} />

      <Card>
        <div className="card-head"><h3>Project brief</h3><span className="muted" style={{ fontSize: 12.5 }}>projects/{id}/project.md · read before every test session</span></div>
        <div className="card-body"><textarea className="textarea mono" style={{ minHeight: 280 }} value={brief} onChange={(e) => setBrief(e.target.value)} /></div>
      </Card>

      <Branding id={id} p={p} meta={meta} setMeta={setMeta} />

      <div className="grid cols-2">
        <Card>
          <div className="card-head"><h3>General</h3></div>
          <div className="card-body form-grid">
            <Field label="Project name" className="full"><input className="input" value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field>
            <Field label="Roles" className="full"><ChipInput values={meta.roles} onChange={(roles) => setMeta({ ...meta, roles })} placeholder="Add a role and press Enter" /></Field>
          </div>
        </Card>
        <Card>
          <div className="card-head"><h3>Portals & login</h3></div>
          <div className="list">
            {portals.map((pt, i) => (
              <div key={pt.id} className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                <Field label="Name"><input className="input" value={pt.name} onChange={(e) => setPortal(i, { name: e.target.value })} /></Field>
                <Field label="Login style">
                  <select className="select" value={pt.login.flow} onChange={(e) => setPortal(i, { login: { flow: e.target.value } })}>
                    <option value="single">Single form</option><option value="two-step">Two-step</option>
                  </select>
                </Field>
                <Field label="Sign-in button"><input className="input" value={pt.login.submit} onChange={(e) => setPortal(i, { login: { submit: e.target.value } })} /></Field>
              </div>
            ))}
            {portals.length === 0 && <div className="row muted">No web portals.</div>}
          </div>
        </Card>
      </div>
    </div>
  );
}

const metaOf = (p) => ({
  name: p.project.name, roles: p.project.roles || [], platforms: p.project.platforms || [],
  accent: p.project.branding?.accent || PROJECT_COLORS[0],
  reportTitle: p.project.branding?.reportTitle || p.project.name, preparedBy: p.project.branding?.preparedBy || '',
});

// Report branding: title, prepared-by line, accent and logo, with a live preview of the report header.
function Branding({ id, p, meta, setMeta }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const logo = p.project.branding?.logo;
  const upload = async (f) => {
    if (!f) return;
    try {
      const res = await fetch(`/api/projects/${id}/logo`, { method: 'PUT', headers: { 'x-qa-workbench': '1', 'content-type': f.type || 'application/octet-stream' }, body: f });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      toast('Logo saved');
    } catch (e) { toast(e.message, 'err'); }
  };
  const remove = async () => { try { await api(`/projects/${id}/logo`, { method: 'DELETE' }); toast('Logo removed'); } catch (e) { toast(e.message, 'err'); } };
  const logoUrl = logo ? `${fileUrl(id, ...logo.split('/'))}?v=${p.project.branding?.logoVersion || 0}` : null;
  return (
    <Card>
      <div className="card-head"><FileDown size={16} /><h3>Report branding</h3><span className="muted" style={{ fontSize: 12.5 }}>Used on every HTML / PDF report of this project</span></div>
      <div className="card-body branding">
        <div className="form-grid">
          <Field label="Report title" className="full"><input className="input" value={meta.reportTitle} onChange={(e) => setMeta({ ...meta, reportTitle: e.target.value })} /></Field>
          <Field label="Prepared by" hint="Shown in the report footer, e.g. your company or QA team" className="full"><input className="input" value={meta.preparedBy} placeholder="e.g. 10Pearls QA" onChange={(e) => setMeta({ ...meta, preparedBy: e.target.value })} /></Field>
          <div className="field full">
            <label>Accent colour</label>
            <div className="swatches">{PROJECT_COLORS.map((c) => <motion.button key={c} whileHover={{ scale: 1.1 }} className={`swatch ${meta.accent === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setMeta({ ...meta, accent: c })} aria-label={c} />)}</div>
          </div>
          <div className="field full">
            <label>Logo</label>
            <div className={`logo-drop ${drag ? 'over' : ''}`} onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); }}>
              {logoUrl ? <img src={logoUrl} alt="Project logo" /> : <span className="muted">Drop a PNG, JPG or SVG here, or click to choose (max 1 MB)</span>}
              <input ref={fileRef} type="file" hidden accept=".png,.jpg,.jpeg,.webp,.svg" onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
            </div>
            {logo && <div className="row-gap" style={{ marginTop: 6 }}><Button size="sm" onClick={() => fileRef.current?.click()}>Replace</Button><Button size="sm" variant="ghost" onClick={remove}>Remove</Button></div>}
          </div>
        </div>
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Preview</div>
          <motion.div className="report-preview" layout>
            <motion.div className="rp-band" animate={{ background: meta.accent }} transition={{ duration: 0.3 }} />
            <div className="rp-head">
              {logoUrl && <img src={logoUrl} alt="" />}
              <div>
                <motion.div className="rp-eyebrow" animate={{ color: meta.accent }}>Test Execution Report</motion.div>
                <div className="rp-title">{meta.reportTitle || meta.name}{' — '}{Object.values(p.environments.environments || {})[0]?.sprint || 'Sprint'}</div>
                <div className="rp-sub">SM-1234: Facility can edit an open shift</div>
              </div>
            </div>
            <div className="rp-stats">{[['5', 'Total', '#d9d5cc'], ['4', 'Passed', '#2f8a4d'], ['1', 'Failed', '#c0392b'], ['80%', 'Pass rate', meta.accent]].map(([n, l, c]) => <div key={l} style={{ borderTopColor: c }}><b>{n}</b><span>{l}</span></div>)}</div>
            <div className="rp-foot"><span>{meta.preparedBy ? `Prepared by ${meta.preparedBy} · ` : ''}Tested by you</span><span>Page 1 of 3</span></div>
          </motion.div>
        </div>
      </div>
    </Card>
  );
}

function Credentials({ id, secrets }) {
  const [values, setValues] = useState({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const filled = Object.values(values).filter(Boolean).length;
  const save = async () => {
    setSaving(true);
    try { await api(`/projects/${id}/secrets`, { method: 'PUT', body: values }); setValues({}); toast('Credentials saved to .env'); } catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };
  return (
    <Card>
      <div className="card-head">
        <KeyRound size={16} /><h3>Credentials</h3>
        <span className="muted" style={{ fontSize: 12.5 }}>Stored only in your local .env. Values are never shown here.</span>
        <div className="actions">{filled > 0 && <Button size="sm" variant="primary" icon={Save} disabled={saving} onClick={save}>Save {filled}</Button>}</div>
      </div>
      <div className="list">
        {secrets.map((s) => (
          <div key={s.portal} className="row" style={{ display: 'grid', gridTemplateColumns: '160px 1fr 1fr', gap: 12 }}>
            <b style={{ alignSelf: 'center' }}>{s.name}</b>
            {[['user', 'Email / username', 'text'], ['pass', 'Password', 'password']].map(([k, label, type]) => (
              <Field key={k} label={<span className="row-gap" style={{ gap: 6 }}>{s[k].set ? <CheckCircle2 size={13} color="var(--pass)" /> : <CircleDashed size={13} color="var(--muted)" />}{label} <code className="muted" style={{ fontSize: 11 }}>{s[k].name}</code></span>}>
                <input className="input" type={type} autoComplete="new-password" value={values[s[k].name] || ''} placeholder={s[k].set ? '•••••••• (set, type to replace)' : 'Not set'}
                  onChange={(e) => setValues({ ...values, [s[k].name]: e.target.value })} />
              </Field>
            ))}
          </div>
        ))}
        {secrets.length === 0 && <div className="row muted">No portals with logins.</div>}
      </div>
    </Card>
  );
}
