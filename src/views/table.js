import { itemsById } from '../core/task-view-index.js';
/* ---------- TABLE ---------- */
import { esc, fmtDate, iso } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { D, S, isOver, mem, pColor, proj, task } from '../core/store.js';
import { av, empty, lbl, prPill, stIcon, stPill } from '../ui/helpers.js';
import { groupTasks, viewOf } from '../shell/view-engine.js';

export const TCOLS = [
  ['title', 'Task', 314],
  ['status', 'Status', 132],
  ['priority', 'Priority', 112],
  ['assignee', 'Assignee', 156],
  ['due', 'Due date', 112],
  ['start', 'Start date', 112],
  ['labels', 'Labels', 180],
  ['deps', 'Dependencies', 150],
  ['estimate', 'Estimate', 92],
  ['created', 'Created', 112],
  ['project', 'Project', 156],
];
export function tcell(t, c, taskIndex) {
  const ed = S.ui.editCell && S.ui.editCell.id === t.id && S.ui.editCell.f === c;
  switch (c) {
    case 'title':
      return ed
        ? `<td class="sticky editing"><input id="edit-cell" data-blur="commitCell" data-key-enter="commitCell" data-id="${t.id}" data-f="title" value="${esc(t.title)}" aria-label="Title"></td>`
        : `<td class="sticky cellbtn" data-a="openTask" data-id="${t.id}" data-dbl="editCell" data-f="title" title="Double-click to rename"><span class="row" style="gap:8px">${stIcon(t.status, 13)}<span class="trunc" style="font-weight:450">${esc(t.title)}</span><span class="mono faint" style="font-size:11px;margin-left:auto">${t.key}</span></span></td>`;
    case 'status':
      return `<td class="cellbtn" data-a="pop" data-pop="status" data-id="${t.id}"><span class="row" style="gap:6px">${stPill(t.status, t.project)}</span></td>`;
    case 'priority':
      return `<td class="cellbtn" data-a="pop" data-pop="priority" data-id="${t.id}"><span class="row" style="gap:6px">${prPill(t.priority)}</span></td>`;
    case 'assignee':
      return `<td class="cellbtn" data-a="pop" data-pop="assignee" data-id="${t.id}"><span class="row" style="gap:6px">${av(t.assignee, 'sm', false)}<span class="trunc ${t.assignee ? '' : 'faint'}">${esc(mem(t.assignee)?.name || 'Unassigned')}</span></span></td>`;
    case 'due':
      return `<td class="cellbtn num ${isOver(t) ? '' : ''}" data-a="pop" data-pop="date" data-field="due" data-id="${t.id}" style="${isOver(t) ? 'color:var(--red)' : ''}">${t.due ? fmtDate(t.due) : '<span class="faint">—</span>'}</td>`;
    case 'start':
      return `<td class="cellbtn num" data-a="pop" data-pop="date" data-field="start" data-id="${t.id}">${t.start ? fmtDate(t.start) : '<span class="faint">—</span>'}</td>`;
    case 'labels':
      return `<td class="cellbtn" data-a="pop" data-pop="labels" data-id="${t.id}"><span class="row" style="gap:4px">${t.labels.map(lbl).join('') || '<span class="faint">—</span>'}</span></td>`;
    case 'deps': {
      const lookup = taskIndex ? id => taskIndex.get(id) : task;
      return `<td class="cellbtn" data-a="pop" data-pop="deps" data-id="${t.id}">${
        t.deps
          .map(d => {
            const target = lookup(d);
            return target ? `<span class="depchip" title="${esc(target.title)}">${target.key}</span>` : '';
          })
          .join('') || '<span class="faint">—</span>'
      }</td>`;
    }
    case 'estimate':
      return ed
        ? `<td class="editing"><input id="edit-cell" data-blur="commitCell" data-key-enter="commitCell" data-id="${t.id}" data-f="estimate" value="${esc(t.estimate || '')}" placeholder="e.g. 2d" aria-label="Estimate"></td>`
        : `<td class="cellbtn num" data-dbl="editCell" data-id="${t.id}" data-f="estimate" data-a="editCell" title="Click to edit">${t.estimate ? esc(t.estimate) : '<span class="faint">—</span>'}</td>`;
    case 'created':
      return `<td class="num muted">${fmtDate(iso(new Date(t.created)))}</td>`;
    case 'project':
      return `<td class="cellbtn" data-a="pop" data-pop="project" data-id="${t.id}"><span class="row" style="gap:6px"><span class="pdot" style="--c:${pColor(proj(t.project))}"></span><span class="trunc">${esc(proj(t.project).name)}</span></span></td>`;
  }
}
export function tableHtml(ts, key, p) {
  const v = viewOf(key);
  if (p && !v._projHidden) {
    v._projHidden = true;
    if (!v.hidden.includes('project')) v.hidden.push('project');
  }
  const cols = TCOLS.filter(c => c[0] === 'title' || !v.hidden.includes(c[0]));
  const w = c => v.colW[c[0]] || c[2];
  const groups = groupTasks(ts, v.group, p?.id);
  const totalW = cols.reduce((a, c) => a + w(c), 0);
  if (!ts.length)
    return empty(
      'search-x',
      'No results found',
      'No tasks match these filters.',
      `<button class="btn btn-secondary btn-sm" data-a="clearFilters" data-key="${key}">Clear filters</button>`,
    );
  const taskIndex = cols.some(([field]) => field === 'deps') && ts.some(t => t.deps.length) ? itemsById(D().tasks) : null;
  return `<p class="only-m tgol-table-scroll-hint" id="tgol-table-scroll-hint">Scroll sideways for more columns. Use a column heading to sort.</p><div class="tbl-wrap tgol-table-scroll" role="region" aria-label="Task table columns" tabindex="0" data-keep="tbl:${key}"><table class="tbl" style="width:${totalW}px" aria-label="Tasks table">
    <colgroup>${cols.map(c => `<col data-col="${c[0]}" style="width:${w(c)}px">`).join('')}</colgroup>
    <thead><tr>${cols
      .map(([field, label]) => {
        const sortable = field !== 'labels' && field !== 'deps';
        const sorted = sortable && v.sort.f === field;
        return `<th class="${field === 'title' ? 'sticky' : ''}" scope="col"${sorted ? ' aria-sort="' + (v.sort.dir < 0 ? 'descending' : 'ascending') + '"' : ''}>${sortable ? `<button class="thi" type="button" data-a="sortBy" data-key="${key}" data-f="${field}">${label}${sorted ? ic(v.sort.dir < 0 ? 'arrow-down' : 'arrow-up', 11) : ''}</button>` : `<span>${label}</span>`}<span class="rsz" data-rsz="${field}" data-key="${key}" aria-hidden="true"></span></th>`;
      })
      .join('')}</tr></thead>
    <tbody>${groups
      .map(
        g => `${v.group !== 'none' ? `<tr class="grow-row"><td class="sticky" colspan="${cols.length}"><span class="row" style="gap:6px">${g.html || ''}${esc(g.name)}<span class="faint" style="font-weight:500">${g.tasks.length}</span></span></td></tr>` : ''}
      ${g.tasks.map(t => `<tr data-ctx="task" data-id="${t.id}">${cols.map(c => tcell(t, c[0], taskIndex)).join('')}</tr>`).join('')}`,
      )
      .join('')}
      <tr><td class="sticky cellbtn" data-a="newTask" ${p ? `data-project="${p.id}"` : ''} colspan="${cols.length}" style="color:var(--text-3)"><span class="row" style="gap:6px">${ic('plus', 14)}New task</span></td></tr>
    </tbody></table></div>`;
}
