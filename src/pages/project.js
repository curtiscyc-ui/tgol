import { displayName, layoutFor } from '../core/layouts.js';
import { collections, groupedList, goalAreas, financeTable } from '../views/sections.js';
/* =====================================================================
   PROJECT PAGE + VIEWS: overview, board, list, table, calendar, timeline, files, activity
   ===================================================================== */
import { esc } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { PSTAT } from '../core/constants.js';
import { D, S, canSee, proj, tasksOf } from '../core/store.js';
import { avStack, empty, pIcon } from '../ui/helpers.js';
import { applyView, groupTasks, viewOf, viewToolbar } from '../shell/view-engine.js';
import { listHtml } from '../components/task-list.js';
import { page404, stateDenied } from './errors.js';
import { projActivity, projOverview } from '../views/project-overview.js';
import { boardHtml } from '../views/board.js';
import { tableHtml } from '../views/table.js';
import { calendarHtml } from '../views/calendar.js';
import { timelineHtml, tlControls } from '../views/timeline.js';
import { filesHtml } from '../views/files.js';
import { sharedWorkspace } from '../core/shared-workspace.js';
import { projectShareButton } from './shared-projects.js';

export const PTABS = [
  ['overview', 'Overview', 'layout-dashboard'],
  ['board', 'Board', 'square-kanban'],
  ['list', 'List', 'list'],
  ['table', 'Table', 'table-2'],
  ['calendar', 'Calendar', 'calendar'],
  ['timeline', 'Timeline', 'chart-gantt'],
  ['files', 'Files', 'paperclip'],
  ['activity', 'Activity', 'activity'],
];

