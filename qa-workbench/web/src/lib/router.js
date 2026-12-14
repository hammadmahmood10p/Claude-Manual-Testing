import { useEffect, useState } from 'react';

// Hash routes: #/  ·  #/p/<project>[/<tab>]  ·  #/p/<project>/s/<story>  ·  #/profile  ·  #/guides[/<doc>]
const parse = () => {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'p' && parts[1]) {
    if (parts[2] === 's' && parts[3]) return { name: 'story', project: parts[1], story: parts[3], tab: parts[4] || null };
    return { name: 'project', project: parts[1], tab: parts[2] || 'stories' };
  }
  if (parts[0] === 'profile') return { name: 'profile' };
  if (parts[0] === 'guides') return { name: 'guides', doc: parts[1] || null };
  return { name: 'home' };
};

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const href = {
  home: () => '#/',
  profile: () => '#/profile',
  guide: (doc) => `#/guides${doc ? `/${encodeURIComponent(doc)}` : ''}`,
  project: (id, tab) => `#/p/${encodeURIComponent(id)}${tab && tab !== 'stories' ? `/${tab}` : ''}`,
  story: (id, key, tab) => `#/p/${encodeURIComponent(id)}/s/${encodeURIComponent(key)}${tab ? `/${tab}` : ''}`,
};
export const go = (h) => { window.location.hash = h.replace(/^#/, ''); };
