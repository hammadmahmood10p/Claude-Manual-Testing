import { useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useRoute, href } from './lib/router.js';
import { useTheme } from './lib/theme.js';
import { useResource, useEvent } from './lib/api.js';
import { ToastProvider, useToast, ease } from './components/ui.jsx';
import { Sidebar, Topbar, CommandPalette, useProjects } from './components/Shell.jsx';
import HomePage from './pages/HomePage.jsx';
import ProjectPage from './pages/ProjectPage.jsx';
import StoryPage from './pages/StoryPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import GuidesPage from './pages/GuidesPage.jsx';
import NewProjectWizard from './pages/NewProjectWizard.jsx';

export default function App() {
  const route = useRoute();
  const [theme, setTheme] = useTheme();
  const projects = useProjects();
  const user = useResource('/user', { match: (ev) => ev.scope === 'user' });
  const [palette, setPalette] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [nav, setNav] = useState(false);
  const [navCollapsed, setNavCollapsedRaw] = useState(() => { try { return localStorage.getItem('qa.navCollapsed') === '1'; } catch { return false; } });
  const toggleNav = () => setNavCollapsedRaw((v) => { try { localStorage.setItem('qa.navCollapsed', v ? '0' : '1'); } catch { /* ignore */ } return !v; });
  useEffect(() => setNav(false), [route.name, route.project, route.story]);

  useEffect(() => {
    const on = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const project = projects.data?.find((p) => p.id === route.project);
  const crumbs = [{ label: 'Projects', to: href.home() }];
  if (route.name === 'project' || route.name === 'story') crumbs.push({ label: project?.name || route.project, to: href.project(route.project) });
  if (route.name === 'story') crumbs.push({ label: route.story });
  if (route.name === 'profile') crumbs.push({ label: 'Profile & setup' });
  if (route.name === 'guides') crumbs.push({ label: 'Guides' });

  const pageKey = route.name === 'project' ? `p-${route.project}` : route.name === 'story' ? `s-${route.project}-${route.story}` : route.name;

  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <div className={`app ${navCollapsed ? 'nav-collapsed' : ''}`}>
          <Sidebar route={route} projects={projects.data} user={user.data} onNewProject={() => setWizard(true)} open={nav} onClose={() => setNav(false)} collapsed={navCollapsed} onToggle={toggleNav} />
          <main className="main">
            <Topbar crumbs={crumbs} theme={theme} setTheme={setTheme} onSearch={() => setPalette(true)} onMenu={() => setNav(true)} />
            <div className="page">
              <AnimatePresence mode="wait">
                <motion.div key={pageKey} className="page-inner"
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease } }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                  {route.name === 'home' && <HomePage projects={projects} user={user.data} onNewProject={() => setWizard(true)} />}
                  {route.name === 'project' && <ProjectPage id={route.project} tab={route.tab} />}
                  {route.name === 'story' && <StoryPage projectId={route.project} storyKey={route.story} tab={route.tab} />}
                  {route.name === 'profile' && <ProfilePage user={user} />}
                  {route.name === 'guides' && <GuidesPage doc={route.doc} />}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>
        </div>
        <RunAlerts route={route} />
        <CommandPalette open={palette} onClose={() => setPalette(false)} projects={projects.data} onNewProject={() => setWizard(true)} />
        <NewProjectWizard open={wizard} onClose={() => setWizard(false)} />
      </ToastProvider>
    </MotionConfig>
  );
}

// A run waiting for the tester: toast when it isn't on screen, and mark the browser tab title.
function RunAlerts({ route }) {
  const toast = useToast();
  const [seen] = useState(() => new Set());
  const [waiting, setWaiting] = useState({});
  useEvent('run', ({ project, story, state }) => {
    const pending = (state?.state !== 'done' && state?.gates?.filter((g) => g.status === 'pending')) || [];
    setWaiting((w) => ({ ...w, [`${project}/${story}`]: pending.length }));
    const onScreen = route.name === 'story' && route.project === project && route.story === story && route.tab === 'run' && document.visibilityState === 'visible';
    for (const g of pending) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      if (!onScreen) toast(`${story} needs you: ${g.kind === 'question' ? 'a question' : g.label}`, 'attn');
    }
  });
  const total = Object.values(waiting).reduce((a, b) => a + b, 0);
  useEffect(() => {
    document.title = total ? `(${total}) Needs you · QA Workbench` : 'QA Workbench';
  }, [total]);
  return null;
}
