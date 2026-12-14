import { motion, AnimatePresence } from 'motion/react';
import { Globe, Smartphone, Apple, Check } from 'lucide-react';

export const PLATFORMS = [
  { value: 'Web', icon: Globe, project: 'web' },
  { value: 'Android', icon: Smartphone, project: 'android' },
  { value: 'iOS', icon: Apple, project: 'ios' },
];
export const isMobile = (p) => p === 'Android' || p === 'iOS';
// The story platforms a project offers (project.json → platforms), all three if it lists none.
export const projectPlatforms = (project) => {
  const own = PLATFORMS.filter((p) => (project?.platforms || []).includes(p.project)).map((p) => p.value);
  return own.length ? own : PLATFORMS.map((p) => p.value);
};

// Pick one, several or all of the platforms a story involves. Always keeps at least one.
export default function PlatformPicker({ value = [], onChange, options }) {
  const offered = PLATFORMS.filter((p) => !options || options.includes(p.value));
  const toggle = (v) => {
    const next = value.includes(v) ? value.filter((x) => x !== v) : [...value, v];
    if (next.length) onChange(PLATFORMS.map((p) => p.value).filter((p) => next.includes(p)));
  };
  const all = offered.every((p) => value.includes(p.value));
  return (
    <div className="platform-pick">
      {offered.map((p) => {
        const on = value.includes(p.value);
        return (
          <motion.button key={p.value} type="button" whileTap={{ scale: 0.95 }} className={`toggle-card ${on ? 'on' : ''}`} aria-pressed={on}
            title={on && value.length === 1 ? 'At least one platform is needed' : undefined} onClick={() => toggle(p.value)}>
            <span className="pp-check">
              <AnimatePresence>{on && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 600, damping: 30 }} style={{ display: 'grid' }}><Check size={11} strokeWidth={3.2} /></motion.span>}</AnimatePresence>
            </span>
            <p.icon size={15} /> {p.value}
          </motion.button>
        );
      })}
      {offered.length > 1 && !all && (
        <button type="button" className="linkish" onClick={() => onChange(offered.map((p) => p.value))}>Select all</button>
      )}
    </div>
  );
}
