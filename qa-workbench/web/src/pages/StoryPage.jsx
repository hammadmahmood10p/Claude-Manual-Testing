import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FileText, Paperclip, ListChecks, PlayCircle, Bug, Lock, ExternalLink, FileDown, LayoutDashboard, Inbox, Sparkles, AlertTriangle, CalendarRange } from 'lucide-react';
import { api, useResource, fileUrl } from '../lib/api.js';
import { href, go } from '../lib/router.js';
import { Button, Card, Empty, Skeleton, StageBadge, ResultBar, Tabs, stagger, timeAgo, Callout, ease, fadeUp, useToast, Modal } from '../components/ui.jsx';
import PlatformPicker, { projectPlatforms } from '../components/PlatformPicker.jsx';
import ChatPanel, { useAgent } from '../components/Chat.jsx';
import { STAGES } from '../lib/stages.js';
import IntakeTab from './IntakeTab.jsx';
import DesignTab from './DesignTab.jsx';
import RunTab, { useRun } from './RunTab.jsx';
import BugsTab from './BugsTab.jsx';
import DownloadMenu from '../components/DownloadMenu.jsx';

// The story's platforms (status.json → platforms); click to change them.
function StoryPlatforms({ projectId, s }) {
  const project = useResource(`/projects/${projectId}`, { match: (ev) => ev.scope === 'project' && ev.project === projectId && !ev.story });
  const [editing, setEditing] = useState(null);
  const toast = useToast();
  const current = s.platforms || [];
  const save = async () => {
    try {
      await api(`/projects/${projectId}/stories/${encodeURIComponent(s.key)}/platforms`, { method: 'PUT', body: { platforms: editing } });
      toast(`${s.key}: ${editing.join(', ')}`);
      setEditing(null);
    } catch (e) { toast(e.message, 'err'); }
  };
  const added = (editing || []).filter((p) => !current.includes(p));
  return (
    <>
      <button type="button" className="platform-badges" title="Change platforms" onClick={() => setEditing(current.length ? current : ['Web'])}>
        {current.length ? current.map((p) => <span key={p} className="badge outline">{p}</span>) : <span className="badge outline">Set platforms</span>}
      </button>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Platforms for ${s.key}`} subtitle="Every platform this story is tested on."
        footer={<><span className="spacer" /><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        {editing && <PlatformPicker value={editing} options={projectPlatforms(project.data?.project)} onChange={setEditing} />}
        {added.length > 0 && s.design?.cases?.length > 0 && (
          <div style={{ marginTop: 14 }}><Callout>The existing test cases don't cover {added.join(' and ')} yet. Use <b>Design again</b> or <b>Add case</b> on the Test design tab.</Callout></div>
        )}
      </Modal>
    </>
  );
}

// The story's sprint, changeable in place (status.json → sprint).
function StorySprint({ projectId, s }) {
  const project = useResource(`/projects/${projectId}`, { match: (ev) => ev.scope === 'project' && ev.project === projectId && !ev.story });
  const toast = useToast();
  const envs = project.data?.environments;
  if (!envs) return null;
  const names = Object.keys(envs.environments || {});
  const value = s.sprint && envs.environments[s.sprint] ? s.sprint : '';
  const move = async (sprint) => {
    try {
      await api(`/projects/${projectId}/stories/${encodeURIComponent(s.key)}/sprint`, { method: 'PUT', body: { sprint: sprint || null } });
      toast(sprint ? `${s.key} moved to ${envs.environments[sprint]?.sprint || sprint}` : `${s.key} is no longer in a sprint`);
    } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <label className="story-sprint" title="Sprint">
      <CalendarRange size={14} className="muted" />
      <select className="select" value={value} onChange={(e) => move(e.target.value)} aria-label="Sprint">
        {[...names].reverse().map((n) => <option key={n} value={n}>{envs.environments[n].sprint || n}</option>)}
        <option value="">No sprint</option>
      </select>
    </label>
  );
}

const defaultTab = (stage) => (stage === 'intake' ? 'intake' : stage === 'design' ? 'design' : ['ready', 'running'].includes(stage) ? 'run' : 'overview');

export default function StoryPage({ projectId, storyKey, tab }) {
  const story = useResource(`/projects/${projectId}/stories/${encodeURIComponent(storyKey)}`, {
    match: (ev) => ev.scope === 'project' && ev.project === projectId && (!ev.story || ev.story === storyKey),
  });
  const agent = useAgent(projectId, storyKey);
  const [run, setRun] = useRun(projectId, storyKey, story.data?.run);
  // On smaller screens the assistant floats over the page, so it starts closed there.
  const [chatOpen, setChatOpenRaw] = useState(() => {
    if (window.matchMedia?.('(max-width: 1200px)').matches) return false;
    try { return localStorage.getItem('qa.chatOpen') !== '0'; } catch { return true; }
  });
  const setChatOpen = (v) => { setChatOpenRaw(v); try { localStorage.setItem('qa.chatOpen', v ? '1' : '0'); } catch { /* ignore */ } };
  const s = story.data;
  const runLive = run && run.state !== 'done';
  const needsYou = runLive ? run.gates.filter((g) => g.status === 'pending').length : 0;
  if (story.error && !s) return <Card className="card-pad"><Empty icon={FileText} title="Story not found" text={story.error} action={<Button onClick={() => go(href.project(projectId))}>Back to project</Button>} /></Card>;
  if (!s) return <div style={{ display: 'grid', gap: 16 }}><Skeleton h={70} /><Skeleton h={80} r={14} /><Skeleton h={300} r={18} /></div>;

  const active = tab || defaultTab(s.stage);
  const cases = (s.design.cases || []).filter((c) => c.id && !String(c.id).startsWith('<'));
  const bugCount = (s.bugsMd.replace(/<!--[\s\S]*?-->/g, '').match(/^## /gm) || []).length;
  const tabs = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'intake', label: 'Intake', icon: Inbox, count: s.inputs.length },
    { id: 'design', label: 'Test design', icon: ListChecks, count: cases.length ? `${cases.filter((c) => c.approved).length}/${cases.length}` : undefined },
    { id: 'run', label: runLive ? (needsYou ? 'Run · needs you' : 'Run · live') : 'Run', icon: PlayCircle, count: s.runs.length || undefined },
    { id: 'bugs', label: 'Bugs', icon: Bug, count: bugCount || undefined },
  ];

  return (
    <div className={`story-layout ${chatOpen ? '' : 'chat-closed'}`}>
      <div className="story-main">
        <div className="page-head" style={{ marginBottom: 16 }}>
          <div>
            <div className="row-gap"><span className="key" style={{ fontSize: 14 }}>{s.key}</span><StageBadge stage={s.stage} /><StoryPlatforms projectId={projectId} s={s} /><StorySprint projectId={projectId} s={s} /></div>
            <h1 style={{ marginTop: 8 }}>{s.title || 'Untitled story'}</h1>
          </div>
        </div>
        <MiniPipeline stage={s.stage} />
        {s.lock && !(runLive && active === 'run') && <div style={{ margin: '12px 0' }}><Callout icon={Lock} warn>Being executed by <b>{s.lock.by}</b> via {s.lock.via === 'app' ? 'the app' : 'VS Code'} since {timeAgo(s.lock.since)}.</Callout></div>}
        {s.wording?.length > 0 && <div style={{ margin: '12px 0' }}><Callout icon={AlertTriangle} warn><b>Wording check:</b> {s.wording.join('; ')}. Reword before sharing anything from this story.</Callout></div>}
        <div style={{ height: 14 }} />
        <Tabs tabs={tabs} value={active} onChange={(t) => go(href.story(projectId, s.key, t))} />
        <AnimatePresence mode="wait">
          <motion.div key={active} {...fadeUp}>
            {active === 'overview' && <Overview projectId={projectId} s={s} cases={cases} />}
            {active === 'intake' && <IntakeTab projectId={projectId} s={s} agent={agent} />}
            {active === 'design' && <DesignTab projectId={projectId} s={s} agent={agent} />}
            {active === 'run' && <RunTab projectId={projectId} s={s} run={run} setRun={setRun} />}
            {active === 'bugs' && <BugsTab projectId={projectId} s={s} agent={agent} />}
          </motion.div>
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {!chatOpen && (
          <motion.button key="fab" className="chat-fab" onClick={() => setChatOpen(true)} title="Open the assistant"
            initial={{ opacity: 0, scale: 0.8, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.25, ease } }} exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.12 } }}
            whileHover={{ y: -2 }} whileTap={{ scale: 0.96 }}>
            <Sparkles size={16} /> Assistant{agent.live.busy && <span className="dot" />}
          </motion.button>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {chatOpen && (
          <motion.div className="story-chat" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0, transition: { duration: 0.3, ease } }} exit={{ opacity: 0, x: 24, transition: { duration: 0.15 } }}>
            <ChatPanel agent={agent} onCollapse={() => setChatOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MiniPipeline({ stage }) {
  const idx = STAGES.findIndex((x) => x.id === stage);
  return (
    <div className="mini-pipeline">
      {STAGES.map((st, i) => (
        <div key={st.id} className={`mp-step ${i < idx ? 'done' : ''} ${i === idx ? 'current' : ''}`}>
          <div className="mp-bar"><motion.span initial={{ width: 0 }} animate={{ width: i < idx ? '100%' : i === idx ? '45%' : 0 }} transition={{ duration: 0.6, ease, delay: 0.1 + i * 0.07 }} /></div>
          <span>{st.label}</span>
        </div>
      ))}
    </div>
  );
}

function Overview({ projectId, s, cases }) {
  const bugCount = (s.bugsMd.replace(/<!--[\s\S]*?-->/g, '').match(/^## /gm) || []).length;
  return (
    <div className="grid cols-2 max-2">
      <Card {...stagger(0)}>
        <div className="card-head"><Paperclip size={16} /><h3>Inputs</h3><span className="muted" style={{ fontSize: 12.5 }}>{s.inputs.length} file{s.inputs.length === 1 ? '' : 's'}</span>
          <div className="actions"><a className="btn sm" href={href.story(projectId, s.key, 'intake')}>Open intake</a></div></div>
        {s.inputs.length === 0 ? <div className="card-body muted">No Jira / Xray inputs yet.</div> : (
          <div className="list">
            {s.inputs.slice(0, 6).map((f) => (
              <a key={f.name} className="row clickable" href={fileUrl(projectId, 'stories', s.key, 'inputs', f.name)} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
                <FileText size={15} /><span className="grow title" style={{ fontWeight: 600 }}>{f.name}</span><span className="muted" style={{ fontSize: 12 }}>{Math.max(1, Math.round(f.size / 1024))} KB</span>
              </a>
            ))}
          </div>
        )}
      </Card>
      <Card {...stagger(1)}>
        <div className="card-head"><ListChecks size={16} /><h3>Test design</h3>
          <span className={`badge ${s.design.approved ? 'pass' : 'idle'}`}>{s.design.approved ? 'Approved' : `${cases.filter((c) => c.approved).length}/${cases.length} approved`}</span>
          <div className="actions"><a className="btn sm" href={href.story(projectId, s.key, 'design')}>Open design</a></div></div>
        {cases.length === 0 ? <div className="card-body muted">No test cases designed yet.</div> : (
          <div className="list">
            {cases.slice(0, 6).map((c) => (
              <div key={c.id} className="row">
                <span className="key">{c.id}</span><span className="grow title" style={{ fontWeight: 600 }}>{c.title}</span>
                <span className={`badge ${c.approved ? 'pass' : 'idle'}`}>{c.approved ? 'Approved' : 'Pending'}</span>
              </div>
            ))}
            {cases.length > 6 && <div className="row muted">+{cases.length - 6} more</div>}
          </div>
        )}
      </Card>
      <Card {...stagger(2)}>
        <div className="card-head"><PlayCircle size={16} /><h3>Runs</h3><span className="muted" style={{ fontSize: 12.5 }}>{s.runs.length}</span></div>
        {s.runs.length === 0 ? <div className="card-body muted">No runs yet. Start one from the Run tab.</div> : (
          <div className="list">
            {s.runs.map((r) => (
              <div key={r.name} className="row run-line">
                <span className="mono" style={{ fontWeight: 650 }}>{r.name}</span><span className="grow sub">{r.environment}</span>
                <ResultBar counts={r.counts} total={r.total} />
                {r.hasReport && <a className="btn sm" href={fileUrl(projectId, 'stories', s.key, 'runs', r.name, 'report.html')} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Report</a>}
                {r.hasReport && <DownloadMenu projectId={projectId} storyKey={s.key} run={r.name} variant="ghost" label="" />}
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card {...stagger(3)}>
        <div className="card-head"><Bug size={16} /><h3>Bugs</h3><span className="muted" style={{ fontSize: 12.5 }}>{bugCount} draft{bugCount === 1 ? '' : 's'}</span>
          <div className="actions"><a className="btn sm" href={href.story(projectId, s.key, 'bugs')}>Open bugs</a></div></div>
        <div className="card-body muted">{bugCount ? 'Jira-ready drafts, saved in bugs.md.' : 'No bug drafts.'} {s.updatedAt && <>· Story updated {timeAgo(s.updatedAt)}</>}</div>
      </Card>
    </div>
  );
}
