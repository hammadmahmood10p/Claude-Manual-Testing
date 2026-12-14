import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, ChevronDown, FileCode2, FileText, FolderArchive, Sheet, FileSpreadsheet } from 'lucide-react';
import { ease } from './ui.jsx';

const OPTIONS = [
  { format: 'html', icon: FileCode2, label: 'HTML report', sub: 'One file, screenshots and recordings inside' },
  { format: 'pdf', icon: FileText, label: 'PDF report', sub: 'For email or printing' },
  { format: 'zip', icon: FolderArchive, label: 'Full package (.zip)', sub: 'Report, PDF and all evidence files' },
];

// Xray import CSV for a story ({ key }) or a sprint ({ sprint }); see /api/projects/:id/xray.csv.
// counts (optional): { provided, designed } to show how many rows each choice has.
export const xrayItems = (projectId, query, counts) => {
  const url = (extra) => `/api/projects/${encodeURIComponent(projectId)}/xray.csv?${new URLSearchParams({ ...query, ...extra })}`;
  const n = (k) => (counts ? ` · ${counts[k]} case${counts[k] === 1 ? '' : 's'}` : '');
  const all = counts ? { all: counts.provided + counts.designed } : null;
  return [
    { href: url({}), icon: Sheet, label: 'All test cases', sub: `Provided, then designed${all ? ` · ${all.all} cases` : ''}` },
    ...(!counts || counts.provided ? [{ href: url({ only: 'provided' }), icon: Sheet, label: 'Provided cases only', sub: `The cases that came with the story${n('provided')}` }] : []),
    ...(!counts || counts.designed ? [{ href: url({ only: 'designed' }), icon: Sheet, label: 'Designed cases only', sub: `The cases written in test design${n('designed')}` }] : []),
    { href: url({ excel: '1' }), icon: FileSpreadsheet, label: 'All, for Excel', sub: 'Opens in Excel with quotes and dashes intact (use the others for Xray)' },
  ];
};

// Downloads a run's report for sharing (or, with `items`, any list of { href, icon, label, sub }).
// The server names the file.
export default function DownloadMenu({ projectId, storyKey, run, items, size = 'sm', variant = '', label = 'Download', title = 'Download the report to share it', disabled }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const ref = useRef(null);
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    setUp(!!r && r.bottom + 230 > window.innerHeight); // open upwards near the bottom of the screen
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const url = (f) => `/api/projects/${encodeURIComponent(projectId)}/stories/${encodeURIComponent(storyKey)}/runs/${encodeURIComponent(run)}/download?format=${f}`;
  return (
    <span className="dl-menu" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={`btn ${size} ${variant}`} onClick={toggle} aria-expanded={open} title={title} disabled={disabled}>
        <Download size={size === 'sm' ? 14 : 16} /> {label} <ChevronDown size={13} className={`dl-chev ${open ? 'up' : ''}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className={`dl-pop ${up ? 'up' : ''}`} role="menu" initial={{ opacity: 0, y: up ? 6 : -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.16, ease } }} exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}>
            {(items || OPTIONS.map((o) => ({ ...o, href: url(o.format) }))).map((o) => (
              <a key={o.href} role="menuitem" className="dl-item" href={o.href} download onClick={() => setOpen(false)}>
                <span className="dl-ic"><o.icon size={16} /></span>
                <span><b>{o.label}</b><small>{o.sub}</small></span>
              </a>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}