export function pageProject() {
  const p = proj(S.ui.params.id);
  if (!p) return page404();
  if (!canSee(p)) return stateDenied(p);
  const requested = S.ui.params.tab || (p.projectType === 'blank' ? 'overview' : 'board');
  const tab = sharedWorkspace.active && !['overview', 'board', 'list', 'table', 'calendar', 'timeline'].includes(requested) ? 'board' : p.projectType === 'blank' && !PTABS.some(([key]) => key === requested && key !== 'calendar') && !requested.startsWith('v:') ? 'overview' : requested;
  const baseTabs = layoutFor(p.id)?.kind === 'school' ? [PTABS[0], ['schoolwork', 'Schoolwork', 'book-open'], ...PTABS.slice(1)] : PTABS;
  const tabs = sharedWorkspace.active ? baseTabs.filter(([tab]) => !['files', 'activity'].includes(tab)) : window.grUI.projectTabs(p, baseTabs);
  const views = D().savedViews.filter(v => v.project === p.id);
  let body = '';
  const key = 'p:' + p.id;
  const ts = tasksOf(p.id);
  if (['study', 'albums'].includes(tab)) body = window.grUI.specialPage(p, tab);
  else if (tab.startsWith('v:')) {
    const sv = views.find(v => 'v:' + v.id === tab);
    if (!sv) body = page404();
    else {
      const k = 'sv:' + sv.id;
      if (!S.views[k]) {
        viewOf(k);
        S.views[k].filters = JSON.parse(JSON.stringify(sv.filters));
      }
      body = taskViewBody(sv.type, applyView(ts, viewOf(k)), k, p);
    }
  } else if (tab === 'overview') body = projOverview(p);
  else if (tab === 'files') body = filesHtml(p.id);
  else if (tab === 'activity') body = projActivity(p);
  else body = taskViewBody(tab, applyView(ts, viewOf(key)), key, p);

  return `<div class="page flush">
    <div class="proj-h">
      <div class="t">
        ${pIcon(p, 'lg', 18)}
        <h1>${esc(p.name)}</h1>
        <button class="ibtn ibtn-sm" data-a="toggleFavProj" data-id="${p.id}" data-tip="${p.fav ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${p.fav}" aria-label="Favorite" style="${p.fav ? 'color:var(--amber)' : ''}">${ic('star', 15)}</button>
        <button class="pillbtn bordered" data-a="pop" data-pop="pstatus" data-id="${p.id}" aria-label="Project status" style="height:24px"><span class="pdot" style="--c:${PSTAT[p.status].c};border-radius:50%;width:7px;height:7px"></span>${PSTAT[p.status].name}${ic('chevron-down', 12)}</button>
        <span class="sp"></span>
        ${
          sharedWorkspace.active
            ? ''
            : `<div class="row" style="gap:4px">
          <button class="btn btn-secondary btn-sm" data-a="editNames" aria-label="Edit names">${ic('pencil', 14)}<span class="hide-m">Edit names</span></button>
          <button class="row" data-a="share" data-id="${p.id}" aria-label="Local assignees" data-tip="Local assignees (no shared access)" style="gap:0">${avStack(p.members, 5, 'md')}</button>
          <button class="ibtn ibtn-sm" data-a="share" data-id="${p.id}" data-tip="Manage local assignees" aria-label="Manage local assignees">${ic('user-plus', 15)}</button>
          ${projectShareButton(p)}
          <button class="ibtn ibtn-sm" data-a="editProject" data-id="${p.id}" data-tip="Project settings" aria-label="Project settings">${ic('settings', 15)}</button>
          <button class="ibtn ibtn-sm" data-a="ctxBtn" data-ctx="project" data-id="${p.id}" aria-label="More">${ic('ellipsis', 15)}</button>
        </div>`
        }
      </div>
      <nav class="tabs" aria-label="Project views">
        ${tabs.map(([k, n, i]) => `<button ${tab === k ? 'aria-current="page"' : ''} class="tab ${tab === k ? 'on' : ''}" data-a="go" data-r="project" data-id="${p.id}" data-tab="${k}">${ic(i, 14)}${esc(displayName(p, 'tabs', k, n))}</button>`).join('')}
        ${views.map(v => `<button ${tab === 'v:' + v.id ? 'aria-current="page"' : ''} class="tab ${tab === 'v:' + v.id ? 'on' : ''}" data-a="go" data-r="project" data-id="${p.id}" data-tab="v:${v.id}" data-ctx="savedview" data-vid="${v.id}">${ic('list-filter', 14)}${esc(v.name)}</button>`).join('')}
        ${sharedWorkspace.active ? '' : `<button class="tab" data-a="saveView" data-id="${p.id}" data-tip="Save current filters as a view" aria-label="Save view">${ic('plus', 14)}</button>`}
      </nav>
    </div>
    <div class="pbody${S.ui.fx.tab ? ' fx-tab' : ''}">${body}</div>
  </div>`;
}
export function taskViewBody(type, ts, key, p) {
  const v = viewOf(key);
  const kind = layoutFor(p.id)?.kind;
  const sectionMode =
    !key.startsWith('sv:') &&
    (type === 'schoolwork' ||
      (type === 'list' && ['goals', 'personal', 'life'].includes(kind)) ||
      (type === 'board' && kind === 'vault') ||
      (type === 'table' && kind === 'finance') ||
      (type === 'timeline' && kind === 'goals'));
  const addList =
    sectionMode || type === 'board' || type === 'list'
      ? `<button class="btn btn-secondary btn-sm" data-a="addList" data-project="${p.id}" data-mode="${sectionMode ? 'sections' : 'stages'}" data-key="${key}" data-view="${type}">${ic('plus', 13)}Add list</button>`
      : '';
  const addBtn = addList + `<button class="btn btn-primary btn-sm" data-a="newTask" data-project="${p.id}">${ic('plus', 13)}New task</button>`;
  const noTasks = !tasksOf(p.id).length;
  const emptyAll = empty(
    'list-checks',
    'No tasks here',
    'Add a task to get things moving.',
    `<button class="btn btn-primary btn-sm" data-a="newTask" data-project="${p.id}">${ic('plus', 14)}Add task</button>`,
  );
  const emptyFilter = empty(
    'search-x',
    'No results found',
    'No tasks match these filters.',
    `<button class="btn btn-secondary btn-sm" data-a="clearFilters" data-key="${key}">Clear filters</button>`,
  );
  const layout = layoutFor(p.id);
  if (layout && !key.startsWith('sv:')) {
    const toolbar = viewToolbar(key, { group: false, right: addBtn });
    if (type === 'schoolwork' || (type === 'list' && ['personal', 'goals', 'life'].includes(layout.kind))) return toolbar + groupedList(ts, p, key);
    if (type === 'board' && layout.kind === 'vault') return toolbar + collections(ts, p);
    if (type === 'board' && layout.kind === 'build') return toolbar + boardHtml(ts, key, { project: p.id, stages: layout.stages });
    if (type === 'table' && layout.kind === 'finance') return toolbar + financeTable(ts, p);
    if (type === 'timeline' && layout.kind === 'goals')
      return (
        viewToolbar(key, { group: false, right: addBtn, extra: tlControls(key) }) +
        goalAreas(ts, p) +
        (ts.some(t => t.due) || p.milestones?.length ? timelineHtml(ts, key, p) : '')
      );
  }
  if (type === 'board') return viewToolbar(key, { group: false, right: addBtn }) + boardHtml(ts, key, { project: p.id });
  if (type === 'list' && v.group === 'status') {
    const groups = groupTasks(ts, v.group, p.id);
    return viewToolbar(key, { right: addBtn }) + '<div class="list-wrap">' + listHtml(groups, key, { project: p.id, keepEmpty: true }) + '</div>';
  }
  if (type === 'list')
    return (
      viewToolbar(key, { right: addBtn }) +
      `<div class="list-wrap">${noTasks ? emptyAll : !ts.length ? emptyFilter : listHtml(groupTasks(ts, v.group), key, { project: p.id })}</div>`
    );
  if (type === 'table') return viewToolbar(key, { cols: true, right: addBtn }) + (noTasks ? emptyAll : tableHtml(ts, key, p));
  if (type === 'calendar') return viewToolbar(key, { group: false, right: addBtn }) + calendarHtml(ts, { key, project: p.id, events: true });
  if (type === 'timeline') return viewToolbar(key, { group: false, right: addBtn, extra: tlControls(key) }) + timelineHtml(ts, key, p);
  return page404();
}
