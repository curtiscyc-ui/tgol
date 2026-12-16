/* =====================================================================
   ENTRY: styles, then every module in dependency order (several register
   global listeners or add handlers to the action table when they load), then boot.
   ===================================================================== */
import './styles/index.css';
import './core/utils.js';
import './core/icons.js';
import './core/constants.js';
import './data/seed.js';
import './core/store.js';
import './ui/helpers.js';
import './core/theme.js';
import './ui/toast.js';
import './ui/select.js';
import './shell/render.js';
import './shell/layout.js';
import './shell/skeletons.js';
import './shell/view-engine.js';
import './components/task-list.js';
import './pages/home.js';
import './pages/overview.js';
import './pages/my-tasks.js';
import './pages/tasks.js';
import './pages/inbox.js';
import './pages/notifications.js';
import './pages/favorites.js';
import './pages/projects.js';
import './pages/members.js';
import './pages/activity.js';
import './pages/search.js';
import './pages/errors.js';
import './pages/project.js';
import './views/project-overview.js';
import './views/board.js';
import './views/table.js';
import './views/calendar.js';
import './views/timeline.js';
import './views/files.js';
import './overlays/drawer.js';
import './overlays/modals.js';
import './overlays/popovers.js';
import './overlays/context-menu.js';
import './overlays/palette.js';
import './pages/settings.js';
import './pages/auth.js';
import './pages/design-system.js';
import './actions/actions.js';
import './actions/events.js';
import './actions/keyboard.js';
import './actions/drag-drop.js';
import './features/teams.js';
import './features/subtasks.js';
import './features/archive.js';
import './actions/teams.js';
import './actions/subtasks.js';
import './actions/archive.js';
import { install } from './features/personal.js';
import { S, D, save, saved } from './core/store.js';
import { A } from './actions/actions.js';
import { ROUTE_NAMES, render, go } from './shell/render.js';
import { bindSharedNavigation } from './core/shared-navigation.js';
import { initializeSharedInvites } from './pages/shared-projects.js';
import { SHARING_ENABLED } from './core/shared-feature.js';

bindSharedNavigation({ go, render });
install();
if (window.__desktop && !saved) S.prefs.startGuide = true;
if (window.__desktop && saved) save();
(function init() {
  document.documentElement.lang = 'en';
  if (!document.getElementById('sr-live')) {
    const l = document.createElement('div');
    l.id = 'sr-live';
    l.className = 'sr';
    l.setAttribute('aria-live', 'polite');
    document.body.appendChild(l);
  }
  const h = (location.hash || '').slice(1);
  const authRoutes = ['login', 'signup', 'forgot', 'reset', 'verify', 'onboarding'];
  if (import.meta.env.DEV && authRoutes.includes(h)) S.ui.auth = h;
  else if (h && ROUTE_NAMES[h] && (import.meta.env.DEV || !['system', 'states'].includes(h))) S.ui.route = h;
  else S.ui.route = S.prefs.home || 'home';
  if (!SHARING_ENABLED && S.ui.route === 'shared') S.ui.route = 'home';
  initializeSharedInvites();
  render();
})();

import { iso, watchLocalDay } from './core/utils.js';

let pendingDay = false;
let dayRender;
function paintLocalDay() {
  clearTimeout(dayRender);
  if (!pendingDay || document.hidden) return;
  // A full render swaps inputs. Wait until editing or an open overlay is finished.
  const u = S.ui;
  if (
    u.modals.length ||
    u.palette ||
    u.pop ||
    u.editCell ||
    u.composer ||
    document.activeElement?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')
  ) {
    dayRender = setTimeout(paintLocalDay, 1000);
    return;
  }
  pendingDay = false;
  render();
}
const dayWatch = watchLocalDay((previous, current) => {
  if (S.ui.calDate === iso(previous)) S.ui.calDate = iso(current);
  pendingDay = true;
  paintLocalDay();
});
function resumeLocalDay() {
  dayWatch.check();
  paintLocalDay();
}
window.addEventListener('focus', resumeLocalDay);
window.addEventListener('pageshow', resumeLocalDay);
document.addEventListener('visibilitychange', resumeLocalDay);

// Dev-only handle for debugging and screenshot tooling; stripped from production builds.
if (import.meta.env.DEV) window.__gr8r = { S, D, A, go, render };
import { receiveSchool } from './core/school.js';
const host = window.tgolDesktop ?? window.chrome?.webview;
if (host) {
  host.addEventListener('message', ({ data }) => {
    if (data?.type !== 'school' || !receiveSchool(data.rows)) return;
    const { route, params, modals, drawer } = S.ui;
    const showCalendar = route === 'project' && params.id === D().schoolCalendarId && params.tab === 'calendar';
    if (route === 'home' || params.tab === 'study' || (showCalendar && !modals.length && !drawer)) render();
  });
  host.postMessage('school');
  setInterval(() => host.postMessage('school'), 60000);
}
