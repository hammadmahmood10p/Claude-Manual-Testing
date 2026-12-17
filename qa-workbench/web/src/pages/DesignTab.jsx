import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Check, Video, VideoOff, Trash2, Plus, Wand2, CheckCheck, MessageSquarePlus, ListChecks, Rocket, Loader2, CloudCheck, AlertTriangle, Inbox, Minus } from 'lucide-react';
import { api } from '../lib/api.js';
import { href, go } from '../lib/router.js';
import { Button, Card, Empty, Field, Segmented, useToast, stagger, ease, Callout } from '../components/ui.jsx';
import DownloadMenu, { xrayItems } from '../components/DownloadMenu.jsx';

const realCases = (design) => (design?.cases || []).filter((c) => c.id && !String(c.id).startsWith('<'));
const toLines = (arr) => (arr || []).join('\n');
const fromLines = (t) => String(t).split('\n');

// Case types: the title carries the type as its prefix ("Negative: Verify that ..."), as Xray shows it.
const TYPES = ['Positive', 'Negative', 'Edge'];
const PREFIX = /^\s*(positive|negative|edge)\s*:\s*/i;
const bareTitle = (t) => String(t || '').replace(PREFIX, '');
const withType = (type, t) => (type ? `${type}: ${bareTitle(t)}` : bareTitle(t));
// What would make a weak Xray row: a title that isn't a "Verify ..." sentence, or no requirement text.
const caseIssues = (c) => [
  ...(!/^Verify\b/.test(bareTitle(c.title).trim()) ? ['Title should start with “Verify”'] : []),
  ...(bareTitle(c.title).trim().split(/\s+/).length < 6 ? ['Title is too short to describe the scenario and result'] : []),
  ...(!String(c.requirement || '').trim() ? ['No requirement text (the Xray Description)'] : []),
];

