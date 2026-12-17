import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCheck, ChevronRight, Menu, X, ChevronLeft, FolderKanban, LayoutGrid, Moon, Monitor, Search, Sun, UserRound, FileText, Plus, BookMarked } from 'lucide-react';
import { useResource, useConnected, api } from '../lib/api.js';
import { href, go } from '../lib/router.js';
import { Segmented, projectColor } from './ui.jsx';

export function Sidebar({ route, projects, user, onNewProject, open, onClose, collapsed, onToggle }) {
  const connected = useConnected();
  const activeProject = route.project;
  // Small screens: the sidebar is a drawer; any link inside closes it.
  return (
    <>
    <AnimatePresence>{open && <motion.div className="nav-scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />}</AnimatePresence>
    <aside className={`sidebar ${open ? 'open' : ''}`} onClick={(e) => { if (e.target.closest('a, button.side-link')) onClose?.(); }}>
      <button className="icon-toggle nav-close" onClick={onClose} aria-label="Close menu"><X size={18} /></button>
      <div className="brand-row">
        <a className="brand" href={href.home()} style={{ color: 'inherit', textDecoration: 'none' }} title="QA Workbench">
          <motion.span className="brand-mark" whileHover={{ rotate: -8, scale: 1.05 }} transition={{ type: 'spring', stiffness: 400, damping: 15 }}>
            <CheckCheck size={17} strokeWidth={2.6} />
          </motion.span>
          <span className="side-text">QA Workbench</span>
        </a>
      </div>
      <SideLink to={href.home()} active={route.name === 'home'} icon={LayoutGrid} label="All projects" />
      <div className="side-label">Projects</div>
      {(projects || []).map((p) => (
        <SideLink key={p.id} to={href.project(p.id)} active={activeProject === p.id} label={p.name}
          lead={<><span className="side-dot" style={{ background: projectColor(p) }} /><span className="side-initial" style={{ background: projectColor(p) }}>{p.name.slice(0, 1).toUpperCase()}</span></>} count={p.storyCount || undefined} />
      ))}
      <button className="side-link" onClick={onNewProject} style={{ color: 'var(--muted)' }} title="New project">
        <Plus size={16} /> <span className="side-text">New project</span>
      </button>
      <div className="side-footer">
        <SideLink to={href.guide()} active={route.name === 'guides'} icon={BookMarked} label="Guides" />
        <SideLink to={href.profile()} active={route.name === 'profile'} icon={UserRound} label={user?.name || 'Your profile'} />
        <div className="row-gap side-status" title={connected ? 'Live: watching workspace files' : 'Reconnecting…'} style={{ padding: '6px 10px', fontSize: 12, color: 'var(--muted)' }}>
          {connected ? <span className="pulse-dot" /> : <span className="side-dot" style={{ background: 'var(--fail)' }} />}
          <span className="side-text">{connected ? 'Live: watching workspace files' : 'Reconnecting…'}</span>
        </div>
      </div>
    </aside>
    {/* Round handle on the menu's edge; follows the edge as the menu collapses or expands. */}
    <motion.button className="nav-handle" onClick={onToggle} whileHover={{ scale: 1.12 }} whileTap={{ scale: 0.9 }}
      title={collapsed ? 'Expand menu' : 'Collapse menu'} aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} aria-expanded={!collapsed}>
      <motion.span animate={{ rotate: collapsed ? 180 : 0 }} transition={{ type: 'spring', stiffness: 320, damping: 22 }} style={{ display: 'grid' }}>
        <ChevronLeft size={15} strokeWidth={2.6} />
      </motion.span>
    </motion.button>
    </>
  );
}

