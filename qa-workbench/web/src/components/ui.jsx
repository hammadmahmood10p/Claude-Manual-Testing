import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, X, AlertTriangle, ChevronDown } from 'lucide-react';

// ---- Motion presets: short, eased, never bouncy enough to feel playful ----
export const ease = [0.22, 1, 0.36, 1];
export const fadeUp = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.32, ease } },
  exit: { opacity: 0, y: -6, transition: { duration: 0.16 } },
};
export const stagger = (i, step = 0.045) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.36, ease, delay: Math.min(i, 10) * step } },
});

export const Button = ({ variant, size, icon: Icon, children, className = '', ...rest }) => (
  <button className={`btn ${variant || ''} ${size || ''} ${!children ? 'icon-btn' : ''} ${className}`} {...rest}>
    {Icon && <Icon size={size === 'sm' ? 15 : 16} strokeWidth={2.2} />}
    {children}
  </button>
);

export const Card = ({ className = '', children, ...rest }) => (
  <motion.div className={`card ${className}`} {...rest}>{children}</motion.div>
);

// ---- Hover tooltip: rich content in a portal, placed under (or above) the hovered element ----
// Usage: const [tip, tipLayer] = useTip(); <div {...tip(content)} /> … {tipLayer}
export function useTip({ delay = 380 } = {}) {
  const [shown, setShown] = useState(null);
  const timer = useRef();
  const showing = useRef(false);
  useEffect(() => {
    if (!shown) return undefined;
    const hide = () => { showing.current = false; setShown(null); };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => { window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide); };
  }, [shown]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const bind = (content, id) => ({
    onMouseEnter: (e) => {
      const el = e.currentTarget;
      clearTimeout(timer.current);
      // Moving from one row to the next while a tip is open switches at once.
      timer.current = setTimeout(() => { showing.current = true; setShown({ id, content, rect: el.getBoundingClientRect() }); }, showing.current ? 0 : delay);
    },
    onMouseLeave: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => { showing.current = false; setShown(null); }, 90);
    },
  });
  const layer = createPortal(<AnimatePresence>{shown && <TipBox key={shown.id ?? 'tip'} {...shown} />}</AnimatePresence>, document.body);
  return [bind, layer];
}

function TipBox({ content, rect }) {
  const W = Math.min(440, window.innerWidth - 24);
  const below = window.innerHeight - rect.bottom > 190 || rect.top < 190;
  const left = Math.max(12, Math.min(rect.left + 18, window.innerWidth - W - 12));
  const arrow = Math.max(16, Math.min(rect.left + 46 - left, W - 24));
  const pos = below ? { top: rect.bottom + 8 } : { bottom: window.innerHeight - rect.top + 8 };
  return (
    <motion.div
      className={`tip ${below ? 'below' : 'above'}`}
      role="tooltip"
      style={{ ...pos, left, maxWidth: W, '--arrow': `${arrow}px` }}
      initial={{ opacity: 0, y: below ? -6 : 6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.2, ease } }}
      exit={{ opacity: 0, y: below ? -4 : 4, scale: 0.98, transition: { duration: 0.12 } }}
    >
      {content}
    </motion.div>
  );
}

// Tooltip body for a test case: key, type, the complete title and where it runs.
const TYPE_CLS = { Positive: 'pass', Negative: 'fail', Edge: 'blocked' };
export const CaseTip = ({ c, id, result, note }) => {
  const type = c?.type;
  const title = String(c?.title || '').replace(new RegExp(`^${type}:\\s*`), '');
  const where = [c?.platform, c?.portal, c?.role].filter(Boolean);
  return (
    <>
      <div className="tip-head">
        <span className="key">{c?.id || id}</span>
        {type && <span className={`badge ${TYPE_CLS[type] || 'idle'}`}>{type}</span>}
        {result && <span className={`badge ${{ Passed: 'pass', Failed: 'fail', Blocked: 'blocked' }[result] || 'idle'}`}>{result}</span>}
        {c?.video && <span className="badge outline">Video</span>}
      </div>
      <div className="tip-title">{title || 'Case not found in the test design'}</div>
      {note && note !== c?.title && <div className="tip-note">{note}</div>}
      {where.length > 0 && <div className="tip-meta">{where.map((w) => <span key={w}>{w}</span>)}</div>}
    </>
  );
};

// Long content shown as a preview with a fade and "Show more", instead of a scrollbar inside the page.
export function Clamp({ max = 520, more = 'Show more', less = 'Show less', className = '', children }) {
  const inner = useRef(null);
  const [full, setFull] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = inner.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setFull(el.scrollHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const long = full > max + 40;
  return (
    <div className={`clamp ${long && !open ? 'clamped' : ''} ${className}`}>
      <motion.div className="clamp-body" initial={false} animate={{ height: long && !open ? max : 'auto' }} transition={{ duration: 0.35, ease }}>
        <div ref={inner}>{children}</div>
      </motion.div>
      {long && (
        <button className="clamp-toggle" onClick={() => setOpen((v) => !v)}>
          {open ? less : more}
          <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.25, ease }} style={{ display: 'grid' }}><ChevronDown size={14} strokeWidth={2.4} /></motion.span>
        </button>
      )}
    </div>
  );
}

