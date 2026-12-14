import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'x-qa-workbench': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// ---- One shared EventSource; components subscribe by event type ----
const listeners = new Map();
let source;
let connected = false;
const connListeners = new Set();
function ensureSource() {
  if (source) return;
  source = new EventSource('/api/events');
  const setConn = (v) => { connected = v; connListeners.forEach((l) => l()); };
  source.addEventListener('hello', () => setConn(true));
  source.onerror = () => setConn(false);
  for (const type of ['changed', 'smoke-log', 'smoke-done', 'agent', 'run']) {
    source.addEventListener(type, (e) => {
      const data = JSON.parse(e.data);
      (listeners.get(type) || []).forEach((fn) => fn(data));
    });
  }
}
export function useEvent(type, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    ensureSource();
    const fn = (d) => ref.current(d);
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type).delete(fn);
  }, [type]);
}
export function useConnected() {
  ensureSource();
  return useSyncExternalStore((l) => { connListeners.add(l); return () => connListeners.delete(l); }, () => connected);
}

// Fetch a resource and refetch it when a matching "changed" event arrives.
export function useResource(path, { match } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(async () => {
    if (!path) return;
    try {
      const data = await api(path);
      setState({ data, error: null, loading: false });
    } catch (e) {
      setState((s) => ({ data: s.data, error: e.message, loading: false }));
    }
  }, [path]);
  useEffect(() => { setState({ data: null, error: null, loading: true }); load(); }, [load]);
  useEvent('changed', (ev) => { if (!match || match(ev)) load(); });
  return { ...state, reload: load };
}

export const fileUrl = (...parts) => `/files/projects/${parts.map(encodeURIComponent).join('/')}`;
