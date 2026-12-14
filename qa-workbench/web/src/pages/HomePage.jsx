import { motion } from 'motion/react';
import { Plus, FolderKanban, Globe, Smartphone, ShieldCheck, ShieldAlert, ArrowRight } from 'lucide-react';
import { href, go } from '../lib/router.js';
import { useResource } from '../lib/api.js';
import { Button, Card, Empty, Skeleton, ResultBar, stagger, projectColor, Callout, timeAgo } from '../components/ui.jsx';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export default function HomePage({ projects, user, onNewProject }) {
  const engine = useResource('/engine');
  const failing = engine.data?.checks.filter((c) => !c.ok) || [];
  const list = projects.data || [];
  const firstName = (user?.name || '').split(' ')[0];

  return (
    <>
      <div className="page-head">
        <div>
          <div className="hello">{greeting()}{firstName ? `, ${firstName}` : ''}</div>
          <h1>Your projects</h1>
          <p>Pick a project to manage its sprints, stories and smoke checks.</p>
        </div>
        <div className="actions">
          <Button variant="primary" icon={Plus} onClick={onNewProject}>New project</Button>
        </div>
      </div>

      {failing.length > 0 && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} style={{ marginBottom: 20 }}>
          <Callout icon={ShieldAlert} warn>
            <b>Setup needs attention:</b> {failing.map((c) => c.label).join(', ')}. <a href={href.profile()}>Open setup checks →</a>
          </Callout>
        </motion.div>
      )}

      {projects.loading && !projects.data ? (
        <div className="grid cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} h={210} r={18} />)}</div>
      ) : list.length === 0 ? (
        <Card className="card-pad">
          <Empty icon={FolderKanban} title="No projects yet"
            text="A project holds an application's portals, roles, sprints and stories. Create one to get started."
            action={<Button variant="primary" icon={Plus} onClick={onNewProject}>Create your first project</Button>} />
        </Card>
      ) : (
        <div className="grid cols-3">
          {list.map((p, i) => <ProjectCard key={p.id} p={p} i={i} />)}
          <motion.button className="new-card" onClick={onNewProject} {...stagger(list.length)} whileHover={{ y: -3 }}>
            <div><div className="plus"><Plus size={20} /></div><b>New project</b><div style={{ fontSize: 12.5 }}>Any web or mobile application</div></div>
          </motion.button>
        </div>
      )}

      {engine.data && failing.length === 0 && (
        <motion.div className="row-gap muted" style={{ marginTop: 28, fontSize: 12.5 }} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.4 } }}>
          <ShieldCheck size={15} color="var(--pass)" /> All setup checks passed · {engine.data.checks[0].detail}
        </motion.div>
      )}
    </>
  );
}

function ProjectCard({ p, i }) {
  const color = projectColor(p);
  const active = p.byStage.design + p.byStage.ready + p.byStage.running;
  return (
    <Card className="project-card" {...stagger(i)} whileHover={{ y: -3 }} transition={{ type: 'spring', stiffness: 400, damping: 30 }} onClick={() => go(href.project(p.id))}>
      <span className="glow" style={{ background: color }} />
      <div className="project-title">
        <span className="project-avatar" style={{ background: color }}>{p.name.slice(0, 1).toUpperCase()}</span>
        <div>
          <h3>{p.name}</h3>
          <p className="row-gap" style={{ gap: 6 }}>
            {p.platforms.includes('web') && <><Globe size={12} /> Web</>}
            {(p.platforms.includes('android') || p.platforms.includes('ios')) && <><Smartphone size={12} /> Mobile</>}
            <span>· {p.portals} portal{p.portals === 1 ? '' : 's'}</span>
          </p>
        </div>
      </div>
      <div className="project-stats">
        <div className="stat"><b>{p.storyCount}</b><span>Stories</span></div>
        <div className="stat"><b>{active}</b><span>In progress</span></div>
        <div className="stat"><b>{p.byStage.done}</b><span>Done</span></div>
      </div>
      <div className="project-foot">
        <span className="badge outline">{p.currentSprint || p.currentEnv || 'No sprint'}</span>
        <span className="spacer" />
        {p.lastSmoke ? (
          <span className="row-gap" style={{ gap: 8 }} title={`Last smoke check ${timeAgo(new Date(p.lastSmoke.mtime).toISOString())}`}>
            Smoke <ResultBar counts={p.lastSmoke.counts} total={p.lastSmoke.total} />
          </span>
        ) : <span>No smoke check yet</span>}
        <ArrowRight size={15} />
      </div>
    </Card>
  );
}
