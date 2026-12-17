import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Send, Square, Sparkles, ChevronDown, AlertTriangle, XCircle, Bot, Loader2 } from 'lucide-react';
import { api, useEvent } from '../lib/api.js';
import Markdown from './Markdown.jsx';
import { Clamp } from './ui.jsx';
import { Button, useToast, ease } from './ui.jsx';

// Live assistant state for one story: chat history + the turn in progress.
export function useAgent(projectId, storyKey) {
  const base = `/projects/${projectId}/stories/${encodeURIComponent(storyKey)}`;
  const [chat, setChat] = useState([]);
  const [live, setLive] = useState({ busy: false, label: '', activity: [], text: [], queued: 0 });
  const [draft, setDraft] = useState('');
  const [focusTick, setFocusTick] = useState(0);
  const toast = useToast();

  const loadChat = () => api(`${base}/chat`).then(setChat, () => {});
  useEffect(() => {
    loadChat();
    api(`${base}/agent`).then((a) => setLive((l) => ({ ...l, ...a, label: a.busy ? 'Working' : '' })), () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  useEvent('agent', (e) => {
    if (e.project !== projectId || e.story !== storyKey) return;
    if (e.kind === 'queued') loadChat();
    if (e.kind === 'start') setLive({ busy: true, label: e.label, activity: [], text: [], queued: 0 });
    if (e.kind === 'activity') setLive((l) => ({ ...l, activity: [...l.activity, e.text] }));
    if (e.kind === 'text') setLive((l) => ({ ...l, text: [...l.text, e.text] }));
    if (e.kind === 'done') { setLive({ busy: false, label: '', activity: [], text: [], queued: 0 }); loadChat(); }
  });

  const send = async (body) => {
    try { await api(`${base}/agent`, { method: 'POST', body }); return true; } catch (err) { toast(err.message, 'err'); return false; }
  };
  const stop = () => api(`${base}/agent/stop`, { method: 'POST', body: {} }).catch(() => {});
  const prefill = (t) => { setDraft(t); setFocusTick((n) => n + 1); };
  return { chat, live, send, stop, draft, setDraft, prefill, focusTick };
}

const SUGGESTIONS = ['What is still unclear in this story?', 'Which cases cover the negative paths?', 'Summarise the acceptance criteria'];

// The message box grows with its text (up to about half the screen); it never shrinks below a size the
// tester dragged it to, and goes back to its normal size after sending.
const grow = (el) => {
  if (!el) return;
  const max = Math.round(window.innerHeight * 0.45);
  if (el.scrollHeight > el.clientHeight) el.style.height = `${Math.min(el.scrollHeight + 2, max)}px`;
};

export default function ChatPanel({ agent, onCollapse }) {
  const { chat, live, send, stop, draft: text, setDraft: setText, focusTick } = agent;
  const listRef = useRef(null);
  const inputRef = useRef(null);
  useEffect(() => { if (focusTick) { const el = inputRef.current; el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); grow(el); } }, [focusTick]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [chat.length, live.activity.length, live.text.length]);

  const submit = async () => {
    const t = text.trim();
    if (!t) return;
    setText('');
    if (inputRef.current) inputRef.current.style.height = '';
    if (!(await send({ text: t }))) setText(t);
  };

  return (
    <aside className="chat">
      <div className="chat-head">
        <span className="chat-avatar"><Sparkles size={15} /></span>
        <div style={{ lineHeight: 1.25 }}>
          <b>Assistant</b>
          <div className="muted" style={{ fontSize: 12 }}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={live.busy ? 'b' : 'i'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }} style={{ display: 'inline-block' }}>
                {live.busy ? 'Working…' : 'Knows this story and project'}
              </motion.span>
            </AnimatePresence>
          </div>
        </div>
        <span className="spacer" />
        {live.busy && <Button size="sm" icon={Square} onClick={stop}>Stop</Button>}
        {onCollapse && <Button size="sm" variant="ghost" icon={ChevronDown} onClick={onCollapse} aria-label="Hide assistant" style={{ transform: 'rotate(-90deg)' }} />}
      </div>

      <div className="chat-list" ref={listRef}>
        {chat.length === 0 && !live.busy && (
          <motion.div className="chat-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <Bot size={22} />
            <p>Ask about the story, or use the buttons on the Intake and Test design tabs. Everything you agree here is saved to the story files.</p>
            <div className="chips" style={{ justifyContent: 'center' }}>
              {SUGGESTIONS.map((s) => <button key={s} className="chip suggestion" onClick={() => send({ text: s })}>{s}</button>)}
            </div>
          </motion.div>
        )}
        <AnimatePresence initial={false}>
          {chat.map((m) => <Message key={m.id} m={m} />)}
        </AnimatePresence>
        {live.busy && (
          <motion.div className="msg assistant live" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease }}>
            <div className="activity">
              <AnimatePresence initial={false}>
                {live.activity.map((a, i) => (
                  <motion.div key={i} className="act" initial={{ opacity: 0, x: -6 }} animate={{ opacity: i === live.activity.length - 1 ? 1 : 0.6, x: 0 }} transition={{ duration: 0.2 }}>
                    {i === live.activity.length - 1 ? <Loader2 size={12} className="spin" /> : <span className="act-dot" />} {a}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
            {live.text.length > 0 && <Markdown text={live.text.join('\n\n')} />}
            <div className="typing"><span /><span /><span /></div>
          </motion.div>
        )}
      </div>

      <div className="chat-input">
        <textarea ref={inputRef} rows={3} value={text} title="Drag the corner to make it taller" placeholder={live.busy ? 'Queue a message…' : 'Ask or instruct… (Enter to send)'}
          onChange={(e) => { setText(e.target.value); grow(e.target); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
        <motion.button className="send" whileTap={{ scale: 0.92 }} disabled={!text.trim()} onClick={submit} aria-label="Send"><Send size={16} /></motion.button>
      </div>
    </aside>
  );
}

function Message({ m }) {
  const [open, setOpen] = useState(false);
  if (m.role === 'user') {
    return (
      <motion.div className={`msg user ${m.action && m.action !== 'chat' ? `action ${m.action}` : ''}`} layout initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.22, ease }}>
        {m.action === 'answers' ? <Clamp max={200}><Sparkles size={13} /> {m.text}</Clamp> : <>{m.action && m.action !== 'chat' && <Sparkles size={13} />} {m.text}</>}
      </motion.div>
    );
  }
  return (
    <motion.div className="msg assistant" layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease }}>
      {m.activity?.length > 0 && (
        <button className="steps-toggle" onClick={() => setOpen((o) => !o)}>
          <motion.span animate={{ rotate: open ? 0 : -90 }} style={{ display: 'grid' }}><ChevronDown size={13} /></motion.span>
          {m.activity.length} step{m.activity.length === 1 ? '' : 's'}
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="activity" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
            {m.activity.map((a, i) => <div key={i} className="act"><span className="act-dot" /> {a}</div>)}
          </motion.div>
        )}
      </AnimatePresence>
      {m.error && <div className="msg-error"><XCircle size={14} /> {m.error}</div>}
      {m.text && <Markdown text={m.text} />}
      {m.warnings?.map((w, i) => <div key={i} className="msg-warn"><AlertTriangle size={13} /> {w}</div>)}
    </motion.div>
  );
}
