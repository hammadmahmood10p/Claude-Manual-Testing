// Flow diagrams written as ```mermaid blocks in the docs. Mermaid is loaded only when a page has one,
// and themed with the app's warm palette (it follows light / dark mode).
import { useEffect, useRef, useState } from 'react';

let loader = null;
const load = () => (loader ||= import('mermaid').then((m) => m.default));
let seq = 0;

const themeVars = () => {
  const css = getComputedStyle(document.documentElement);
  const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return {
    fontFamily: 'Manrope Variable, Manrope, system-ui, sans-serif',
    fontSize: '14px',
    background: v('--surface', '#ffffff'),
    primaryColor: v('--accent-soft', '#fbeadf'),
    primaryTextColor: v('--text', '#26211c'),
    primaryBorderColor: v('--accent', '#c2571f'),
    secondaryColor: v('--surface-2', '#f5f1ec'),
    tertiaryColor: v('--surface', '#ffffff'),
    lineColor: v('--muted', '#7d7166'),
    textColor: v('--text', '#26211c'),
    noteBkgColor: v('--blocked-soft', '#fbf1d9'),
    noteBorderColor: v('--blocked', '#b8860b'),
    noteTextColor: v('--text', '#26211c'),
    actorBkg: v('--accent-soft', '#fbeadf'),
    actorBorder: v('--accent', '#c2571f'),
    actorTextColor: v('--text', '#26211c'),
    signalColor: v('--text', '#26211c'),
    signalTextColor: v('--text', '#26211c'),
    labelBoxBkgColor: v('--surface-2', '#f5f1ec'),
    labelBoxBorderColor: v('--border-strong', '#cfc5ba'),
    clusterBkg: v('--surface-2', '#f5f1ec'),
    clusterBorder: v('--border-strong', '#cfc5ba'),
    edgeLabelBackground: v('--surface', '#ffffff'),
  };
};

export default function Mermaid({ code }) {
  const ref = useRef(null);
  const [error, setError] = useState(null);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || '');
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme(document.documentElement.dataset.theme || ''));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    let alive = true;
    load().then(async (mermaid) => {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', themeVariables: themeVars(), flowchart: { curve: 'basis', htmlLabels: true }, sequence: { mirrorActors: false } });
      try {
        const { svg } = await mermaid.render(`mmd-${++seq}`, code);
        if (alive && ref.current) { ref.current.innerHTML = svg; setError(null); }
      } catch (e) { if (alive) setError(String(e?.message || e).split('\n')[0]); }
    });
    return () => { alive = false; };
  }, [code, theme]);
  if (error) return <pre className="mmd-error"><code>{code}</code></pre>;
  return <div className="mmd" ref={ref} role="img" aria-label="Diagram" />;
}
