import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Play, Pause, Square, ShieldAlert, HelpCircle, Check, X, Video, Camera, Globe, Lock, ExternalLink, FileDown, RefreshCw,
  CircleDashed, Loader2, CheckCircle2, XCircle, MinusCircle, Ban, ChevronDown, MousePointerClick, Keyboard, FileText,
  StickyNote, Flag, Timer, RotateCcw, AlertTriangle, KeyRound, Send, Bug, Compass, Smartphone, Monitor,
} from 'lucide-react';
import { api, fileUrl, useEvent, useResource } from '../lib/api.js';
import { href, go } from '../lib/router.js';
import { useBugs } from './BugsTab.jsx';
import DownloadMenu from '../components/DownloadMenu.jsx';
import { Button, Card, Segmented, Callout, Empty, ResultBar, useToast, useTip, CaseTip, stagger, ease, timeAgo } from '../components/ui.jsx';
import { isMobile } from '../components/PlatformPicker.jsx';

const STATUSES = ['Passed', 'Failed', 'Blocked', 'Not Executed'];
const statusCls = { Passed: 'pass', Failed: 'fail', Blocked: 'blocked', 'Not Executed': 'idle' };
export const MODES = [
  { value: 'standard', label: 'Irreversible only', title: 'Ask before saving, submitting, confirming, deleting or opening other sites' },
  { value: 'strict', label: 'Every click', title: 'Ask before every click and form submit' },
  { value: 'off', label: "Don't ask", title: 'Never ask. URL, wording and recording rules still apply' },
];

