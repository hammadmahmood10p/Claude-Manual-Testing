import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { UploadCloud, FileText, FileImage, File as FileIcon, X, Wand2, ClipboardPaste, Pencil, Eye, Save, HelpCircle, ArrowRight, Plus, Check, Send, Paperclip } from 'lucide-react';
import { api, fileUrl } from '../lib/api.js';
import { href, go } from '../lib/router.js';
import Markdown, { sectionItems } from '../components/Markdown.jsx';
import { Button, Card, Segmented, Clamp, useToast, stagger, ease } from '../components/ui.jsx';
import { pastedMarkdown } from '../lib/htmlToMarkdown.js';
import PrototypeCard from './PrototypeCard.jsx';

const ACCEPT = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.html,.htm,.txt,.md,.csv';
const withoutSection = (md, title) => String(md || '').replace(new RegExp(`^##\\s+${title}\\s*\\n[\\s\\S]*?(?=^##\\s|(?![\\s\\S]))`, 'mi'), '');
const isImage = (n) => /\.(png|jpe?g|webp|gif)$/i.test(n);

export default function IntakeTab({ projectId, s, agent }) {
  const base = `/projects/${projectId}/stories/${encodeURIComponent(s.key)}`;
  const toast = useToast();
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState([]);
  const [pasteText, setPasteText] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [pasteView, setPasteView] = useState('write');
  const fileRef = useRef(null);
  const busy = agent.live.busy;

  const upload = async (files) => {
    for (const f of files) {
      setUploading((u) => [...u, f.name]);
      try {
        const res = await fetch(`/api${base}/inputs/${encodeURIComponent(f.name)}`, { method: 'PUT', headers: { 'x-qa-workbench': '1', 'content-type': f.type || 'application/octet-stream' }, body: f });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Upload failed');
      } catch (e) { toast(`${f.name}: ${e.message}`, 'err'); }
      setUploading((u) => u.filter((n) => n !== f.name));
    }
  };

  // Ctrl+V a screenshot anywhere on this tab (outside text fields).
  useEffect(() => {
    const onPaste = (e) => {
      if (e.target.closest?.('textarea, input')) return;
      const imgs = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean);
      if (!imgs.length) {
        // Copied story text: open the paste box with it, formatting kept.
        const text = pastedMarkdown(e) || e.clipboardData?.getData('text/plain') || '';
        if (!text.trim()) return;
        e.preventDefault();
        setPasteText((t) => (t ? `${t}\n\n${text}` : text));
        setPasteView('write');
        setShowPaste(true);
        return;
      }
      e.preventDefault();
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      upload(imgs.map((f, i) => new File([f], `screenshot-${stamp}${i ? `-${i + 1}` : ''}.png`, { type: f.type })));
      toast('Screenshot added');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const addText = async () => {
    try { await api(`${base}/inputs-text`, { method: 'POST', body: { text: pasteText } }); setPasteText(''); setShowPaste(false); toast('Text added as an input'); } catch (e) { toast(e.message, 'err'); }
  };
  const remove = async (name) => {
    if (!window.confirm(`Remove ${name} from this story's inputs?`)) return;
    try { await api(`${base}/inputs/${encodeURIComponent(name)}`, { method: 'DELETE' }); } catch (e) { toast(e.message, 'err'); }
  };

  // Extracted once the Requirements section has real content (any layout: headings, lists, tables).
  const reqSection = (s.storyMd.replace(/<!--[\s\S]*?-->/g, '').match(/^##\s+Requirements[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m) || [])[1] || '';
  const extracted = reqSection.trim().length > 0 && !/<extracted from the inputs>/.test(reqSection);
  const questions = sectionItems(s.storyMd, 'Open questions');

  const proceed = async () => {
    try {
      if (s.stage === 'intake') await api(`${base}/stage`, { method: 'POST', body: { stage: 'design' } });
      if (!s.design.cases?.some((c) => c.id && !String(c.id).startsWith('<'))) await agent.send({ action: 'design' });
      go(href.story(projectId, s.key, 'design'));
    } catch (e) { toast(e.message, 'err'); }
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <Card {...stagger(0)}>
        <div className="card-head">
          <h3>1 · Add the Jira story and Xray test cases</h3>
          <span className="muted" style={{ fontSize: 12.5 }}>Screenshots, PDF exports or pasted text</span>
          <div className="actions"><Button size="sm" icon={ClipboardPaste} onClick={() => setShowPaste((v) => !v)}>Paste text</Button></div>
        </div>
        <div className="card-body" style={{ display: 'grid', gap: 14 }}>
          <motion.div className={`dropzone ${drag ? 'over' : ''}`} animate={{ scale: drag ? 1.01 : 1 }} transition={{ duration: 0.15 }}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); upload([...e.dataTransfer.files]); }}
            onClick={() => fileRef.current?.click()}>
            <motion.span className="dz-icon" animate={drag ? { y: -4 } : { y: 0 }}><UploadCloud size={26} /></motion.span>
            <b>{drag ? 'Drop to add' : 'Drag files here or click to browse'}</b>
            <span className="muted">or press <span className="kbd">Ctrl V</span> to paste a screenshot or copied story text · PNG, JPG, PDF, HTML, TXT, MD, CSV</span>
            <input ref={fileRef} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { upload([...e.target.files]); e.target.value = ''; }} />
          </motion.div>

          <AnimatePresence>
            {showPaste && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
                <div style={{ display: 'grid', gap: 8 }}>
                  {pasteView === 'write' ? (
                    <textarea className="textarea paste-area" autoFocus value={pasteText} onChange={(e) => setPasteText(e.target.value)}
                      onPaste={(e) => {
                        const md = pastedMarkdown(e);
                        if (!md) return; // plain text pastes as it is
                        e.preventDefault();
                        const el = e.currentTarget;
                        const { selectionStart: a, selectionEnd: b } = el;
                        const next = pasteText.slice(0, a) + md + pasteText.slice(b);
                        setPasteText(next);
                        requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + md.length; });
                      }}
                      placeholder="Paste the story description, acceptance criteria or Xray test list… Headings, lists, tables and bold text are kept." />
                  ) : (
                    <div className="paste-preview">{pasteText.trim() ? <Markdown text={pasteText} /> : <span className="muted">Nothing pasted yet.</span>}</div>
                  )}
                  <div className="row-gap">
                    <Segmented value={pasteView} onChange={setPasteView} options={[{ value: 'write', label: 'Text' }, { value: 'preview', label: 'Preview' }]} />
                    <span className="spacer" /><Button onClick={() => setShowPaste(false)}>Cancel</Button><Button variant="primary" icon={Plus} disabled={!pasteText.trim()} onClick={addText}>Add as input</Button></div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {(s.inputs.length > 0 || uploading.length > 0) && (
            <div className="inputs-grid">
              <AnimatePresence initial={false}>
                {s.inputs.map((f) => (
                  <motion.div key={f.name} className="input-card" layout initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.22, ease }}>
                    <a href={fileUrl(projectId, 'stories', s.key, 'inputs', f.name)} target="_blank" rel="noreferrer" className="thumb">
                      {isImage(f.name) ? <img src={fileUrl(projectId, 'stories', s.key, 'inputs', f.name)} alt={f.name} loading="lazy" />
                        : /\.pdf$/i.test(f.name) ? <FileIcon size={28} /> : <FileText size={28} />}
                    </a>
                    <div className="meta"><span title={f.name}>{f.name}</span><small>{Math.max(1, Math.round(f.size / 1024))} KB</small></div>
                    <button className="remove" onClick={() => remove(f.name)} aria-label={`Remove ${f.name}`}><X size={13} /></button>
                  </motion.div>
                ))}
                {uploading.map((n) => (
                  <motion.div key={`up-${n}`} className="input-card uploading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <div className="thumb"><FileImage size={26} /></div>
                    <div className="meta"><span>{n}</span><small>Uploading…</small></div>
                    <motion.span className="upload-bar" initial={{ width: '10%' }} animate={{ width: '90%' }} transition={{ duration: 2.5, ease }} />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}

          <div className="row-gap">
            <span className="muted" style={{ fontSize: 12.5 }}>{s.inputs.length} input{s.inputs.length === 1 ? '' : 's'} saved in <code>stories/{s.key}/inputs/</code></span>
            <span className="spacer" />
            <Button variant={extracted ? undefined : 'primary'} icon={Wand2} disabled={!s.inputs.length || busy} onClick={() => agent.send({ action: 'extract' })}>
              {busy && agent.live.label.startsWith('Extract') ? 'Extracting…' : extracted ? 'Extract again' : 'Extract requirements'}
            </Button>
          </div>
        </div>
      </Card>

      <StoryEditor projectId={projectId} s={s} extracted={extracted} {...stagger(1)} />

      <PrototypeCard projectId={projectId} s={s} extracted={extracted} {...stagger(2)} />

      {extracted && (
        <motion.div className="card next-step" {...stagger(3)}>
          <span className="next-icon"><ArrowRight size={20} /></span>
          <div>
            <b>Intake looks right?</b>
            <div className="muted" style={{ fontSize: 13 }}>{questions.length ? `${questions.length} open question${questions.length === 1 ? '' : 's'} below: answer the ones you can and submit, or continue and refine later.` : 'Next, the one-liners are expanded into full test cases for you to review and approve.'}</div>
          </div>
          <span className="spacer" />
          <Button variant="primary" icon={ArrowRight} disabled={busy} onClick={proceed}>Confirm intake &amp; design test cases</Button>
        </motion.div>
      )}

      {extracted && questions.length > 0 && <OpenQuestions projectId={projectId} storyKey={s.key} questions={questions} agent={agent} {...stagger(4)} />}
    </div>
  );
}

// Open questions: answer any of them in place (text and/or attached files), then send all the answers in
// one go. Drafts are kept per story in this browser (keyed by the question text) until they are sent;
// attached files are saved to the story's inputs/ straight away.
const ANSWER_ACCEPT = '.html,.htm,.pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.csv';
const answerOf = (v) => (typeof v === 'string' ? { text: v, files: [] } : { text: v?.text || '', files: v?.files || [] });
const hasAnswer = (v) => { const a = answerOf(v); return !!a.text.trim() || a.files.length > 0; };

function OpenQuestions({ projectId, storyKey, questions, agent, ...motionProps }) {
  const toast = useToast();
  const base = `/projects/${projectId}/stories/${encodeURIComponent(storyKey)}`;
  const store = `qa.answers.${storyKey}`;
  const [answers, setAnswersRaw] = useState(() => { try { return JSON.parse(localStorage.getItem(store) || '{}'); } catch { return {}; } });
  const [open, setOpen] = useState(() => new Set(Object.keys(answers)));
  const [uploading, setUploading] = useState({});
  const saveAnswers = (next) => { try { localStorage.setItem(store, JSON.stringify(next)); } catch { /* ignore */ } return next; };
  const patch = (q, p) => setAnswersRaw((all) => saveAnswers({ ...all, [q]: { ...answerOf(all[q]), ...p(answerOf(all[q])) } }));
  const answered = questions.filter((q) => hasAnswer(answers[q]));
  const toggle = (q) => setOpen((o) => { const n = new Set(o); n.has(q) ? n.delete(q) : n.add(q); return n; });

  const attach = async (q, files) => {
    for (const f of files) {
      setUploading((u) => ({ ...u, [q]: (u[q] || 0) + 1 }));
      try {
        const res = await fetch(`/api${base}/inputs/${encodeURIComponent(f.name)}`, { method: 'PUT', headers: { 'x-qa-workbench': '1', 'content-type': f.type || 'application/octet-stream' }, body: f });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        patch(q, (a) => ({ files: [...a.files, data.name] }));
      } catch (e) { toast(`${f.name}: ${e.message}`, 'err'); }
      setUploading((u) => ({ ...u, [q]: (u[q] || 1) - 1 }));
    }
  };
  const detach = async (q, name) => {
    patch(q, (a) => ({ files: a.files.filter((x) => x !== name) }));
    try { await api(`${base}/inputs/${encodeURIComponent(name)}`, { method: 'DELETE' }); } catch { /* already gone */ }
  };
  const pasteShot = (q, e) => {
    const imgs = [...(e.clipboardData?.items || [])].filter((i) => i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean);
    if (!imgs.length) return;
    e.preventDefault();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    attach(q, imgs.map((f, i) => new File([f], `answer-screenshot-${stamp}${i ? `-${i + 1}` : ''}.png`, { type: f.type })));
  };

  const submit = async () => {
    const note = questions.map((q, i) => {
      if (!hasAnswer(answers[q])) return null;
      const a = answerOf(answers[q]);
      return [`Q${i + 1}: ${q.replace(/\*\*/g, '')}`, a.text.trim() && `Answer: ${a.text.trim()}`, a.files.length && `Attached (read these): ${a.files.map((n) => `inputs/${n}`).join(', ')}`].filter(Boolean).join('\n');
    }).filter(Boolean).join('\n\n');
    if (!note) return;
    const ok = await agent.send({ action: 'answers', note });
    if (ok === false) return;
    setAnswersRaw(saveAnswers({}));
    setOpen(new Set());
    toast(`${answered.length} answer${answered.length === 1 ? '' : 's'} sent. story.md is being updated.`);
  };

  return (
    <Card {...motionProps}>
      <div className="card-head"><HelpCircle size={16} /><h3>Open questions</h3><span className="badge outline">{questions.length}</span>
        <span className="muted" style={{ fontSize: 12.5 }}>Answer the ones you can; the rest can wait. Answers are sent together and update story.md.</span></div>
      <div className="card-body">
        <ul className="questions">
          {questions.map((q, i) => {
            const isOpen = open.has(q);
            const a = answerOf(answers[q]);
            const has = hasAnswer(answers[q]);
            return (
              <motion.li key={q} className={`${isOpen ? 'answering' : ''} ${has ? 'has-answer' : ''}`} {...stagger(i, 0.03)}>
                <span className="q-num">Q{i + 1}</span>
                <div className="q-main">
                  <Markdown text={q} />
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div className="q-answer" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1, transition: { duration: 0.22, ease } }} exit={{ height: 0, opacity: 0, transition: { duration: 0.15 } }}>
                        <textarea className="textarea" autoFocus={!has} rows={2} value={a.text} placeholder="Your answer… (you can also paste a screenshot here)"
                          onChange={(e) => { const text = e.target.value; patch(q, () => ({ text })); }}
                          onPaste={(e) => pasteShot(q, e)}
                          onKeyDown={(e) => { if (e.key === 'Escape' && !has) toggle(q); }} />
                        <div className="q-files">
                          <label className="q-attach" title="Attach an HTML prototype, PDF or screenshot">
                            <Paperclip size={14} /> Attach file
                            <input type="file" hidden multiple accept={ANSWER_ACCEPT} onChange={(e) => { attach(q, [...e.target.files]); e.target.value = ''; }} />
                          </label>
                          {a.files.map((n) => (
                            <span key={n} className="q-file">
                              <a href={fileUrl(projectId, 'stories', storyKey, 'inputs', n)} target="_blank" rel="noreferrer">{n}</a>
                              <button type="button" onClick={() => detach(q, n)} aria-label={`Remove ${n}`} title="Remove"><X size={12} /></button>
                            </span>
                          ))}
                          {uploading[q] > 0 && <span className="muted" style={{ fontSize: 12 }}>Uploading…</span>}
                          {!a.files.length && !uploading[q] && <span className="muted" style={{ fontSize: 12 }}>HTML, PDF or screenshots</span>}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {!isOpen && a.files.length > 0 && <span className="muted" style={{ fontSize: 12 }}><Paperclip size={11} /> {a.files.length} file{a.files.length === 1 ? '' : 's'} attached</span>}
                </div>
                <button className={`ask ${has ? 'done' : ''}`} onClick={() => toggle(q)}>
                  {has ? <><Check size={13} /> {isOpen ? 'Hide' : 'Answered'}</> : isOpen ? 'Cancel' : 'Answer'}
                </button>
              </motion.li>
            );
          })}
        </ul>
        <div className="q-foot">
          <span className="muted" style={{ fontSize: 12.5 }}>{answered.length ? `${answered.length} of ${questions.length} answered` : 'No answers yet'}{agent.live.busy && answered.length ? ' · they will be sent when the assistant is free' : ''}</span>
          <span className="spacer" />
          {answered.length > 0 && <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Clear all the answers you typed? Attached files stay in the story inputs.')) { setAnswersRaw(saveAnswers({})); setOpen(new Set()); } }}>Clear</Button>}
          <Button variant="primary" icon={Send} disabled={!answered.length} onClick={submit}>Submit answers{answered.length ? ` (${answered.length})` : ''}</Button>
        </div>
      </div>
    </Card>
  );
}