export default function DesignTab({ projectId, s, agent }) {
  const base = `/projects/${projectId}/stories/${encodeURIComponent(s.key)}`;
  const platforms = s.platforms || [];
  const toast = useToast();
  const [cases, setCases] = useState(() => realCases(s.design));
  const [open, setOpen] = useState(() => new Set());
  const [saveState, setSaveState] = useState('saved');
  const dirtyRef = useRef(false);
  const lastEdit = useRef(0);
  const timer = useRef(null);
  const busy = agent.live.busy;
  const locked = busy || ['running', 'done'].includes(s.stage);

  // Take the file's version when it changes (assistant, VS Code), but never while the user is typing:
  // the server trims blank lines, which would otherwise jump the cursor mid-edit.
  useEffect(() => {
    if (dirtyRef.current || Date.now() - lastEdit.current < 4000) return;
    setCases(realCases(s.design));
  }, [s.design]);

  const persist = (next) => {
    setCases(next);
    dirtyRef.current = true;
    lastEdit.current = Date.now();
    setSaveState('pending');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaveState('saving');
      try { await api(`${base}/design`, { method: 'PUT', body: { cases: next.map(({ _new, ...c }) => c) } }); setSaveState('saved'); } catch (e) { setSaveState('error'); toast(e.message, 'err'); }
      dirtyRef.current = false;
    }, 600);
  };
  const update = (i, patch) => persist(cases.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const toggle = (id) => setOpen((o) => { const n = new Set(o); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const approved = cases.filter((c) => c.approved).length;
  const allApproved = cases.length > 0 && approved === cases.length;
  const [typeFilter, setTypeFilter] = useState('all');
  const byType = Object.fromEntries(TYPES.map((t) => [t, cases.filter((c) => c.type === t).length]));
  const untyped = cases.filter((c) => !TYPES.includes(c.type)).length;
  const needCheck = cases.filter((c) => caseIssues(c).length).length;
  const providedCount = cases.filter((c) => c.source === 'xray').length;

  const addCase = () => {
    let n = cases.length + 1;
    while (cases.some((c) => c.id === `${s.key}-TC${n}`)) n++;
    const id = `${s.key}-TC${n}`;
    const type = TYPES.includes(typeFilter) ? typeFilter : 'Positive';
    persist([...cases, { id, type, title: `${type}: Verify that `, requirement: '', source: 'added', platform: platforms.length > 1 ? '' : platforms[0] || '', portal: '', role: '', preconditions: [], steps: [], expected: '', video: false, approved: false }]);
    setOpen((o) => new Set(o).add(id));
  };
  const redesign = () => {
    if (cases.length && !window.confirm('Design the test cases again from story.md? The current cases (and their approvals) will be replaced.')) return;
    agent.send({ action: 'design' });
  };

  if (cases.length === 0) {
    return (
      <Card>
        <Empty icon={ListChecks} title={busy ? 'Designing test cases…' : 'No test cases yet'}
          text={busy ? 'Watch progress in the assistant panel. Cases appear here as soon as they are written.' : 'Write Positive, Negative and Edge cases from the requirements (Xray-ready titles and descriptions), then review and approve them here.'}
          action={!busy && <div className="row-gap" style={{ justifyContent: 'center' }}><Button variant="primary" icon={Wand2} onClick={() => agent.send({ action: 'design' })}>Design test cases</Button><Button icon={Plus} onClick={addCase}>Add one manually</Button></div>} />
      </Card>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Card className="design-head" {...stagger(0)}>
        <div className="approval-ring" style={{ '--p': cases.length ? approved / cases.length : 0 }}>
          <svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" className="track" /><motion.circle cx="18" cy="18" r="15.5" className="bar" initial={false} animate={{ pathLength: cases.length ? approved / cases.length : 0 }} transition={{ duration: 0.5, ease }} /></svg>
          <b>{approved}/{cases.length}</b>
        </div>
        <div>
          <h3 style={{ fontSize: 16 }}>{allApproved ? 'All cases approved' : `${cases.length - approved} case${cases.length - approved === 1 ? '' : 's'} waiting for your approval`}</h3>
          <div className="muted" style={{ fontSize: 12.5 }}>
            {TYPES.map((t) => `${byType[t]} ${t}`).join(' · ')}{untyped ? ` · ${untyped} without a type` : ''} · {cases.filter((c) => c.video).length} with video · edits save automatically
          </div>
        </div>
        <span className="spacer" />
        <SaveIndicator state={saveState} />
        <DownloadMenu items={xrayItems(projectId, { key: s.key }, { provided: providedCount, designed: cases.length - providedCount })} label="Xray CSV" title={`Download ${s.key}.csv to import into Xray`} />
        <Button icon={Wand2} disabled={locked} onClick={redesign}>Design again</Button>
        <Button icon={Plus} disabled={locked} onClick={addCase}>Add case</Button>
        {!allApproved && <Button variant="primary" icon={CheckCheck} disabled={locked} onClick={() => persist(cases.map((c) => ({ ...c, approved: true })))}>Approve all</Button>}
      </Card>

      <AnimatePresence>
        {allApproved && (
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <motion.div className="card next-step">
              <span className="next-icon"><Rocket size={20} /></span>
              <div><b>Ready for execution.</b><div className="muted" style={{ fontSize: 13 }}>All cases are approved. Pick the environment and start a run.</div></div>
              <span className="spacer" />
              <Button variant="primary" icon={Rocket} onClick={() => go(href.story(projectId, s.key, 'run'))}>Go to Run</Button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {busy && <Callout icon={Loader2}>The assistant is working on this story; editing is paused until it finishes.</Callout>}
      {needCheck > 0 && !busy && <Callout icon={AlertTriangle} warn>{needCheck} case{needCheck === 1 ? '' : 's'} would make a weak Xray row (marked <AlertTriangle size={13} style={{ verticalAlign: -2 }} />): open {needCheck === 1 ? 'it' : 'them'} to see why. The CSV still downloads.</Callout>}

      <div className="design-types">
        <Segmented value={typeFilter} onChange={setTypeFilter} options={[
          { value: 'all', label: `All ${cases.length}` },
          ...TYPES.map((t) => ({ value: t, label: `${t} ${byType[t]}` })),
        ]} />
      </div>

      {SECTIONS.map((sec) => {
        const members = cases.map((c, i) => ({ c, i })).filter(({ c }) => sec.match(c));
        if (!members.length) return null;
        const shown = members.filter(({ c }) => typeFilter === 'all' || c.type === typeFilter);
        const done = members.filter(({ c }) => c.approved).length;
        // Select / deselect acts on the cases on screen (all of the section, or the chosen type).
        const picked = shown.filter(({ c }) => c.approved).length;
        const every = shown.length > 0 && picked === shown.length;
        const setAll = (approved) => { const ids = new Set(shown.map(({ c }) => c.id)); persist(cases.map((c) => (ids.has(c.id) ? { ...c, approved } : c))); };
        const scope = typeFilter === 'all' ? '' : ` ${typeFilter}`;
        return (
          <section key={sec.id} className="case-section">
            <div className="case-section-head">
              <sec.icon size={16} />
              <h3>{sec.title}</h3>
              <span className="badge outline">{done}/{members.length} approved</span>
              <span className="muted" style={{ fontSize: 12.5 }}>{sec.sub}</span>
              <span className="spacer" />
              {shown.length > 0 && (
                <div className="sel-group" role="group" aria-label={`Select ${sec.title.toLowerCase()}`}>
                  <motion.button className={`approve ${every ? 'on' : picked ? 'some' : ''}`} whileTap={{ scale: 0.85 }} disabled={locked} onClick={() => setAll(!every)}
                    title={every ? `Deselect all${scope} ${sec.title.toLowerCase()}` : `Select all${scope} ${sec.title.toLowerCase()}`} aria-label={every ? 'Deselect all' : 'Select all'}>
                    <AnimatePresence mode="wait" initial={false}>
                      {(every || picked > 0) && <motion.span key={every ? 'all' : 'some'} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 600, damping: 30 }}>{every ? <Check size={14} strokeWidth={3} /> : <Minus size={14} strokeWidth={3} />}</motion.span>}
                    </AnimatePresence>
                  </motion.button>
                  <button className="sel-btn" disabled={locked || every} onClick={() => setAll(true)}>Select all{scope ? ` ${shown.length}${scope}` : ''}</button>
                  <span className="sel-sep" />
                  <button className="sel-btn" disabled={locked || !picked} onClick={() => setAll(false)}>Deselect all</button>
                </div>
              )}
            </div>
            {shown.length === 0 ? <div className="muted case-section-empty">No {typeFilter} cases here.</div> : (
              <div className="cases">
                {shown.map(({ c, i }, k) => (
                  <CaseCard key={c.id} c={c} i={k} platforms={platforms} open={open.has(c.id)} locked={locked} onToggle={() => toggle(c.id)}
                    onChange={(patch) => update(i, patch)}
                    onDelete={() => { if (window.confirm(`Delete ${c.id}?`)) persist(cases.filter((_, j) => j !== i)); }}
                    onRevise={(note) => agent.send({ action: 'revise', caseId: c.id, note })} />
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

// Provided cases came with the story (Xray or any other tool, source "xray"); designed ones were written
// in test design (story scenarios and added cases).
const SECTIONS = [
  { id: 'provided', title: 'Provided test cases', sub: 'Came with the story; titles kept as given', icon: Inbox, match: (c) => c.source === 'xray' },
  { id: 'designed', title: 'Designed test cases', sub: 'Written in test design from the requirements', icon: Wand2, match: (c) => c.source !== 'xray' },
];

function SaveIndicator({ state }) {
  const map = { saved: ['Saved', CloudCheck], pending: ['Editing…', null], saving: ['Saving…', Loader2], error: ['Not saved', null] };
  const [label, Icon] = map[state];
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span key={state} className={`save-ind ${state}`} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }} transition={{ duration: 0.15 }}>
        {Icon && <Icon size={14} className={state === 'saving' ? 'spin' : ''} />} {label}
      </motion.span>
    </AnimatePresence>
  );
}

function CaseCard({ c, i, platforms, open, locked, onToggle, onChange, onDelete, onRevise }) {
  const [revising, setRevising] = useState(false);
  const [note, setNote] = useState('');
  const issues = caseIssues(c);
  return (
    <motion.div className={`case ${c.approved ? 'approved' : ''} ${open ? 'open' : ''}`} layout="position" {...stagger(i, 0.035)}>
      <div className="case-row" onClick={onToggle}>
        <motion.button className={`approve ${c.approved ? 'on' : ''}`} whileTap={{ scale: 0.85 }} disabled={locked}
          onClick={(e) => { e.stopPropagation(); onChange({ approved: !c.approved }); }} aria-label={c.approved ? 'Unapprove' : 'Approve'} title={c.approved ? 'Approved: click to unapprove' : 'Approve this case'}>
          <AnimatePresence>{c.approved && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }} style={{ display: 'grid' }}><Check size={14} strokeWidth={3} /></motion.span>}</AnimatePresence>
        </motion.button>
        <span className="key">{c.id}</span>
        {TYPES.includes(c.type) && <span className={`type-badge ${c.type}`}>{c.type}</span>}
        <span className="case-title" title={c.title}>{bareTitle(c.title) || <span className="muted">Untitled case</span>}</span>
        {issues.length > 0 && <span className="case-warn" title={issues.join('\n')}><AlertTriangle size={15} /></span>}
        {c.source === 'story-scenario' && <span className="badge accent">Scenario</span>}
        {platforms.length > 1 && <span className={`badge ${c.platform ? 'outline' : 'blocked'}`} title={c.platform ? 'Platform' : 'No platform yet'}>{c.platform || 'Platform?'}</span>}
        <span className="case-meta">{[c.portal, c.role].filter(Boolean).join(' · ')}</span>
        <button className={`icon-toggle ${c.video ? 'on' : ''}`} disabled={locked} title={c.video ? 'Video will be recorded' : 'No video'} onClick={(e) => { e.stopPropagation(); onChange({ video: !c.video }); }}>
          {c.video ? <Video size={15} /> : <VideoOff size={15} />}
        </button>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }} style={{ display: 'grid', color: 'var(--muted)' }}><ChevronDown size={18} /></motion.span>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="case-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1, transition: { duration: 0.28, ease } }} exit={{ height: 0, opacity: 0, transition: { duration: 0.18 } }}>
            <div className="form-grid" style={{ padding: '4px 16px 16px' }}>
              <div className="field full">
                <label>Type</label>
                <div className="row-gap">
                  <Segmented value={c.type || ''} onChange={(type) => !locked && onChange({ type, title: withType(type, c.title) })}
                    options={TYPES.map((t) => ({ value: t, label: t }))} />
                  {issues.length > 0 && <span className="hint" style={{ color: 'var(--blocked)' }}>{issues.join(' · ')}</span>}
                </div>
              </div>
              <Field label="Title (Xray Summary)" className="full" hint="Verify that <who> <does what / when> <expected result>. Keep UI labels and quoted text exact.">
                <div className="title-prefix">
                  {c.type && <span>{c.type}:</span>}
                  <input className="input" disabled={locked} value={bareTitle(c.title)} placeholder="Verify that ..." onChange={(e) => onChange({ title: withType(c.type, e.target.value) })} />
                </div>
              </Field>
              <Field label="Requirement (Xray Description)" className="full" hint="The exact requirement or acceptance criterion this case covers, word for word from the story.">
                <textarea className="textarea" style={{ minHeight: 64 }} disabled={locked} value={c.requirement || ''} onChange={(e) => onChange({ requirement: e.target.value })} />
              </Field>
              {platforms.length > 1 && (
                <div className="field full">
                  <label>Platform</label>
                  <Segmented value={c.platform || ''} onChange={(platform) => !locked && onChange({ platform })} options={platforms.map((p) => ({ value: p, label: p }))} />
                </div>
              )}
              <Field label="Portal"><input className="input" disabled={locked} value={c.portal} onChange={(e) => onChange({ portal: e.target.value })} /></Field>
              <Field label="Role / user type"><input className="input" disabled={locked} value={c.role} onChange={(e) => onChange({ role: e.target.value })} /></Field>
              <Field label="Preconditions" hint="One per line"><textarea className="textarea" style={{ minHeight: 110 }} disabled={locked} value={toLines(c.preconditions)} onChange={(e) => onChange({ preconditions: fromLines(e.target.value) })} /></Field>
              <Field label="Expected result"><textarea className="textarea" style={{ minHeight: 110 }} disabled={locked} value={c.expected} onChange={(e) => onChange({ expected: e.target.value })} /></Field>
              <Field label="Steps" hint="One step per line" className="full"><textarea className="textarea steps-area" disabled={locked} value={toLines(c.steps)} onChange={(e) => onChange({ steps: fromLines(e.target.value) })} /></Field>
              <div className="full row-gap">
                <AnimatePresence mode="wait" initial={false}>
                  {revising ? (
                    <motion.form key="r" className="row-gap" style={{ flex: 1 }} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                      onSubmit={(e) => { e.preventDefault(); onRevise(note.trim()); setNote(''); setRevising(false); }}>
                      <input className="input" autoFocus style={{ flex: 1 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`What should change in ${c.id}? e.g. use a Flex worker, add a check for the toast`} />
                      <Button type="submit" variant="primary" size="sm" disabled={!note.trim()}>Ask</Button>
                      <Button type="button" size="sm" onClick={() => setRevising(false)}>Cancel</Button>
                    </motion.form>
                  ) : (
                    <motion.div key="b" className="row-gap" style={{ flex: 1 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <Button size="sm" icon={MessageSquarePlus} disabled={locked} onClick={() => setRevising(true)}>Ask for a revision</Button>
                      <span className="spacer" />
                      <Button size="sm" variant="ghost" className="danger" icon={Trash2} disabled={locked} onClick={onDelete}>Delete case</Button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
