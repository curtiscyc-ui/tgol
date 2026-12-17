/* ---------- icons: inlined Lucide subset (src/00-icons.js), rendered to inline svg ---------- */
import { ICONS } from 'virtual:icons';
import { esc } from './utils.js';

export const _icCache = {};
export function ic(name, size = 16, cls = '') {
  const k = name + '|' + size + '|' + cls;
  if (_icCache[k]) return _icCache[k];
  const inner = ICONS[name] || '<rect x="5" y="5" width="14" height="14" rx="3"/>';
  return (_icCache[k] =
    `<svg class="i ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`);
}
/* Official TGOL lockup and compact mark. Workspace initials stay personal. */
export const LOGO = (height = 22) => {
  const width = Math.round((height * 1537) / 494);
  return `<span class="tgol-logo" role="img" aria-label="TGOL" style="width:${width}px;height:${height}px">
    <img class="tgol-light" src="/brand/tgol-logo.png" width="${width}" height="${height}" alt="" />
    <img class="tgol-dark" src="/brand/tgol-logo-dark.png" width="${width}" height="${height}" alt="" />
  </span>`;
};
export const MARK = (px = 22) => `<img width="${px}" height="${px}" src="/brand/tgol-icon.png" alt="" />`;
export function wsLogo(w, px = 22) {
  return w && w.brand
    ? `<span class="ws-logo brand" style="width:${px}px;height:${px}px">${MARK(px)}</span>`
    : `<span class="ws-logo" style="--c:${w.c};width:${px}px;height:${px}px;font-size:${Math.max(9, Math.round(px * 0.46))}px">${esc(w.name[0])}</span>`;
}
