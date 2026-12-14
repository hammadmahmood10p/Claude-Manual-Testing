import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, XCircle, RefreshCw, Save, UserRound, ShieldCheck, AlertTriangle } from 'lucide-react';
import { api, useResource } from '../lib/api.js';
import { Button, Card, Field, Skeleton, useToast, stagger, Callout } from '../components/ui.jsx';

export default function ProfilePage({ user }) {
  const engine = useResource('/engine');
  const [f, setF] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();
  useEffect(() => { if (user.data && !f) setF(user.data); }, [user.data, f]);

  const save = async () => {
    try { await api('/user', { method: 'PUT', body: f }); toast('Profile saved'); } catch (e) { toast(e.message, 'err'); }
  };
  const recheck = async () => {
    setRefreshing(true);
    try { await api('/engine?refresh=1'); await engine.reload(); } finally { setRefreshing(false); }
  };
  const claudeCheck = engine.data?.checks.find((c) => c.id === 'claude');

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Profile & setup</div>
          <h1>{user.data?.name || 'Your profile'}</h1>
          <p>Your details appear as “Tested by” on reports. Setup checks confirm everything the app needs is in place.</p>
        </div>
      </div>
      <div className="grid cols-2">
        <Card {...stagger(0)}>
          <div className="card-head"><UserRound size={16} /><h3>Profile</h3><span className="muted" style={{ fontSize: 12.5 }}>user.json (this PC only)</span></div>
          <div className="card-body">
            {!f ? <Skeleton h={120} /> : (
              <div className="form-grid">
                <Field label="Your name" className="full" hint="Shown on every report you produce."><input className="input" value={f.name || ''} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
                <Field label="Browser"><input className="input" value={f.browser || ''} onChange={(e) => setF({ ...f, browser: e.target.value })} /></Field>
                <Field label="Viewport"><input className="input mono" value={f.viewport || ''} onChange={(e) => setF({ ...f, viewport: e.target.value })} /></Field>
                <div className="full"><Button variant="primary" icon={Save} onClick={save}>Save profile</Button></div>
              </div>
            )}
          </div>
        </Card>

        <Card {...stagger(1)}>
          <div className="card-head">
            <ShieldCheck size={16} /><h3>Setup checks</h3>
            <div className="actions">
              <Button size="sm" variant="ghost" onClick={recheck} disabled={refreshing}>
                <motion.span animate={refreshing ? { rotate: 360 } : { rotate: 0 }} transition={refreshing ? { repeat: Infinity, duration: 0.9, ease: 'linear' } : { duration: 0 }} style={{ display: 'grid' }}><RefreshCw size={14} /></motion.span>
                Re-check
              </Button>
            </div>
          </div>
          <div className="card-body">
            {!engine.data ? <div style={{ display: 'grid', gap: 10 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={36} />)}</div> : (
              <div>
                {engine.data.checks.map((c, i) => (
                  <motion.div key={c.id} className="check-row" {...stagger(i, 0.05)}>
                    <span className={`check-ic ${c.ok ? 'ok' : 'bad'}`}>{c.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}</span>
                    <div><b>{c.label}</b><div className="muted" style={{ fontSize: 12.5 }}>{c.detail}</div></div>
                  </motion.div>
                ))}
              </div>
            )}
            {claudeCheck?.apiKeyWarning && (
              <div style={{ marginTop: 12 }}>
                <Callout icon={AlertTriangle} warn>An <code>ANTHROPIC_API_KEY</code> environment variable is set. Claude Code would use it instead of your Claude login. Remove it to use your own seat.</Callout>
              </div>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
