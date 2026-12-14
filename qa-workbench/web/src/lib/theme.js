import { useEffect, useState } from 'react';

const KEY = 'qa-workbench-theme';
const read = () => { try { return localStorage.getItem(KEY) || 'system'; } catch { return 'system'; } };
const media = window.matchMedia('(prefers-color-scheme: dark)');
const apply = (mode) => {
  const dark = mode === 'dark' || (mode === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
};
apply(read());

export function useTheme() {
  const [mode, setMode] = useState(read);
  useEffect(() => {
    apply(mode);
    try { localStorage.setItem(KEY, mode); } catch { /* storage unavailable */ }
    const on = () => apply(mode);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, [mode]);
  return [mode, setMode];
}
