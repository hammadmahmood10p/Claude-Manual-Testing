import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Globe, Smartphone, Apple, Plus, Trash2, Rocket } from 'lucide-react';
import { api } from '../lib/api.js';
import { href, go } from '../lib/router.js';
import { Button, Field, ChipInput, Modal, useToast, PROJECT_COLORS, ease } from '../components/ui.jsx';

const STEPS = ['Basics', 'Portals', 'Roles & look', 'Environment'];
const blankPortal = () => ({ key: Math.random().toString(36).slice(2), name: '', login: { flow: 'single', submit: 'Log In', continue: 'Continue' }, landing: '' });
const initial = () => ({ name: '', description: '', platforms: ['web'], portals: [blankPortal()], roles: [], accent: PROJECT_COLORS[0], environment: { name: '', sprint: '', urls: {} } });
const slug = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

export default function NewProjectWizard({ open, onClose }) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [f, setF] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => { if (open) { setStep(0); setF(initial()); setError(''); } }, [open]);

  const set = (patch) => setF((s) => ({ ...s, ...patch }));
  const setPortal = (i, patch) => set({ portals: f.portals.map((p, j) => (j === i ? { ...p, ...patch, login: { ...p.login, ...(patch.login || {}) } } : p)) });

  const validate = () => {
    if (step === 0 && !f.name.trim()) return 'Give the project a name.';
    if (step === 0 && f.platforms.length === 0) return 'Pick at least one platform.';
    if (step === 1 && f.platforms.includes('web') && f.portals.some((p) => !p.name.trim())) return 'Every portal needs a name (or remove the empty one).';
    if (step === 3 && f.environment.name && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(f.environment.name)) return 'Environment name can use letters, numbers, dot, dash and underscore.';
    return '';
  };
  const next = () => { const e = validate(); setError(e); if (!e) { setDir(1); setStep((s) => s + 1); } };
  const back = () => { setError(''); setDir(-1); setStep((s) => s - 1); };

  const create = async () => {
    const e = validate(); setError(e); if (e) return;
    setSaving(true);
    try {
      const portals = f.platforms.includes('web') ? f.portals.filter((p) => p.name.trim()).map(({ key, ...p }) => p) : [];
      const environment = f.environment.name.trim()
        ? { ...f.environment, urls: Object.fromEntries(portals.map((p) => [slug(p.name), f.environment.urls[p.name] || ''])) }
        : null;
      const created = await api('/projects', { method: 'POST', body: { ...f, portals, environment } });
      toast(`Project “${created.name}” created`);
      onClose();
      go(href.project(created.id));
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  };

  const togglePlatform = (p) => set({ platforms: f.platforms.includes(p) ? f.platforms.filter((x) => x !== p) : [...f.platforms, p] });

  return (
    <Modal open={open} onClose={onClose} wide title="New project" subtitle={`Step ${step + 1} of ${STEPS.length} · ${STEPS[step]}`}
      top={<div className="steps">{STEPS.map((s, i) => <div key={s} className="step-pill"><motion.span initial={false} animate={{ width: i <= step ? '100%' : '0%' }} transition={{ duration: 0.4, ease }} /></div>)}</div>}
      footer={<>
        {error ? <span className="error-text">{error}</span> : <span className="muted" style={{ fontSize: 12.5 }}>Everything can be changed later in project settings.</span>}
        <span className="spacer" />
        {step > 0 && <Button icon={ArrowLeft} onClick={back}>Back</Button>}
        {step < STEPS.length - 1
          ? <Button variant="primary" onClick={next}>Continue <ArrowRight size={16} /></Button>
          : <Button variant="primary" icon={Rocket} disabled={saving} onClick={create}>{saving ? 'Creating…' : 'Create project'}</Button>}
      </>}>
      <AnimatePresence mode="wait" custom={dir} initial={false}>
        <motion.div key={step} custom={dir}
          initial={{ opacity: 0, x: dir * 24 }} animate={{ opacity: 1, x: 0, transition: { duration: 0.26, ease } }} exit={{ opacity: 0, x: dir * -24, transition: { duration: 0.14 } }}>
          {step === 0 && (
            <div className="form-grid">
              <Field label="Project name" className="full" hint={f.name ? `Folder: projects/${slug(f.name) || '…'}` : 'e.g. Acme Patient Portal'}>
                <input className="input" autoFocus value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Acme Patient Portal" />
              </Field>
              <Field label="What is this application?" className="full" hint="Becomes the start of the project brief that guides testing.">
                <textarea className="textarea" value={f.description} onChange={(e) => set({ description: e.target.value })} placeholder="Who uses it, what it does, anything a tester must know…" />
              </Field>
              <div className="field full">
                <label>Platforms to test</label>
                <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  {[['web', 'Web', Globe], ['android', 'Android', Smartphone], ['ios', 'iOS', Apple]].map(([id, label, Icon]) => (
                    <motion.div key={id} whileTap={{ scale: 0.97 }} className={`toggle-card ${f.platforms.includes(id) ? 'on' : ''}`} onClick={() => togglePlatform(id)}>
                      <Icon size={18} /> <b>{label}</b>
                      <span className="check">{f.platforms.includes(id) && <Check size={14} strokeWidth={3} />}</span>
                    </motion.div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            !f.platforms.includes('web') ? <p className="muted">Mobile-only project: no web portals needed. Continue to the next step.</p> : (
              <div style={{ display: 'grid', gap: 12 }}>
                <p className="muted" style={{ margin: 0 }}>Each web portal gets its own URL per environment and its own login. Not sure about login details? Leave the defaults; the login page can be inspected later.</p>
                <AnimatePresence initial={false}>
                  {f.portals.map((p, i) => (
                    <motion.div key={p.key} layout initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginTop: -12 }} transition={{ duration: 0.22 }}
                      className="card" style={{ padding: 16, boxShadow: 'none' }}>
                      <div className="form-grid" style={{ gridTemplateColumns: '1.4fr 1fr 1fr auto', alignItems: 'end' }}>
                        <Field label={`Portal ${i + 1}`}><input className="input" value={p.name} onChange={(e) => setPortal(i, { name: e.target.value })} placeholder="e.g. Admin Portal" /></Field>
                        <Field label="Login style">
                          <select className="select" value={p.login.flow} onChange={(e) => setPortal(i, { login: { flow: e.target.value } })}>
                            <option value="single">One form</option>
                            <option value="two-step">Email, then password</option>
                          </select>
                        </Field>
                        <Field label="Sign-in button text"><input className="input" value={p.login.submit} onChange={(e) => setPortal(i, { login: { submit: e.target.value } })} /></Field>
                        <Button variant="ghost" icon={Trash2} disabled={f.portals.length === 1} onClick={() => set({ portals: f.portals.filter((_, j) => j !== i) })} aria-label="Remove portal" />
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
                <div><Button icon={Plus} onClick={() => set({ portals: [...f.portals, blankPortal()] })}>Add portal</Button></div>
              </div>
            )
          )}

          {step === 2 && (
            <div className="form-grid">
              <Field label="Roles and user types" className="full" hint="Press Enter after each one, e.g. Admin, Clinic Manager, Patient.">
                <ChipInput values={f.roles} onChange={(roles) => set({ roles })} placeholder="Type a role and press Enter" />
              </Field>
              <div className="field full">
                <label>Report accent colour</label>
                <div className="swatches">
                  {PROJECT_COLORS.map((c) => (
                    <motion.button key={c} type="button" whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.95 }} className={`swatch ${f.accent === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ accent: c })} aria-label={c} />
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="form-grid">
              <p className="muted full" style={{ margin: 0 }}>Optional: add the first sprint and its environment URLs now, or skip and add it later under Sprints.</p>
              <Field label="Environment name" hint="e.g. the dynamic env name or “staging”">
                <input className="input" value={f.environment.name} onChange={(e) => set({ environment: { ...f.environment, name: e.target.value } })} placeholder="sprint-42-env" />
              </Field>
              <Field label="First sprint name"><input className="input" value={f.environment.sprint} onChange={(e) => set({ environment: { ...f.environment, sprint: e.target.value } })} placeholder="Sprint 42" /></Field>
              {f.platforms.includes('web') && f.portals.filter((p) => p.name.trim()).map((p) => (
                <Field key={p.key} label={`${p.name} URL`} className="full">
                  <input className="input" value={f.environment.urls[p.name] || ''} onChange={(e) => set({ environment: { ...f.environment, urls: { ...f.environment.urls, [p.name]: e.target.value } } })} placeholder="https://" />
                </Field>
              ))}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </Modal>
  );
}

