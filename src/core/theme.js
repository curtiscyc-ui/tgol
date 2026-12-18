/* ---------- theme ---------- */
import { setDateFormat } from './utils.js';
import { S } from './store.js';
import { updateWinterScene } from '../features/winter.js';

export function applyPrefs() {
  const r = document.documentElement,
    p = S.prefs;
  setDateFormat(p.dateFmt);
  r.toggleAttribute('data-jetbrains-mono', p.typeface === 'jetbrains-mono');
  r.toggleAttribute('data-glass', p.theme === 'glass');
  const winter = p.theme === 'winter';
  r.toggleAttribute('data-winter', winter);
  updateWinterScene(winter);
  if (p.theme === 'system') r.removeAttribute('data-theme');
  else r.setAttribute('data-theme', p.theme === 'glass' || winter ? 'dark' : p.theme);
  if (p.accent === 'indigo') r.removeAttribute('data-accent');
  else r.setAttribute('data-accent', p.accent);
  if (/^#[a-f0-9]{6}$/i.test(p.accent)) {
    const [red, g, b] = p.accent
      .slice(1)
      .match(/../g)
      .map(x => parseInt(x, 16));
    r.style.setProperty('--accent', p.accent);
    r.style.setProperty('--on-accent', red * 0.299 + g * 0.587 + b * 0.114 > 146 ? '#121212' : '#ffffff');
  } else {
    r.style.removeProperty('--accent');
    r.style.removeProperty('--on-accent');
  }
  r.toggleAttribute('data-raised-surfaces', p.surfaceDepth === 'lifted');
  r.setAttribute('data-side', p.side);
  r.setAttribute('data-density', p.density);
  if (p.motion === 'reduce') r.setAttribute('data-motion', 'reduce');
  else r.removeAttribute('data-motion');
}
export function effectiveDark() {
  if (['dark', 'glass', 'winter'].includes(S.prefs.theme)) return true;
  if (S.prefs.theme === 'light') return false;
  return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
}