export const STAGE_META = {
  intake: { label: 'Intake', cls: 'idle' },
  design: { label: 'Design', cls: 'accent' },
  ready: { label: 'Ready', cls: 'blocked' },
  running: { label: 'Running', cls: 'pass' },
  done: { label: 'Done', cls: 'pass' },
};
export const StageBadge = ({ stage }) => {
  const m = STAGE_META[stage] || STAGE_META.intake;
  return <span className={`badge ${m.cls}`}><span className="dot" />{m.label}</span>;
};

export const ResultBar = ({ counts, total }) => {
  if (!total) return <span className="muted" style={{ fontSize: 12 }}>No runs yet</span>;
  const seg = [['Passed', 'var(--pass)'], ['Failed', 'var(--fail)'], ['Blocked', 'var(--blocked)'], ['Not Executed', 'var(--idle)']];
  return (
    <div className="result-bar" title={seg.map(([k]) => `${k}: ${counts[k]}`).join(' · ')}>
      {seg.map(([k, c]) => counts[k] ? (
        <motion.span key={k} style={{ background: c }} initial={{ width: 0 }} animate={{ width: `${(counts[k] / total) * 100}%` }} transition={{ duration: 0.6, ease }} />
      ) : null)}
    </div>
  );
};

export const Tabs = ({ tabs, value, onChange }) => {
  const id = useId();
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.icon && <t.icon size={15} />}
          {t.label}
          {t.count !== undefined && <span className="count">{t.count}</span>}
          {value === t.id && <motion.span layoutId={`tab-${id}`} className="underline" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
        </button>
      ))}
    </div>
  );
};

export const Segmented = ({ options, value, onChange }) => {
  const id = useId();
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.value} type="button" className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)} title={o.title}>
          {value === o.value && <motion.span layoutId={`seg-${id}`} className="seg-bg" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          {o.icon && <o.icon size={14} />}
          {o.label && <span>{o.label}</span>}
        </button>
      ))}
    </div>
  );
};

export const Field = ({ label, hint, error, children, className = '' }) => (
  <div className={`field ${className}`}>
    {label && <label>{label}</label>}
    {children}
    {error ? <span className="error-text">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
  </div>
);

export const ChipInput = ({ values, onChange, placeholder }) => {
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim();
    if (v && !values.includes(v)) onChange([...values, v]);
    setText('');
  };
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <input className="input" value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} onBlur={add} />
      {values.length > 0 && (
        <div className="chips">
          <AnimatePresence initial={false}>
            {values.map((v) => (
              <motion.span key={v} className="chip" layout initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} transition={{ duration: 0.18 }}>
                {v}
                <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><X size={12} /></button>
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};

export const Modal = ({ open, onClose, title, subtitle, children, footer, wide, top }) => {
  useEffect(() => {
    if (!open) return;
    const on = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
          <motion.div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true"
            initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}>
            <div className="modal-head">
              <div style={{ flex: 1 }}>
                <h2>{title}</h2>
                {subtitle && <p>{subtitle}</p>}
              </div>
              <Button variant="ghost" size="sm" icon={X} onClick={onClose} aria-label="Close" />
            </div>
            {top}
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export const Empty = ({ icon: Icon, title, text, action }) => (
  <motion.div className="empty" {...fadeUp}>
    <motion.div className="art" initial={{ scale: 0.8, rotate: -6 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}>
      <Icon size={28} />
    </motion.div>
    <h3>{title}</h3>
    {text && <p>{text}</p>}
    {action}
  </motion.div>
);

export const Skeleton = ({ h = 16, w = '100%', r, style }) => <div className="skeleton" style={{ height: h, width: w, borderRadius: r, ...style }} />;

export const Callout = ({ icon: Icon = AlertTriangle, warn, children }) => (
  <div className={`callout ${warn ? 'warn' : ''}`}><Icon size={18} /><div>{children}</div></div>
);

// ---- Toasts ----
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((text, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setItems((l) => [...l, { id, text, kind }]);
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), kind === 'err' ? 6000 : kind === 'attn' ? 9000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} className={`toast ${t.kind}`} layout initial={{ opacity: 0, x: 40, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 40 }} transition={{ type: 'spring', stiffness: 400, damping: 32 }}>
              <span className="ic">{t.kind === 'err' ? <X size={13} /> : t.kind === 'attn' ? <AlertTriangle size={13} /> : <Check size={13} />}</span>
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export const timeAgo = (iso) => {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

// Project avatar colors: warm, earthy, no blue/purple/pink.
export const PROJECT_COLORS = ['#c2571f', '#b5462e', '#a87512', '#4d7f3a', '#3f7d4f', '#7a5c3e', '#9a6b1f', '#5e6b2e'];
export const projectColor = (p) => p.accent || PROJECT_COLORS[[...p.id].reduce((a, c) => a + c.charCodeAt(0), 0) % PROJECT_COLORS.length];
