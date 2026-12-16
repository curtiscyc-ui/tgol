import { esc, fmtDate } from '../core/utils.js';
import { S } from '../core/store.js';
import { ic } from '../core/icons.js';
import { layoutFor, sectionGroups } from '../core/layouts.js';
import { listHtml } from '../components/task-list.js';
import { kcard } from './board.js';
import { deleteListButton, stPill, prPill } from '../ui/helpers.js';

function add(p, g, label) {
  return `<button class="addcard" data-a="newTask" data-project="${p.id}" data-section="${g.set.section}" aria-label="Add to ${esc(g.name)}">${ic('plus', 14)}${label}</button>`;
}
export function collections(ts, p) {
  return `<div class="board" data-keep="vault">${sectionGroups(ts, p)
    .map(
      g => `<section class="bcol" data-section-drop data-drop-col="${g.key}" aria-label="${esc(g.name)}">
 <div class="bcol-h">${g.html}${esc(g.name)}<span class="cnt">${g.tasks.length}</span>${deleteListButton(g)}</div>
 <div class="bcol-b" data-col-body="${g.key}">${g.tasks.map(t => kcard(t)).join('')}${add(p, g, 'Add item')}</div></section>`,
    )
    .join('')}</div>`;
}
export function groupedList(ts, p, key) {
  const isSchool = layoutFor(p.id).kind === 'school';
  const subject = isSchool ? S.ui.schoolSubject || '' : '';
  const filtered = subject ? ts.filter(t => t.subject === subject) : ts;
  const groups = sectionGroups(filtered, p, subject);
  return '<div class="list-wrap">' + listHtml(groups, key, { project: p.id, keepEmpty: true, drag: false, cols: ['status', 'priority', 'due'] }) + '</div>';
}
export function goalAreas(ts, p) {
  return (
    '<div class="goal-areas">' +
    sectionGroups(ts, p)
      .map(
        g => `<section><div class="bcol-h">${g.html}${esc(g.name)}<span class="cnt">${g.tasks.filter(t => t.status === 'done').length}/${g.tasks.length}</span>${deleteListButton(g)}</div>
 ${g.tasks.map(t => `<button class="goal-entry" data-a="openTask" data-id="${t.id}"><span class="trunc">${esc(t.title)}</span><span class="faint">${t.due ? fmtDate(t.due) : 'No date'}</span></button>`).join('')}${add(p, g, 'Add goal')}</section>`,
      )
      .join('') +
    '</div>'
  );
}
export function financeTable(ts, p) {
  return `<div class="list-wrap"><table class="money-table"><thead><tr><th>Item</th><th>Amount (HKD)</th><th>Priority</th><th>Status</th><th>Due date</th></tr></thead><tbody>
 ${sectionGroups(ts, p)
   .map(
     g => `<tr class="money-section"><th colspan="5">${g.html} ${esc(g.name)} <span class="cnt">${g.tasks.length}</span>${deleteListButton(g)}</th></tr>
 ${g.tasks.map(t => `<tr><td><button class="link" data-a="openTask" data-id="${t.id}">${esc(t.title)}</button></td><td><input type="number" class="input" min="0" step="0.01" data-id="${t.id}" data-blur="amountChange" aria-label="Amount for ${esc(t.title)}" value="${esc(t.amount)}"></td><td><button data-a="pop" data-pop="priority" data-id="${t.id}">${prPill(t.priority)}</button></td><td><button data-a="pop" data-pop="status" data-id="${t.id}">${stPill(t.status, t.project)}</button></td><td><button data-a="pop" data-pop="date" data-field="due" data-id="${t.id}">${fmtDate(t.due) || 'Set date'}</button></td></tr>`).join('')}
 <tr><td colspan="5">${add(p, g, 'Add item')}</td></tr>`,
   )
   .join('')}</tbody></table></div>`;
}