function SideLink({ to, active, icon: Icon, lead, label, count }) {
  return (
    <a className={`side-link ${active ? 'active' : ''}`} href={to} title={label}>
      {active && <motion.span layoutId="side-active" className="active-bg" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
      {Icon ? <Icon size={16} /> : lead}
      <span className="side-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      {count !== undefined && <span className="side-count">{count}</span>}
    </a>
  );
}

export function Topbar({ crumbs, theme, setTheme, onSearch, onMenu }) {
  return (
    <header className="topbar">
      <button className="icon-toggle nav-open" onClick={onMenu} aria-label="Open menu"><Menu size={19} /></button>
      <nav className="crumbs" aria-label="Breadcrumb">
        {crumbs.map((c, i) => (
          <span key={i} className="row-gap" style={{ gap: 6, minWidth: 0 }}>
            {i > 0 && <ChevronRight size={14} />}
            {c.to && i < crumbs.length - 1 ? <a href={c.to}>{c.label}</a> : <span className="current">{c.label}</span>}
          </span>
        ))}
      </nav>
      <div className="topbar-actions">
        <button className="search-trigger" onClick={onSearch}>
          <Search size={15} /> <span className="label-text">Jump to project or story…</span> <span className="kbd">Ctrl K</span>
        </button>
        <Segmented value={theme} onChange={setTheme} options={[
          { value: 'light', icon: Sun, title: 'Light' },
          { value: 'system', icon: Monitor, title: 'Match system' },
          { value: 'dark', icon: Moon, title: 'Dark' },
        ]} />
      </div>
    </header>
  );
}

export function CommandPalette({ open, onClose, projects, onNewProject }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [stories, setStories] = useState([]);
  useEffect(() => {
    if (!open) return;
    setQ(''); setSel(0);
    Promise.all((projects || []).map((p) => api(`/projects/${p.id}/stories`).then((s) => s.map((st) => ({ ...st, project: p })), () => [])))
      .then((all) => setStories(all.flat()));
  }, [open, projects]);

  const items = useMemo(() => {
    const needle = q.toLowerCase().trim();
    const has = (...s) => !needle || s.some((x) => String(x || '').toLowerCase().includes(needle));
    return [
      ...(projects || []).filter((p) => has(p.name, p.id)).map((p) => ({ group: 'Projects', icon: FolderKanban, label: p.name, sub: `${p.storyCount} stories`, to: href.project(p.id) })),
      ...stories.filter((s) => has(s.key, s.title, s.project.name)).slice(0, 30).map((s) => ({ group: 'Stories', icon: FileText, label: `${s.key}${s.title ? ` · ${s.title}` : ''}`, sub: s.project.name, to: href.story(s.project.id, s.key) })),
      ...[{ label: 'New project', icon: Plus, run: onNewProject }, { label: 'Your profile & setup', icon: UserRound, to: href.profile() }, { label: 'Setup guide', icon: BookMarked, to: href.guide('setup-guide') }, { label: 'How it works', icon: BookMarked, to: href.guide('how-it-works') }]
        .filter((a) => has(a.label)).map((a) => ({ ...a, group: 'Actions' })),
    ];
  }, [q, projects, stories, onNewProject]);

  const choose = (it) => { onClose(); if (it.run) it.run(); else go(it.to); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
    if (e.key === 'Enter' && items[sel]) choose(items[sel]);
    if (e.key === 'Escape') onClose();
  };

  let lastGroup = null;
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="overlay" style={{ placeItems: 'start center' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div className="palette" initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ type: 'spring', stiffness: 480, damping: 36 }}>
            <div className="palette-input">
              <Search size={18} />
              <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey} placeholder="Search projects, stories and actions…" />
              <span className="kbd">Esc</span>
            </div>
            <div className="palette-list">
              {items.length === 0 && <div className="muted" style={{ padding: 16 }}>Nothing matches “{q}”.</div>}
              {items.map((it, i) => {
                const header = it.group !== lastGroup ? <div className="palette-group">{it.group}</div> : null;
                lastGroup = it.group;
                return (
                  <div key={`${it.group}-${it.label}-${i}`}>
                    {header}
                    <div className={`palette-item ${i === sel ? 'on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => choose(it)}>
                      <it.icon size={16} /> <span>{it.label}</span> {it.sub && <span className="sub">{it.sub}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const useProjects = () => useResource('/projects', { match: (ev) => ev.scope === 'project' });