function StoryEditor({ projectId, s, extracted, ...motionProps }) {
  const base = `/projects/${projectId}/stories/${encodeURIComponent(s.key)}`;
  const [mode, setMode] = useState('preview');
  const [draft, setDraft] = useState(s.storyMd);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const dirty = draft !== s.storyMd;
  useEffect(() => { if (mode === 'preview') setDraft(s.storyMd); }, [s.storyMd, mode]);

  const save = async () => {
    setSaving(true);
    try { await api(`${base}/story-md`, { method: 'PUT', body: { content: draft } }); toast('story.md saved'); setMode('preview'); } catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };

  return (
    <Card {...motionProps}>
      <div className="card-head">
        <h3>2 · Review the extracted story</h3>
        {!extracted && <span className="badge idle">Not extracted yet</span>}
        <div className="actions">
          {mode === 'edit' && dirty && <Button size="sm" variant="primary" icon={Save} disabled={saving} onClick={save}>Save</Button>}
          <Segmented value={mode} onChange={(m) => { if (m === 'preview' && dirty && !window.confirm('Discard your unsaved edits?')) return; setMode(m); }}
            options={[{ value: 'preview', label: 'Preview', icon: Eye }, { value: 'edit', label: 'Edit', icon: Pencil }]} />
        </div>
      </div>
      <div className="card-body">
        <AnimatePresence mode="wait" initial={false}>
          {mode === 'preview' ? (
            <motion.div key="p" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              {/* Open questions have their own card below; Edit still shows the whole file. */}
              <Clamp max={560} more="Show the full story" less="Show less"><Markdown text={withoutSection(s.storyMd, 'Open questions')} className="story-md" /></Clamp>
            </motion.div>
          ) : (
            <motion.div key="e" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              <textarea className="textarea mono" style={{ minHeight: 420 }} value={draft} onChange={(e) => setDraft(e.target.value)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Card>
  );
}
