import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { BookMarked, Printer, Rocket, Workflow, Code2, FileText, GitBranch } from 'lucide-react';
import { useResource } from '../lib/api.js';
import { href } from '../lib/router.js';
import { Button, Card, Empty, Skeleton, stagger, timeAgo } from '../components/ui.jsx';
import Markdown, { slugify } from '../components/Markdown.jsx';

const ICONS = { 'setup-guide': Rocket, 'how-it-works': Workflow, 'vscode-guide': Code2, 'git-setup-guide': GitBranch };

// The guides in docs/ (the same files open in VS Code), with flow diagrams and a table of contents.
export default function GuidesPage({ doc }) {
  const list = useResource('/docs');
  const id = doc || list.data?.[0]?.id;
  const page = useResource(id ? `/docs/${id}` : null);
  const toc = useMemo(() => (page.data?.text || '').replace(/```[\s\S]*?```/g, '').split('\n')
    .map((l) => l.match(/^(##|###)\s+(.*)$/)).filter(Boolean).map((m) => ({ level: m[1].length, label: m[2].replace(/[`*]/g, ''), id: slugify(m[2]) })), [page.data]);
  const [active, setActive] = useState(null);
  useEffect(() => {
    if (!toc.length) return;
    const els = toc.map((t) => document.getElementById(t.id)).filter(Boolean);
    const obs = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (vis) setActive(vis.target.id);
    }, { rootMargin: '0px 0px -70% 0px' });
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [toc]);

  return (
    <>
      <div className="page-head no-print">
        <div>
          <div className="eyebrow">Guides</div>
          <h1>Setup and how it works</h1>
          <p>The same files live in <code>docs/</code>, so they also open in VS Code.</p>
        </div>
        <div className="actions"><Button icon={Printer} onClick={() => window.print()} title="Print, or choose “Save as PDF” to share">Print / PDF</Button></div>
      </div>
      <div className="guides">
        <aside className="guides-nav no-print">
          {(list.data || []).map((d, i) => {
            const Icon = ICONS[d.id] || FileText;
            return (
              <motion.a key={d.id} href={href.guide(d.id)} className={`guide-link ${d.id === id ? 'on' : ''}`} {...stagger(i, 0.04)}>
                <span className="guide-ic"><Icon size={16} /></span>
                <span><b>{d.title}</b><small>{d.summary}</small></span>
              </motion.a>
            );
          })}
          {toc.length > 0 && (
            <nav className="guide-toc">
              <div className="side-label">On this page</div>
              {toc.map((t) => (
                <a key={t.id} href={`#${t.id}`} className={`toc-link l${t.level} ${active === t.id ? 'on' : ''}`}
                  onClick={(e) => { e.preventDefault(); document.getElementById(t.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{t.label}</a>
              ))}
            </nav>
          )}
        </aside>
        <Card className="guide-body" key={id}>
          {!page.data ? (page.error ? <Empty icon={BookMarked} title="Guide not found" text={page.error} /> : <div style={{ display: 'grid', gap: 12, padding: 24 }}><Skeleton h={34} /><Skeleton h={18} /><Skeleton h={18} /><Skeleton h={220} r={14} /></div>) : (
            <>
              <div className="guide-meta muted no-print">docs/{page.data.file} · updated {timeAgo(page.data.updatedAt)}</div>
              <Markdown text={page.data.text} className="guide-md" />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