export function useRun(projectId, key, initial, url = `/projects/${projectId}/stories/${encodeURIComponent(key)}/run`) {
  const [run, setRun] = useState(initial || null);
  useEffect(() => { setRun(initial || null); }, [projectId, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api(url).then(setRun).catch(() => {}); }, [projectId, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEvent('run', (ev) => { if (ev.project === projectId && ev.story === key) setRun(ev.state); });
  return [run, setRun];
}

const useNow = (on) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return now;
};
const dur = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export default function RunTab({ projectId, s, run, setRun }) {
  const base = `/projects/${projectId}/stories/${encodeURIComponent(s.key)}`;
  const live = run && run.state !== 'done';
  const [selected, setSelected] = useState(null);
  const [openRun, setOpenRun] = useState(null);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {live ? <LiveRun run={run} setRun={setRun} runBase={`${base}/run`} cases={s.design.cases || []}
        shotUrl={(p) => fileUrl(projectId, 'stories', s.key, 'runs', run.run, ...p.split('/'))} /> : (
        <>
          {run && run.state === 'done' && <Finished projectId={projectId} s={s} run={run} onReview={() => setOpenRun(run.run)} />}
          <Setup projectId={projectId} s={s} base={base} selected={selected} setSelected={setSelected} setRun={setRun} />
        </>
      )}
      <History projectId={projectId} s={s} base={base} openRun={openRun} setOpenRun={setOpenRun} live={live ? run.run : null}
        onRerun={(ids) => { setSelected(ids); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
    </div>
  );
}

// ---------------------------------------------------------------- setup
function Setup({ projectId, s, base, selected, setSelected, setRun }) {
  const toast = useToast();
  const [tip, tipLayer] = useTip();
  const project = useResource(`/projects/${projectId}`, { match: (ev) => (ev.scope === 'project' && ev.project === projectId && !ev.story) || ev.scope === 'secrets' });
  const cases = (s.design.cases || []).filter((c) => c.id && !String(c.id).startsWith('<'));
  const approved = cases.filter((c) => c.approved);
  const [env, setEnv] = useState(null);
  const [mode, setMode] = useState('standard');
  const storyPlatforms = s.platforms || [];
  const mobileStory = storyPlatforms.some(isMobile);
  const webStory = !storyPlatforms.length || storyPlatforms.includes('Web');
  const [target, setTargetRaw] = useState(webStory ? 'web' : 'mobile');
  // Cases for the other target (e.g. Android cases on a web run) start unselected.
  const forTarget = (c) => !c.platform || (target === 'web' ? c.platform === 'Web' : isMobile(c.platform));
  const setTarget = (t) => { setTargetRaw(t); setSelected(null); };
  const deviceKey = `qa.device.${projectId}`;
  const [device, setDeviceRaw] = useState(() => { try { return localStorage.getItem(deviceKey) || ''; } catch { return ''; } });
  const setDevice = (v) => { setDeviceRaw(v); try { localStorage.setItem(deviceKey, v); } catch { /* ignore */ } };
  const [starting, setStarting] = useState(false);
  const [confirmTake, setConfirmTake] = useState(false);
  const sel = selected ?? approved.filter(forTarget).map((c) => c.id);
  const p = project.data;
  const envs = Object.keys(p?.environments?.environments || {});
  const envName = env || (envs.includes(s.sprint) ? s.sprint : null) || p?.environments?.current || envs[0]; // the story's sprint first
  const envData = p?.environments?.environments?.[envName] || {};
  const mobileCapable = mobileStory || (p?.project?.platforms || []).some((x) => x === 'android' || x === 'ios');
  const mobile = mobileCapable && target === 'mobile';

  const portalsUsed = useMemo(() => {
    const names = new Set(cases.filter((c) => sel.includes(c.id)).map((c) => (c.portal || '').toLowerCase()));
    return (p?.project?.portals || []).filter((x) => [...names].some((n) => n.includes(x.name.toLowerCase()) || n.includes(x.id)));
  }, [p, cases, sel]);
  const missingCreds = (p?.secrets || []).filter((x) => portalsUsed.some((u) => u.id === x.portal) && (!x.user.set || !x.pass.set));
  const missingUrls = portalsUsed.filter((x) => !envData[x.envKey]);

  const toggle = (id) => setSelected(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const start = async () => {
    if (s.lock && !confirmTake) { setConfirmTake(true); return; }
    const force = !!s.lock;
    setStarting(true);
    setConfirmTake(false);
    try {
      const ordered = approved.map((c) => c.id).filter((id) => sel.includes(id));
      setRun(await api(`${base}/runs`, { method: 'POST', body: { cases: ordered, env: envName, mode, force, target: mobile ? 'mobile' : 'web', device: mobile ? device : '' } }));
      setSelected(null);
    } catch (e) { toast(e.message, 'err'); } finally { setStarting(false); }
  };

  if (!cases.length) return <Card className="card-pad"><Empty icon={Play} title="Nothing to run yet" text="Design and approve test cases first; only approved cases can be executed." /></Card>;

  return (
    <Card {...stagger(0)}>
      <div className="card-head">
        <Play size={16} /><h3>New run</h3>
        <span className="muted" style={{ fontSize: 12.5 }}>{sel.length} of {approved.length} approved case{approved.length === 1 ? '' : 's'} selected</span>
        <div className="actions">
          <Button size="sm" variant="ghost" onClick={() => setSelected(approved.map((c) => c.id))}>All</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>None</Button>
        </div>
      </div>
      <div className="card-body run-setup">
        <div className="case-pick">
          {cases.map((c, i) => {
            const on = sel.includes(c.id);
            return (
              <motion.label key={c.id} className={`pick-row ${on ? 'on' : ''} ${c.approved ? '' : 'disabled'}`} {...stagger(i, 0.03)} {...tip(<CaseTip c={c} />, c.id)}>
                <input type="checkbox" checked={on && c.approved} disabled={!c.approved} onChange={() => toggle(c.id)} />
                <span className="pick-box">{on && c.approved && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 30 }}><Check size={13} strokeWidth={3} /></motion.span>}</span>
                <span className="key">{c.id}</span>
                <span className="grow pick-title">{c.title}</span>
                {c.video && <span className="badge outline" title="Screen recording for this case"><Video size={12} /> Video</span>}
                {storyPlatforms.length > 1 && c.platform && <span className={`badge ${forTarget(c) ? 'outline' : 'idle'}`}>{c.platform}</span>}
                {c.portal && <span className="badge idle">{c.portal}</span>}
                {!c.approved && <span className="badge blocked">Not approved</span>}
              </motion.label>
            );
          })}
        </div>
        {tipLayer}
        <div className="run-options">
          {mobileCapable && (
            <div className="field">
              <label>Run on</label>
              <Segmented value={target} onChange={setTarget} options={[{ value: 'web', label: 'Web browser', icon: Monitor }, { value: 'mobile', label: 'Mobile (BrowserStack)', icon: Smartphone }]} />
            </div>
          )}
          <AnimatePresence initial={false}>
            {mobile && (
              <motion.div key="device" className="field" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2, ease }} style={{ overflow: 'hidden' }}>
                <label>Device and app build</label>
                <input className="input" value={device} onChange={(e) => setDevice(e.target.value)} placeholder="Samsung Galaxy S23 · Android 13 · build 4.12.0" />
                <span className="hint">Shown on the report. You start App Live and log in when the run asks.</span>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="field">
            <label>Environment</label>
            {envs.length ? (
              <select className="input" value={envName || ''} onChange={(e) => setEnv(e.target.value)}>
                {envs.map((n) => <option key={n} value={n}>{n}{p.environments.environments[n]?.sprint ? ` · ${p.environments.environments[n].sprint}` : ''}{n === s.sprint ? ' (this story’s sprint)' : n === p.environments.current ? ' (current)' : ''}</option>)}
              </select>
            ) : <div className="muted" style={{ fontSize: 13 }}>No sprints. Add one under Project › Sprints.</div>}
            {envData.sprint && <span className="hint">{envData.sprint} · {new Set(Object.values(envData).filter((v) => /^https?:\/\//.test(v))).size} URL(s)</span>}
          </div>
          <div className="field">
            <label>Ask for approval</label>
            <Segmented value={mode} onChange={setMode} options={MODES} />
            <span className="hint">{MODES.find((m) => m.value === mode).title}.</span>
          </div>
          {!mobile && missingCreds.length > 0 && <Callout icon={KeyRound} warn>Credentials not set for {missingCreds.map((x) => x.name).join(', ')}. Add them in Project › Settings.</Callout>}
          {!mobile && missingUrls.length > 0 && <Callout icon={Globe} warn>{envName} has no URL for {missingUrls.map((x) => x.name).join(', ')}.</Callout>}
          {s.lock && <Callout icon={Lock} warn>Locked by <b>{s.lock.by}</b> via {s.lock.via === 'app' ? 'the app' : 'VS Code'}. Starting will take over the lock.</Callout>}
          <div className="run-go">
            <span className="muted" style={{ fontSize: 12.5 }}>{mobile ? 'Uses your own Chrome: a new window with a tab group opens, and the run tells you when to start App Live in it. Keep that window open.' : 'Chrome opens on this PC. Leave that window alone while the run is going.'}</span>
            <Button variant="primary" icon={Play} disabled={!sel.length || !envName || starting} onClick={start}>
              {starting ? 'Starting…' : confirmTake ? `Take over from ${s.lock.by} and start` : `Start run · ${sel.length} case${sel.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- live
export function LiveRun({ run, setRun, runBase, cases = [], shotUrl }) {
  const toast = useToast();
  const [tip, tipLayer] = useTip();
  const now = useNow(true);
  const [confirmStop, setConfirmStop] = useState(false);
  useEffect(() => { if (!confirmStop) return; const t = setTimeout(() => setConfirmStop(false), 4000); return () => clearTimeout(t); }, [confirmStop]);
  const pending = run.gates.filter((g) => g.status !== 'done' && g.status !== 'held');
  const ctl = async (what) => {
    if (what === 'stop' && !confirmStop) { setConfirmStop(true); return; }
    try { setRun(await api(`${runBase}/${what}`, { method: 'POST' })); } catch (e) { toast(e.message, 'err'); }
  };
  const explore = run.kind === 'explore';
  const review = run.kind === 'prototype';
  const open = explore || review; // no case list: progress is open-ended
  const done = Object.values(run.progress).filter((x) => x.status === 'finished').length;
  const state = run.state === 'finishing' ? 'Finishing' : run.paused ? 'Paused' : pending.length ? 'Needs you' : run.state === 'starting' ? 'Starting' : 'Running';

  return (
    <>
      <Card className="run-bar" {...stagger(0)}>
        <span className={`run-orb ${run.paused ? 'paused' : pending.length ? 'attn' : ''}`}><span /></span>
        <div>
          <div className="row-gap"><b className="mono">{run.run}</b><span className={`badge ${pending.length ? 'blocked' : run.paused ? 'idle' : 'pass'}`}>{state}</span></div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{run.target === 'mobile' ? `Mobile${run.device ? ` (${run.device})` : ''} · ` : ''}{run.env} · {review ? 'reviewing the prototype · no approvals needed' : <>{explore ? 'exploring, read-only' : `${done}/${run.cases.length} done`} · approvals: {MODES.find((m) => m.value === run.mode)?.label}</>}</div>
        </div>
        {open ? <div className="run-progress indeterminate"><span /></div> : <div className="run-progress"><motion.span animate={{ width: `${(done / run.cases.length) * 100}%` }} transition={{ duration: 0.5, ease }} /></div>}
        <span className="run-timer"><Timer size={14} /> {dur(now - run.startedAt)}</span>
        {run.state === 'running' && (run.paused
          ? <Button icon={Play} onClick={() => ctl('resume')}>Resume</Button>
          : <Button icon={Pause} onClick={() => ctl('pause')} title="Holds the next browser action">Pause</Button>)}
        {run.state !== 'finishing' && <Button variant="danger" icon={Square} onClick={() => ctl('stop')} title={review ? 'Screenshots taken so far are kept' : explore ? 'What was learned so far stays in App knowledge' : 'Unfinished cases stay Not Executed; the report is built from what was done'}>{confirmStop ? 'Click again to stop' : 'Stop'}</Button>}
      </Card>

      <AnimatePresence initial={false}>
        {run.gates.filter((g) => g.status !== 'held').map((g) => <GateCard key={g.id} g={g} runBase={runBase} setRun={setRun} />)}
      </AnimatePresence>

      <div className="run-grid">
        <div className="run-col">
          {open ? (
            <Card {...stagger(1)}>
              <div className="card-head"><Compass size={16} /><h3>{review ? 'Prototype' : 'Learning'}</h3></div>
              <div className="card-body explore-goal">{run.goal}</div>
            </Card>
          ) : (
          <Card {...stagger(1)}>
            <div className="card-head"><Flag size={16} /><h3>Test cases</h3></div>
            <div className="list">
              {run.cases.map((id) => {
                const c = cases.find((x) => x.id === id);
                const p = run.progress[id];
                return (
                  <div key={id} className={`row prog-row ${run.current === id ? 'current' : ''}`} {...tip(<CaseTip c={c} id={id} result={p?.result} note={p?.note} />, id)}>
                    <ProgIcon p={p} current={run.current === id} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row-gap"><span className="key">{id}</span>{p?.result && <span className={`badge ${statusCls[p.result]}`}>{p.result}</span>}</div>
                      <div className="sub">{p?.note || c?.title}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            {tipLayer}
          </Card>
          )}
          <Shot run={run} shotUrl={shotUrl} />
        </div>
        <StepLog steps={run.steps} />
      </div>
    </>
  );
}

const ProgIcon = ({ p, current }) => {
  if (current) return <Loader2 size={18} className="spin accent-ic" />;
  if (!p) return <CircleDashed size={18} className="muted" />;
  const r = p.result;
  if (r === 'Passed') return <CheckCircle2 size={18} style={{ color: 'var(--pass)' }} />;
  if (r === 'Failed') return <XCircle size={18} style={{ color: 'var(--fail)' }} />;
  if (r === 'Blocked') return <Ban size={18} style={{ color: 'var(--blocked)' }} />;
  return <MinusCircle size={18} className="muted" />;
};

function GateCard({ g, runBase, setRun }) {
  const toast = useToast();
  const [why, setWhy] = useState('');
  const [denying, setDenying] = useState(false);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const decided = g.status === 'done';
  const send = async (body) => {
    setBusy(true);
    try { setRun(await api(`${runBase}/gates/${g.id}`, { method: 'POST', body })); } catch (e) { toast(e.message, 'err'); setBusy(false); }
  };
  const q = g.kind === 'question';
  return (
    <motion.div layout className={`card gate ${q ? 'question' : ''} ${decided ? 'decided' : ''}`}
      initial={{ opacity: 0, y: -10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 380, damping: 30 } }}
      exit={{ opacity: 0, height: 0, marginTop: -16, transition: { duration: 0.25, ease } }}>
      <span className="gate-ic">{q ? <HelpCircle size={20} /> : <ShieldAlert size={20} />}</span>
      <div className="gate-main">
        <div className="eyebrow">{q ? 'Needs you' : 'Approve this action?'}</div>
        <div className="gate-label">{q ? g.question : g.label}</div>
        {!q && g.reason && <div className="muted" style={{ fontSize: 12.5 }}>{g.reason}</div>}
        {g.detail && <code className="gate-detail">{g.detail}</code>}
        {decided ? (
          <div className="gate-result">{q ? <><Check size={14} /> Answered: {g.result?.answer}</> : g.result?.allow ? <><Check size={14} /> Approved</> : <><X size={14} /> Denied</>}</div>
        ) : q ? (
          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            {g.options?.length > 0 && <div className="chips">{g.options.map((o) => <button key={o} className="chip clickable" disabled={busy} onClick={() => send({ answer: o })}>{o}</button>)}</div>}
            <div className="row-gap">
              <input className="input grow" value={answer} placeholder="Type an answer…" onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && answer.trim() && send({ answer })} autoFocus />
              <Button variant="primary" icon={Send} disabled={!answer.trim() || busy} onClick={() => send({ answer })}>Send</Button>
            </div>
          </div>
        ) : (
          <div className="gate-actions">
            <AnimatePresence initial={false}>
              {denying && (
                <motion.input key="why" className="input" style={{ flex: 1, minWidth: 180 }} autoFocus placeholder="Reason (optional), e.g. use the test facility instead"
                  initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: 'auto' }} exit={{ opacity: 0, width: 0 }}
                  value={why} onChange={(e) => setWhy(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send({ allow: false, message: why })} />
              )}
            </AnimatePresence>
            <Button icon={X} disabled={busy} onClick={() => (denying ? send({ allow: false, message: why }) : setDenying(true))}>{denying ? 'Deny' : 'Deny…'}</Button>
            {g.canRemember && <Button disabled={busy} onClick={() => send({ allow: true, remember: true })} title="Don't ask again for this same action in this run">Allow all like this</Button>}
            <Button variant="primary" icon={Check} disabled={busy} onClick={() => send({ allow: true })}>Allow</Button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function Shot({ run, shotUrl }) {
  if (!run.shot) return <Card className="shot-card empty-shot"><Camera size={20} /><span>The latest screenshot appears here.</span></Card>;
  const url = `${shotUrl(run.shot.path)}?t=${Math.round(run.shot.at)}`;
  return (
    <Card className="shot-card">
      <div className="card-head"><Camera size={16} /><h3>Latest screenshot</h3><span className="muted mono clip" style={{ fontSize: 11.5 }} title={run.shot.path}>{run.shot.path.split('/').pop()}</span></div>
      <a href={url} target="_blank" rel="noreferrer" className="shot-frame">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.img key={url} src={url} alt="Latest screenshot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} />
        </AnimatePresence>
      </a>
    </Card>
  );
}

const STEP_ICON = {
  action: MousePointerClick, approval: ShieldAlert, approved: Check, denied: X, blocked: Ban, note: StickyNote,
  file: FileText, case: Flag, 'case-done': Flag, control: Play, question: HelpCircle, answer: Send,
};
function StepLog({ steps }) {
  const ref = useRef(null);
  const stick = useRef(true);
  useEffect(() => { if (stick.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [steps.length]);
  return (
    <Card className="steplog-card" {...stagger(2)}>
      <div className="card-head"><Keyboard size={16} /><h3>Step log</h3><span className="muted" style={{ fontSize: 12.5 }}>{steps.length} steps</span></div>
      <div className="steplog" ref={ref} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        <AnimatePresence initial={false}>
          {steps.map((st, i) => {
            const Icon = STEP_ICON[st.kind] || MousePointerClick;
            return (
              <motion.div key={`${st.at}-${i}`} className={`step k-${st.kind} ${st.result ? `r-${statusCls[st.result]}` : ''}`}
                initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
                <span className="t">{new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                <Icon size={14} />
                <span className="txt">{st.text}{st.reason && <span className="muted"> · {st.reason}</span>}</span>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- finished + history
function Finished({ projectId, s, run, onReview }) {
  const summary = s.runs.find((r) => r.name === run.run);
  return (
    <motion.div className={`card run-finished ${run.error ? 'err' : ''}`} {...stagger(0)}>
      <span className="fin-ic">{run.error ? <AlertTriangle size={22} /> : <CheckCircle2 size={22} />}</span>
      <div className="grow" style={{ minWidth: 0 }}>
        <b>{run.error ? `Run ${run.run} ended early` : `Run ${run.run} finished`}</b>
        <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{run.error || run.summary || 'Results and report are ready.'}</div>
        {run.warnings?.length > 0 && <div className="fin-warn">{run.warnings.map((w) => <div key={w}><AlertTriangle size={13} /> {w}</div>)}</div>}
      </div>
      <div className="fin-actions">
        {summary && <ResultBar counts={summary.counts} total={summary.total} />}
        {summary?.counts.Failed > 0 && <DraftBugs projectId={projectId} s={s} run={run.run} count={summary.counts.Failed} />}
        <Button onClick={onReview}>Review results</Button>
        {summary?.hasReport && <DownloadMenu projectId={projectId} storyKey={s.key} run={run.run} size="" />}
        {summary?.hasReport && <a className="btn primary" href={fileUrl(projectId, 'stories', s.key, 'runs', run.run, 'report.html')} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open report</a>}
      </div>
    </motion.div>
  );
}

function DraftBugs({ projectId, s, run, count, caseId, size }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const go2 = async () => {
    setBusy(true);
    try {
      const r = await api(`/projects/${projectId}/stories/${encodeURIComponent(s.key)}/runs/${encodeURIComponent(run)}/bugs`, { method: 'POST', body: caseId ? { caseIds: [caseId] } : {} });
      toast(r.created.length ? `Drafted ${r.created.join(', ')}` : 'Bug drafts already exist for these failures');
      go(href.story(projectId, s.key, 'bugs'));
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return <Button size={size} icon={Bug} disabled={busy} onClick={go2}>{caseId ? 'Draft bug' : `Draft ${count} bug${count === 1 ? '' : 's'}`}</Button>;
}

function History({ projectId, s, base, openRun, setOpenRun, live, onRerun }) {
  if (!s.runs.length) return null;
  return (
    <Card {...stagger(3)}>
      <div className="card-head"><RotateCcw size={16} /><h3>Runs</h3><span className="muted" style={{ fontSize: 12.5 }}>{s.runs.length}</span></div>
      <div className="list">
        {s.runs.map((r) => {
          const open = openRun === r.name;
          return (
            <div key={r.name} className={`run-row ${open ? 'open' : ''}`}>
              <div className="row clickable run-line" onClick={() => setOpenRun(open ? null : r.name)}>
                <motion.span animate={{ rotate: open ? 0 : -90 }} transition={{ duration: 0.2 }}><ChevronDown size={16} /></motion.span>
                <span className="mono" style={{ fontWeight: 650 }}>{r.name}</span>
                <span className="grow sub">{r.environment}{live === r.name ? ' · running now' : ''}</span>
                <ResultBar counts={r.counts} total={r.total} />
                {r.hasReport && <a className="btn sm" onClick={(e) => e.stopPropagation()} href={fileUrl(projectId, 'stories', s.key, 'runs', r.name, 'report.html')} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Report</a>}
                {r.hasReport && <DownloadMenu projectId={projectId} storyKey={s.key} run={r.name} variant="ghost" label="" />}
              </div>
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease }} style={{ overflow: 'hidden' }}>
                    <Results projectId={projectId} s={s} base={base} name={r.name} locked={live === r.name} onRerun={onRerun} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Results({ projectId, s, base, name, locked, onRerun }) {
  const toast = useToast();
  const res = useResource(`${base}/runs/${encodeURIComponent(name)}`, { match: (ev) => ev.scope === 'project' && ev.project === projectId && ev.story === s.key });
  const [stale, setStale] = useState(false);
  const [building, setBuilding] = useState(false);
  const tests = res.data?.results?.tests || [];
  const patch = async (id, body) => {
    try { await api(`${base}/runs/${encodeURIComponent(name)}/tests/${encodeURIComponent(id)}`, { method: 'PATCH', body }); setStale(true); res.reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const rebuild = async () => {
    setBuilding(true);
    try { await api(`${base}/runs/${encodeURIComponent(name)}/report`, { method: 'POST' }); setStale(false); toast('Report rebuilt'); } catch (e) { toast(e.message, 'err'); } finally { setBuilding(false); }
  };
  const bugs = useBugs(projectId, s.key).data?.bugs || [];
  const failed = tests.filter((t) => t.status !== 'Passed').map((t) => t.id).filter((id) => (s.design.cases || []).some((c) => c.id === id && c.approved));
  const file = (p) => fileUrl(projectId, 'stories', s.key, 'runs', name, ...String(p).split('/'));

  if (!res.data) return <div className="card-body muted">Loading…</div>;
  return (
    <div className="results">
      {res.data.results?.summary && <div className="muted" style={{ fontSize: 13, padding: '0 4px 6px' }}>{res.data.results.summary}</div>}
      {tests.map((t) => (
        <div key={t.id} className="res-row">
          <div className="res-head">
            <span className="key">{t.id}</span>
            <span className="grow" style={{ fontWeight: 650 }}>{t.title}</span>
            <select className={`status-select ${statusCls[t.status] || 'idle'}`} value={t.status} disabled={locked} onChange={(e) => patch(t.id, { status: e.target.value })}>
              {STATUSES.map((x) => <option key={x}>{x}</option>)}
            </select>
          </div>
          <div className="res-body">
            <div className="res-col">
              <div className="eyebrow">Expected</div><p>{t.expected}</p>
              <div className="eyebrow">Actual</div>
              <ActualEditor value={t.actual || ''} disabled={locked} onSave={(v) => patch(t.id, { actual: v })} />
              {(() => {
                const linked = bugs.filter((b) => b.foundIn === t.id && (!b.run || b.run === name));
                if (linked.length) return linked.map((b) => <a key={b.id} className="defect" href={href.story(projectId, s.key, 'bugs')}><Bug size={14} /><span><b>{b.id}</b>{b.jira ? ` / ${b.jira}` : ''} · {b.title}</span></a>);
                return <>
                  {t.defect && <div className="defect"><AlertTriangle size={14} /><span><b>{t.defect.severity}</b> · {t.defect.title}</span></div>}
                  {t.status === 'Failed' && !locked && <div><DraftBugs projectId={projectId} s={s} run={name} caseId={t.id} size="sm" /></div>}
                </>;
              })()}
              {t.editedBy && <div className="muted" style={{ fontSize: 11.5 }}>Edited by {t.editedBy} {timeAgo(t.editedAt)}</div>}
            </div>
            <div className="res-evidence">
              {t.evidence?.video && <a className="ev video" href={file(t.evidence.video)} target="_blank" rel="noreferrer"><Video size={18} /><span>Recording</span></a>}
              {(t.evidence?.screenshots || []).map((sh) => {
                const p = typeof sh === 'string' ? sh : sh.path;
                return <a key={p} className="ev" href={file(p)} target="_blank" rel="noreferrer" title={sh.caption || p}><img src={file(p)} alt={sh.caption || p} loading="lazy" /></a>;
              })}
              {!t.evidence?.video && !(t.evidence?.screenshots || []).length && <span className="muted" style={{ fontSize: 12 }}>No evidence</span>}
            </div>
          </div>
        </div>
      ))}
      <div className="row-gap" style={{ padding: '10px 4px 4px' }}>
        {stale && <span className="badge blocked">Report is out of date</span>}
        <span className="spacer" />
        {failed.length > 0 && !locked && <Button size="sm" icon={RotateCcw} onClick={() => onRerun(failed)}>Re-run {failed.length} not passed</Button>}
        <Button size="sm" variant={stale ? 'primary' : undefined} icon={RefreshCw} disabled={building || locked} onClick={rebuild}>{building ? 'Building…' : 'Rebuild report'}</Button>
      </div>
    </div>
  );
}

function ActualEditor({ value, onSave, disabled }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const ref = useRef(null);
  useEffect(() => { const el = ref.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; } }, [v]);
  return <textarea ref={ref} className="textarea" rows={2} value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} placeholder="What actually happened" />;
}
