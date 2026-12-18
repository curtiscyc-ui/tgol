import { SHARING_ENABLED } from '../core/shared-feature.js';
import { gradeComparisons, gradePercent } from '../core/grade-comparisons.js';
import { moveTaskStatus, statusState } from '../core/completion.js';
import { guideStep } from './guide.js';
import { arrangeWidgets } from './widgets.js';
import { selectNextTask, selectNextCommitment } from './next-action.js';
import { arrangeTabs, reorderable } from './reorder.js';
import { chooseColor } from './wheel.js';
import { PCOLORS, LABELS, LB } from '../core/constants.js';
import { me, canSee, isSharedProjection } from '../core/store.js';
import { S, D, task, proj, tasksOf, allTasks, save, travel, savedState, visibleProjects } from '../core/store.js';
import { esc, iso, parse, addD, uid, fmtDate, $, $$ } from '../core/utils.js';
import { ic } from '../core/icons.js';
import { statusesFor, layoutFor, sectionName, statusInfo, subjects } from '../core/layouts.js';
import { calendarEvents } from '../core/school.js';
import { recover } from '../core/records.js';
import { isRevisionRetry, readRevisionRetries, revisionRetriesWritable, appendRevisionRetry } from '../core/revision-retries.js';
import { A, updateTask, applyPatch } from '../actions/actions.js';
import { render, go } from '../shell/render.js';
import { mutate, toast } from '../ui/toast.js';
import { PTABS } from '../pages/project.js';

const u = S.ui,
  music = p => p?.id === 'pk0toby' || p?.layoutKind === 'albums',
  today = () => iso(new Date());
const join = (a, fn) => a.map(fn).join(''),
  panel = (name, body, action = '') =>
    `<section class="panel"><div class="panel-h"><h2>${esc(name)}</h2>${action}</div><div class="panel-b">${body}</div></section>`;
const btn = (a, text, attrs = '', cls = 'btn btn-secondary btn-sm') => `<button type="button" class="${cls}" data-x="${a}" ${attrs}>${text}</button>`;
const icon = (a, i, label, attrs = '') => btn(a, ic(i, 14), `aria-label="${esc(label)}" title="${esc(label)}" ${attrs}`, 'ibtn ibtn-xs');
const attrs = (id, sid = '') => `data-id="${esc(id)}" data-sid="${esc(sid)}"`;
const ops = {},
  changes = {};
function dialog(title, html, submit, ok = 'Save') {
  document.querySelector('dialog.studio')?.remove();
  const d = document.createElement('dialog');
  d.className = 'studio';
  d.innerHTML = `<form><div class="modal-h"><h2>${esc(title)}</h2>${icon('close', 'x', 'Close')}</div><div class="modal-b">${html}</div>${submit ? `<div class="modal-f"><span class="sp"></span>${btn('close', 'Cancel')}<button class="btn btn-primary">${esc(ok)}</button></div>` : ''}</form>`;
  document.body.append(d);
  d.onclose = () => d.remove();
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    if (submit && submit(new FormData(e.target)) !== false) d.close();
  };
  d.showModal();
  return d;
}
ops.close = el => el.closest('dialog')?.close();
document.addEventListener(
  'click',
  e => {
    const el = e.target.closest('[data-x]');
    if (!el) return;
    e.stopImmediatePropagation();
    if (!el.matches('input,select,textarea')) e.preventDefault();
    ops[el.dataset.x]?.(el, e);
  },
  true,
);
document.addEventListener('change', e => changes[e.target.dataset.change]?.(e.target));
const line = (label, html) => `<label class="xline"><span>${esc(label)}</span>${html}</label>`;
const input = (name, value = '', type = 'text', extra = '') => `<input class="input" type="${type}" name="${name}" value="${esc(value)}" ${extra}>`;
const options = (a, current) => join(a, ([k, v]) => `<option value="${esc(k)}" ${k === current ? 'selected' : ''}>${esc(v)}</option>`);
function history(redo) {
  if (travel(redo)) {
    render();
    toast(redo ? 'Redone' : 'Undone');
  } else toast('No more changes');
}
ops.undo = () => history(false);
ops.redo = () => history(true);
ops.retry = () => save();
document.addEventListener(
  'keydown',
  e => {
    if (e.target.closest('dialog')) {
      e.stopImmediatePropagation();
      return;
    }
    if (e.target.closest('[data-inline]')) {
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        e.target.value = e.target.defaultValue;
        e.target.blur();
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.target.blur();
      }
      return;
    }
    if (
      (e.metaKey || e.ctrlKey) &&
      ['z', 'y'].includes(e.key.toLowerCase()) &&
      !e.target.closest('input,textarea,select,[contenteditable]') &&
      !u.modals.length
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      history(e.key.toLowerCase() === 'y' || e.shiftKey);
    }
  },
  true,
);
ops.bin = () =>
  dialog(
    'Recycle bin',
    join(
      D().bin || [],
      x =>
        `<div class="xline"><span>${esc(x.name)}<small>${esc(x.kind)} · ${new Date(x.at).toLocaleDateString()}</small></span>${btn('recover', 'Restore', attrs(x.id))}</div>`,
    ) || 'No deleted items.',
  );
ops.recover = el => {
  const e = D().bin.find(x => x.id === el.dataset.id);
  if (!recover(D(), e)) {
    toast('Restore the project first');
    return;
  }
  save();
  el.closest('dialog').close();
  render();
  toast('Restored');
};
function subTree(t, where) {
  const rows = t.subtasks;
  function children(id, depth) {
    return join(
      rows.filter(s => (s.parent || '') === id),
      s => {
        const a = attrs(t.id, s.id),
          kids = rows.some(x => x.parent === s.id),
          fold = u.subFold?.[s.id];
        return `<div class="xsub" style="padding-left:${Math.min(depth, 6) * 12}px">${kids ? icon('fold', fold ? 'chevron-right' : 'chevron-down', 'Toggle children', a) : ''}<input type="checkbox" class="check" data-x="check" ${a} ${s.done ? 'checked' : ''} aria-label="Complete ${esc(s.title)}"><input class="inline-in" data-inline data-x="text" data-change="sub" ${a} aria-label="Edit subtask" style="${s.done ? 'text-decoration:line-through;color:var(--text-3)' : ''}" value="${esc(s.title)}">${icon('child', 'plus', 'Add nested subtask', a)}${where === 'drawer' ? icon('moreSub', 'ellipsis', 'Notes and date', a) : ''}${icon('removeSub', 'x', 'Remove subtask', a)}</div>${u.child === s.id ? newSub(t, s.id) : ''}${kids && !fold ? children(s.id, depth + 1) : ''}`;
      },
    );
  }
  return `<div class="xtree" data-x="tree">${children('', 0)}${newSub(t, '')}</div>`;
}
const newSub = (t, sid) =>
  `<div class="xsub">${ic('plus', 13)}<input class="inline-in" data-x="text" data-add-sub ${attrs(t.id, sid)} placeholder="${sid ? 'Add child' : 'Add subtask'} · Enter" aria-label="Add subtask"></div>`;
function syncParents(t) {
  for (let i = t.subtasks.length - 1; i >= 0; i--) {
    const s = t.subtasks[i],
      kids = t.subtasks.filter(x => x.parent === s.id);
    if (kids.length) s.done = kids.every(x => x.done);
  }
}
function editSub(el, fn) {
  const t = task(el.dataset.id),
    s = t.subtasks.find(x => x.id === el.dataset.sid);
  mutate(() => {
    fn(t, s);
    syncParents(t);
    t.updated = Date.now();
  });
}
ops.check = el =>
  editSub(el, (t, s) => {
    const toggle = x => {
      x.done = el.checked;
      t.subtasks.filter(k => k.parent === x.id).forEach(toggle);
    };
    toggle(s);
  });
ops.fold = el => {
  const k = el.dataset.sid;
  u.subFold ??= {};
  u.subFold[k] = !u.subFold[k];
  render();
};
ops.child = el => {
  u.child = el.dataset.sid;
  render();
  $('input[data-add-sub][data-sid="' + u.child + '"]')?.focus();
};
ops.moreSub = el => A.openSub(el);
ops.removeSub = el =>
  editSub(el, (t, s) => {
    t.subtasks = t.subtasks.filter(x => x !== s);
    for (const x of t.subtasks) if (x.parent === s.id) x.parent = s.parent || '';
  });
changes.sub = el => {
  const s = task(el.dataset.id).subtasks.find(x => x.id === el.dataset.sid);
  if (!el.value.trim()) {
    el.value = s.title;
    return;
  }
  s.title = el.value.trim();
  save();
};
document.addEventListener(
  'keydown',
  e => {
    const el = e.target;
    if (!el.hasAttribute('data-add-sub')) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') {
      u.child = null;
      render();
      return;
    }
    if (e.key !== 'Enter' || e.isComposing || !el.value.trim()) return;
    e.preventDefault();
    const { id, sid } = el.dataset;
    editSub(el, t => {
      t.subtasks.push({ id: uid('s'), parent: sid, title: el.value.trim(), done: false });
      if (sid && u.subFold) delete u.subFold[sid];
    });
    $('input[data-add-sub][data-id="' + id + '"][data-sid="' + sid + '"]')?.focus();
  },
  true,
);
function inline(el, value, commit) {
  const i = document.createElement('input');
  i.className = 'input xrename';
  i.dataset.inline = '';
  i.dataset.x = 'text';
  i.defaultValue = value;
  i.value = value;
  el.replaceWith(i);
  i.focus();
  i.select();
  i.onblur = () => {
    if (!i.isConnected) return;
    const v = i.value.trim();
    if (v && v !== value) commit(v);
    else render();
  };
}
let pendingClick;
document.addEventListener(
  'click',
  e => {
    const label = e.target.closest('.kcard .top .title,.trow .tt');
    if (!label || (e.detail === 0 && label.matches('[data-board-task]'))) return;
    const id = label.closest('[data-drag-card],[data-task-row]').dataset.id;
    e.stopImmediatePropagation();
    clearTimeout(pendingClick);
    if (e.detail >= 2) inline(label, task(id).title, v => updateTask(id, { title: v }));
    else
      pendingClick = setTimeout(() => {
        if (label.isConnected) A.openTask(label.matches('[data-board-task]') ? label : { dataset: { id } });
      }, 270);
  },
  true,
);
document.addEventListener(
  'dblclick',
  e => {
    if (e.target.closest('[data-inline],.trow .tt')) e.stopImmediatePropagation();
  },
  true,
);
function decorateTasks() {
  for (const card of $$('.kcard,.trow[data-task-row]')) {
    const t = task(card.dataset.dragCard || card.dataset.taskRow);
    if (!t) continue;
    const board = card.classList.contains('kcard'),
      expanded = u.openTasks[t.id],
      n = t.subtasks.length;
    if (board) {
      const trigger = btn(
        'expand',
        ic(expanded ? 'chevron-down' : 'chevron-right', 13) + (n ? ' ' + t.subtasks.filter(s => s.done).length + '/' + n : ' Subtask'),
        attrs(t.id) + ` aria-expanded="${!!expanded}"`,
        'xtoggle',
      );
      const bar = card.querySelector('.subp');
      if (bar) {
        bar.dataset.x = 'expand';
        bar.dataset.id = t.id;
        bar.innerHTML =
          trigger +
          bar.querySelector('.prog')?.outerHTML.replace('undefined', '') +
          `<small>${Math.round((t.subtasks.filter(s => s.done).length / n) * 100)}%</small>`;
      } else card.querySelector('.meta')?.insertAdjacentHTML('beforebegin', trigger);
      if (expanded) card.querySelector('.meta')?.insertAdjacentHTML('beforebegin', subTree(t, 'board'));
    } else {
      if (!n) card.querySelector('.ttl>span:first-child')?.replaceWith(makeButton(t));
      if (expanded) {
        const next = card.nextElementSibling;
        if (next?.classList.contains('subrows')) next.innerHTML = subTree(t, 'list');
      }
    }
    const badge = t.subject || t.section;
    if (badge && ['pnuapy7', D().schoolCalendarId].includes(t.project))
      card.querySelector(board ? '.top' : '.ttl')?.insertAdjacentHTML(board ? 'beforebegin' : 'beforeend', pill(badge));
  }
  const t = task(u.drawer);
  if (t && !u.subOpen) {
    const sec = $('#d-sub')?.closest('.dsec');
    if (sec) {
      sec.querySelectorAll('.subt').forEach(el => el.remove());
      sec.insertAdjacentHTML('beforeend', subTree(t, 'drawer'));
    }
  }
}
function makeButton(t) {
  const b = document.createElement('button');
  b.className = 'ibtn ibtn-xs';
  b.dataset.x = 'expand';
  b.dataset.id = t.id;
  b.title = 'Subtasks';
  b.innerHTML = ic('chevron-right', 13);
  return b;
}
ops.expand = el => A.expandRow(el);

const colors = ['#c85c51', '#4782ce', '#239780', '#a574cd', '#c28b34', '#5270d0', '#419654', '#bb6387', '#657585', '#ef8245'];

const tone = name =>
  (Object.hasOwn(D().subjectColors || {}, name) && D().subjectColors[name]) ||
  colors[subjects().indexOf(name)] ||
  colors[[...String(name)].reduce((n, c) => n + c.charCodeAt(), 0) % colors.length];
const pill = name => `<span class="xpill" style="--tone:${tone(name)}">${esc(name)}</span>`;
const minutes = s => Number(s.split(':')[0]) * 60 + Number(s.split(':')[1]);
const clock = () => new Date().getHours() * 60 + new Date().getMinutes();
const schoolId = () => D().schoolCalendarId;
const lessons = () => calendarEvents(schoolId()).filter(e => e.code);
const dayLessons = ds => lessons().filter(e => e.date === ds);
function cycle(ds) {
  const delta = (Date.parse(ds) - Date.parse('2027-01-04')) / 86400000;
  if (ds < '2026-12-01' || ds > '2027-06-30') return '';
  return 'Week ' + ((Math.floor(delta / 7) + (ds < '2027-01-04' ? 1 : 0)) % 2 === 0 ? 'A' : 'B');
}
function upcomingLesson() {
  const day = today(),
    now = clock();
  return lessons()
    .filter(x => x.date > day || (x.date === day && minutes(x.time) > now))
    .sort((a, b) => a.date.localeCompare(b.date) || minutes(a.time) - minutes(b.time))[0];
}
function nextLesson() {
  const e = upcomingLesson();
  if (!e) return 'No upcoming lessons';
  const diff = minutes(e.time) - clock();
  return `<b>Next · ${esc(e.title)}</b> &nbsp; ${e.date === today() ? 'in ' + diff + ' min' : fmtDate(e.date)} · ${e.time} · ${esc(e.room)}`;
}
function upNextBody() {
  const e = upcomingLesson();
  if (!e) return '<small>No upcoming lessons</small>';
  const start = parse(e.date);
  start.setMinutes(minutes(e.time));
  const remaining = Math.max(0, Math.ceil((start.getTime() - Date.now()) / 60000));
  const days = Math.floor(remaining / 1440),
    hours = Math.floor((remaining % 1440) / 60);
  const time = days ? days + 'd ' + hours + 'h' : (hours ? hours + 'h ' : '') + (remaining % 60) + 'm';
  const day = e.date === today() ? 'Today' : start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return `<div class="next-class"><div><strong>${esc(e.title)}</strong><small>${esc([day, e.time, e.room].filter(Boolean).join(' · '))}</small></div><b>in ${time}</b></div>`;
}
function lessonWidget() {
  const list = dayLessons(today());
  return panel(
    "Today's timetable",
    `${(u.route === 'home' ? layoutPrefs('widgets') : S.prefs).widgetsHidden?.includes('upNext') ? '<div class="xnext" data-next>' + nextLesson() + '</div>' : ''}${join(list, e => `<div class="xline"><span class="num">${e.time}–${e.end}</span>${pill(e.title)}<small>${esc(e.room)}</small></div>`) || '<small>No classes today</small>'}`,
    btn('jumpCal', cycle(today()) || 'Calendar'),
  );
}
ops.jumpCal = () => {
  u.calDate = today();
  u.calMode = 'week';
  go('project', { id: schoolId(), tab: 'calendar' });
};
function clockTick() {
  refreshNextActionCommitment();
  const grid = $('.xwidgets, [data-retry-day]');
  if (
    grid &&
    grid.dataset.day !== today() &&
    !document.querySelector('dialog[open],input:focus,textarea:focus,[contenteditable]:focus') &&
    !u.drawer &&
    !u.pop &&
    !u.modals.length
  ) {
    render();
    return;
  }
  $$('[data-up-next]').forEach(el => (el.innerHTML = upNextBody()));
  $$('[data-next]').forEach(el => (el.innerHTML = nextLesson()));
  $$('[data-now]').forEach(el => {
    const m = clock();
    el.style.top = (m - 450) * 1.15 + 'px';
    el.hidden = m < 450 || m > 960 || el.dataset.now !== today();
  });
}
setInterval(clockTick, 30000);
window.addEventListener('focus', clockTick);
function weekGrid() {
  const cur = parse(u.calDate),
    start = addD(cur, -((cur.getDay() - S.prefs.weekStart + 7) % 7));
  const ds = Array.from({ length: 7 }, (_, i) => iso(addD(start, i)));
  const due = tasksOf(schoolId()).filter(t => S.prefs.layers?.[t.section === 'Exams' ? 'Exams' : 'Assignments'] !== false);
  return `<div class="xweek" data-keep="timetable"><div class="xweekgrid"><div></div>${join(ds, d => `<b class="xday ${today() === d ? 'xtoday' : ''}">${parse(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</b>`)}
 <small>Due</small>${join(
   ds,
   d =>
     `<div class="xdue" data-drop-day="${d}">${join(
       due.filter(t => t.due === d),
       t => btn('open', esc(t.title), attrs(t.id), 'xdued'),
     )}${
       S.prefs.layers?.Events === false
         ? ''
         : join(
             D().events.filter(e => e.project === schoolId() && e.date === d),
             e => `<button class="xdued" data-a="pop" data-pop="event" data-id="${e.id}">${esc(e.time + ' ' + e.title)}</button>`,
           )
     }${btn('dueAdd', '+', `data-date="${d}" title="New assignment"`, 'ibtn ibtn-xs')}</div>`,
 )}
 <div class="xhours">${join([8, 9, 10, 11, 12, 13, 14, 15], h => `<small style="top:${(h * 60 - 450) * 1.15 - 7}px">${h}:00</small>`)}</div>
 ${join(ds, d => `<div class="xhours gridlines" data-drop-day="${d}">${S.prefs.layers?.Lessons === false ? '' : join(dayLessons(d), e => `<button data-a="pop" data-pop="event" data-id="${e.id}" class="xlesson" style="--tone:${tone(e.title)};top:${(minutes(e.time) - 450) * 1.15}px;height:${(minutes(e.end) - minutes(e.time)) * 1.15 - 1}px"><b>${esc(e.title)}</b><small>${e.time}–${e.end}</small><small>${esc(e.room)}</small></button>`)}<i data-now="${d}"></i></div>`)}
 </div></div>`;
}
ops.eventForm = el => {
  const id = el.dataset.id;
  const row = calendarEvents(current()?.id).find(x => x.id === id);
  u.pop = null;
  render();
  const d = dialog(
    row ? 'Edit event' : 'New event',
    line(
      'Project',
      `<select name="project" class="input" required>${options(
        visibleProjects().map(p => [p.id, p.name]),
        row?.project || current()?.id,
      )}</select>`,
    ) +
      line('Title', input('title', row?.title || '', 'text', 'required autofocus maxlength=140')) +
      line('Date', input('date', row?.date || u.calDate, 'date', 'required')) +
      line('Start', input('time', row?.time || '09:00', 'time', 'required')) +
      line('End', input('end', row?.end || '', 'time')) +
      line('Room', input('room', row?.room || '')),
    f => {
      const entry = Object.fromEntries(f);
      if (!entry.title.trim() || (entry.end && entry.end <= entry.time)) {
        const field = d.querySelector(entry.title.trim() ? '[name=end]' : '[name=title]');
        field.setCustomValidity(entry.title.trim() ? 'End must follow start' : 'Enter a title');
        field.reportValidity();
        field.oninput = () => field.setCustomValidity('');
        return false;
      }
      mutate(() => {
        if (row)
          Object.assign(
            D().events.find(x => x.id === id),
            entry,
          );
        else D().events.push({ ...entry, id: uid('event') });
        u.calDate = entry.date;
      });
    },
  );
};
ops.eventRemove = el => {
  const id = el.dataset.id,
    row = calendarEvents(current()?.id).find(x => x.id === id);
  if (!row) return;
  u.pop = null;
  render();
  dialog(
    row.code ? 'Hide this lesson?' : 'Remove event?',
    esc(row.title) + ' · ' + esc(row.date) + (row.code ? '<p>Only this occurrence will be hidden in TGOL. Restore it from Hidden lessons.</p>' : ''),
    () =>
      mutate(() => {
        if (row.code) (D().hiddenLessons ??= {})[id] = row.date + ' · ' + row.time + ' ' + row.title;
        else D().events = D().events.filter(x => x.id !== id);
      }),
    row.code ? 'Hide' : 'Remove',
  );
};
ops.hiddenLessons = () =>
  dialog(
    'Hidden lessons',
    join(Object.entries(D().hiddenLessons || {}), ([id, name]) => `<label><input type="checkbox" name="restore" value="${esc(id)}"> ${esc(name)}</label>`),
    f =>
      mutate(() => {
        for (const id of f.getAll('restore')) delete D().hiddenLessons[id];
      }),
    'Restore selected',
  );

ops.dueAdd = el => A.newTask({ dataset: { project: schoolId(), due: el.dataset.date } });
function calendarTools() {
  const cal = $('.cal');
  if (!cal) return;
  const school = u.route === 'project' && u.params.id === schoolId();
  const tools = document.createElement('div');
  tools.className = 'xtools';
  tools.innerHTML =
    (school ? `<b>${cycle(u.calDate)}</b><span class="muted" data-next></span>` : '') +
    '<span class="sp"></span>' +
    join(
      [...(school ? ['Lessons'] : []), 'Assignments', 'Exams', ...(!school ? ['Personal'] : [])],
      k => `<label><input class="check" type="checkbox" data-change="layer" data-k="${k}" ${S.prefs.layers?.[k] === false ? '' : 'checked'}> ${k}</label>`,
    );
  if (u.route !== 'mytasks')
    tools.insertAdjacentHTML(
      'beforeend',
      `<label><input class="check" type="checkbox" data-change="layer" data-k="Events" ${S.prefs.layers?.Events === false ? '' : 'checked'}> Events</label>` +
        btn('eventForm', '+ Event') +
        (school && Object.keys(D().hiddenLessons || {}).length ? btn('hiddenLessons', 'Hidden lessons') : ''),
    );
  cal.querySelector('.toolbar').after(tools);
  if (school && u.calMode === 'week') cal.querySelector('.week').outerHTML = weekGrid();
  clockTick();
}
changes.layer = el => {
  (S.prefs.layers ??= {})[el.dataset.k] = el.checked;
  save();
  render();
};
ops.open = el => A.openTask(el);
function taskLines(ts) {
  return (
    join(ts, t => btn('open', `<span class="trunc">${esc(t.title)}</span><small>${t.due ? fmtDate(t.due) : ''}</small>`, attrs(t.id), 'xline xrow')) ||
    '<small>Nothing here yet</small>'
  );
}
const levels = ['Unrated', 'Needs work', 'Practising', 'Confident'];

// Keep original task links intact when changing the revision tracker.
function linkedTopics() {
  const prefs = D().revisionLinks || {};
  return tasksOf(schoolId()).flatMap(t =>
    t.subtasks.map(s => {
      const auto = t.section === 'Revision' || /prep|revision/i.test(t.title);
      const active = prefs[s.id] ?? prefs[t.id] ?? (D().autoRevision !== false && auto);
      return {
        id: s.id,
        title: s.title,
        tid: t.id,
        active,
        subject:
          subjects().find(c =>
            [c, ...Object.keys(D().subjectAliases || {}).filter(k => D().subjectAliases[k] === c)].some(n =>
              s.title.toLowerCase().includes(n.toLowerCase().replace('maths', 'math')),
            ),
          ) ||
          t.subject ||
          (subjects().includes('Other') ? 'Other' : ''),
      };
    }),
  );
}
function topics() {
  return [...linkedTopics().filter(x => x.active), ...(D().topics || [])];
}
ops.unlink = el =>
  mutate(() => {
    (D().revisionLinks ??= {})[el.dataset.id] = false;
  });
ops.links = () => {
  const rows = linkedTopics();
  const d = dialog(
    'Revision sources',
    '<p>Choose which subtasks count. Removing a link keeps the original task and its progress.</p><label><input type="checkbox" name="auto" ' +
      (D().autoRevision !== false ? 'checked' : '') +
      '> Include new revision and prep subtasks automatically</label>' +
      join(
        tasksOf(schoolId()).filter(t => t.subtasks.length),
        t =>
          `<fieldset><legend><label><input type="checkbox" data-parent="${t.id}"> ${esc(t.title)}</label></legend>${join(
            rows.filter(x => x.tid === t.id),
            x => `<label><input name="link" type="checkbox" value="${x.id}" ${x.active ? 'checked' : ''}> ${esc(x.title)}</label>`,
          )}</fieldset>`,
      ),
    f =>
      mutate(() => {
        const selected = new Set(f.getAll('link'));
        const links = (D().revisionLinks ??= {});
        D().autoRevision = f.has('auto');
        for (const x of rows) links[x.id] = selected.has(x.id);
        for (const parent of d.querySelectorAll('[data-parent]')) if (parent.dataset.touched) links[parent.dataset.parent] = parent.checked;
      }),
  );
  for (const set of d.querySelectorAll('fieldset')) {
    const parent = set.querySelector('[data-parent]'),
      items = Array.from(set.querySelectorAll('[name=link]'));
    const update = () => {
      parent.checked = items.every(x => x.checked);
      parent.indeterminate = !parent.checked && items.some(x => x.checked);
    };
    parent.onchange = () => {
      parent.dataset.touched = 'yes';
      items.forEach(x => (x.checked = parent.checked));
    };
    items.forEach(x => (x.onchange = update));
    update();
  }
};
const dot = (action, c, label, extra = '') => btn(action, '', `style="--paint:${esc(c)}" title="${esc(label)}" aria-label="${esc(label)}" ${extra}`, 'pickdot');
function customizeColors() {
  for (const box of $$('.swatches')) {
    const first = box.querySelector('[data-a]');
    if (!first) continue;
    const a = first.dataset.a;
    const value = {
      pformSet: u.pform?.color,
      tformSet: u.tform?.color,
      avColor: me()?.c,
      wsColor: D().ws.c,
      setPref: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    }[a];
    if (!value) continue;
    const c = PCOLORS[value] || value;
    box.removeAttribute('role');
    box.style.maxWidth = 'none';
    box.innerHTML = btn('wheel', '<span class="pickdot" style="--paint:' + esc(c) + '"></span> Color', 'aria-label="Choose color"', 'btn btn-secondary btn-sm');
    box.querySelector('button').onclick = e => {
      e.stopPropagation();
      const set = v => A[a]({ dataset: { ...first.dataset, v } });
      chooseColor(c, set, () => set({ setPref: 'indigo', pformSet: 'indigo', tformSet: 'indigo', wsColor: '#2F2E2A', avColor: '#5A67D8' }[a]));
    };
    box.querySelector('button').removeAttribute('data-x');
  }
}
function entries(kind) {
  return kind === 'subjects' ? subjects().map(name => ({ id: name, name, c: tone(name) })) : D().customLabels || LABELS;
}
function manageItems(kind) {
  const noun = kind === 'subjects' ? 'subject' : 'label';
  u.pop = null;
  render();
  dialog(
    kind === 'subjects' ? 'Subjects' : 'Task labels',
    join(
      entries(kind),
      x =>
        `<div class="xline">${dot('itemColor', x.c, 'Change color', attrs(x.id))}<span class="grow">${esc(x.name)}</span>${btn('itemName', 'Rename', attrs(x.id))}${icon('itemDelete', 'trash-2', 'Remove ' + noun, attrs(x.id))}</div>`,
    ) + btn('itemName', '+ Add ' + noun),
    '',
  ).dataset.kind = kind;
}
ops.subjects = () => manageItems('subjects');
ops.labels = () => manageItems('labels');
function changeItem(el, action) {
  const kind = el.closest('dialog').dataset.kind,
    school = kind === 'subjects',
    items = entries(kind),
    item = items.find(x => x.id === el.dataset.id);
  function commit(name, c) {
    const next = items.slice();
    if (!item) next.push({ name, id: uid('label'), c: '#5374c8' });
    else if (name) next[items.indexOf(item)] = { ...item, name, c };
    else next.splice(items.indexOf(item), 1);
    mutate(() => {
      const data = D();
      if (school) {
        data.subjects = next.map(x => x.name);
        const tones = new Map(next.map(x => [x.name, x.c]));
        data.subjectColors = Object.fromEntries(tones);
        if (item && name !== item.name) {
          for (const row of [...data.tasks, ...(data.grades || []), ...(data.topics || [])]) if (row.subject === item.name) row.subject = name || '';
          for (const key of ['course', 'schoolSubject']) if (u[key] === item.name) u[key] = name || '';
          for (const [key, v] of Object.entries(data.subjectAliases || {})) if (v === item.name) data.subjectAliases[key] = name || key;
          (data.subjectAliases ??= {})[item.name] = name || item.name;
        }
      } else {
        data.customLabels = next;
        if (item && !name) {
          for (const row of [...data.tasks, u.form].filter(Boolean)) if (row.labels) row.labels = row.labels.filter(id => id !== item.id);
          for (const view of [...Object.values(S.views), ...data.savedViews])
            for (const f of view.filters || []) if (f.f === 'labels') f.v = f.v.filter(id => id !== item.id);
        }
      }
    });
    manageItems(kind);
  }
  if (action === 'color')
    return chooseColor(
      item.c,
      c => commit(item.name, c),
      () => commit(item.name, '#5374c8'),
    );
  if (action === 'delete')
    return dialog(
      'Remove ' + item.name + '?',
      school
        ? 'This clears the subject from linked work. Tasks, results, topics and timetable entries stay intact.'
        : 'This removes the label from every task. Tasks stay intact.',
      () => commit(null),
      'Remove',
    );
  const d = dialog(
    (item ? 'Rename ' : 'Add ') + (school ? 'subject' : 'label'),
    input('name', item?.name || '', 'text', 'required autofocus maxlength="50"'),
    f => {
      const name = f.get('name').trim();
      if (!name || items.some(x => x !== item && x.name.toLowerCase() === name.toLowerCase())) {
        const field = d.querySelector('input');
        field.setCustomValidity('Use a unique, non-empty name');
        field.reportValidity();
        field.oninput = () => field.setCustomValidity('');
        return false;
      }
      commit(name, item?.c);
    },
  );
}
ops.itemColor = el => changeItem(el, 'color');
ops.itemName = el => changeItem(el, 'name');
ops.itemDelete = el => changeItem(el, 'delete');
ops.columnColor = el => {
  const owner = which(),
    id = el.dataset.id,
    key = sectionMode() ? 'sectionColors' : 'statusColors';
  const update = c =>
    mutate(() => {
      if (c) (owner[key] ??= {})[id] = c;
      else if (owner[key]) delete owner[key][id];
    });
  chooseColor(owner[key]?.[id] || '#5374c8', update, () => update(null));
};
function scrollViews(e) {
  if (e.ctrlKey || e.shiftKey || e.deltaX || !e.deltaY || e.defaultPrevented) return;
  const wrap = e.target.closest('.board');
  if (!wrap) {
    const page = e.target.closest('.content');
    if (!page || e.target.closest('.list-wrap,.xweek,.xpage,.wcol-b,.drawer,.pop,textarea,select,input,[contenteditable]')) return;
    const inner = page.querySelector('.xweek,.xpage,.list-wrap');
    if (inner && inner.scrollHeight > inner.clientHeight + 1) {
      const before = inner.scrollTop;
      inner.scrollTop += e.deltaY * (e.deltaMode === 1 ? 20 : 1);
      if (before !== inner.scrollTop) e.preventDefault();
    }
    return;
  }
  if (wrap.scrollWidth <= wrap.clientWidth) return;
  const cards = e.target.closest('.bcol-b');
  if (
    cards &&
    cards.scrollHeight > cards.clientHeight + 1 &&
    (e.deltaY < 0 ? cards.scrollTop > 0 : cards.scrollTop + cards.clientHeight < cards.scrollHeight - 1)
  )
    return;
  const before = wrap.scrollLeft;
  wrap.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? wrap.clientWidth : 1);
  if (wrap.scrollLeft !== before) e.preventDefault();
}
document.addEventListener('wheel', scrollViews, { passive: false });

const subjectSelect = (selected = u.course) =>
  line(
    'Subject',
    `<select class="input" name="subject" aria-label="Subject">${options([['', 'Unassigned'], ...subjects().map(x => [x, x])], selected)}</select>`,
  );
function revisionRetryPanel() {
  const data = D();
  if (!revisionRetriesWritable(data)) {
    return panel(
      'Mistake to retry',
      '<p class="retry-empty">Existing retry data could not be read safely. It was left unchanged. Make a backup before troubleshooting.</p>',
    );
  }
  const day = today();
  const rows = readRevisionRetries(data);
  const dateOrder = (a, b) => a.retryDate.localeCompare(b.retryDate) || a.id.localeCompare(b.id);
  const open = rows.filter(row => !row.retriedAt).sort(dateOrder);
  const due = open.filter(row => row.retryDate <= day);
  const upcoming = open.filter(row => row.retryDate > day);
  const done = rows.filter(row => row.retriedAt).sort((a, b) => b.retriedAt.localeCompare(a.retriedAt) || dateOrder(a, b));
  const row = (r, finished) => {
    const timing = finished
      ? 'Retried ' + fmtDate(r.retriedAt)
      : r.retryDate < day
        ? 'Overdue since ' + fmtDate(r.retryDate)
        : r.retryDate === day
          ? 'Due today'
          : 'Retry ' + fmtDate(r.retryDate);
    const context = r.subject ? esc(r.subject) + ' · ' : '';
    return `<li class="retry-item">
      <div><p class="retry-meta">${context}${esc(timing)}</p><strong>${esc(r.mistake)}</strong>
      <p><b>Practice:</b> ${esc(r.action)}</p></div>
      ${finished ? '' : `<div class="retry-actions">${btn('completeRevisionRetry', 'Mark retried', attrs(r.id), 'btn btn-secondary btn-sm')}${btn('rescheduleRevisionRetry', 'Reschedule', attrs(r.id), 'btn btn-ghost btn-sm')}</div>`}
    </li>`;
  };
  const section = (title, items) =>
    items.length
      ? `<h3 class="retry-group-title">${title} <span>${items.length}</span></h3><ul class="retry-list">${join(items, r => row(r, false))}</ul>`
      : '';
  const body = !rows.length
    ? '<p class="retry-empty">Log one mistake, choose what you’ll practise, and set a date to retry it.</p>'
    : section('Due', due) +
      section('Upcoming', upcoming) +
      (done.length
        ? `<details class="retry-history"><summary>Retried (${done.length})</summary><ul class="retry-list">${join(done, r => row(r, true))}</ul></details>`
        : '');
  return panel('Mistake to retry', `<div class="retry-loop" data-retry-day data-day="${day}">${body}</div>`, btn('addRevisionRetry', '+ Log mistake'));
}
ops.addRevisionRetry = () => {
  if (!revisionRetriesWritable(D())) return;
  dialog(
    'Log a mistake',
    '<p>Record what went wrong and the specific thing you’ll try next time.</p>' +
      line('Mistake', input('mistake', '', 'text', 'required maxlength="240" autofocus')) +
      line('Subject or topic (optional)', input('subject', u.course || '', 'text', 'maxlength="100"')) +
      line('Practice action', input('action', '', 'text', 'required maxlength="240"')) +
      line('Retry date', input('retryDate', iso(addD(new Date(), 1)), 'date', 'required min="' + today() + '"')),
    form => {
      const record = {
        id: uid('retry'),
        mistake: String(form.get('mistake') || '').trim(),
        subject: String(form.get('subject') || '').trim(),
        action: String(form.get('action') || '').trim(),
        retryDate: String(form.get('retryDate') || ''),
      };
      if (!isRevisionRetry(record) || record.retryDate < today()) {
        toast('Enter a mistake, a practice action, and a retry date from today onward.', { kind: 'err' });
        return false;
      }
      if (!revisionRetriesWritable(D())) {
        toast('The retry list could not be saved safely.', { kind: 'err' });
        return false;
      }
      return mutate(() => appendRevisionRetry(D(), record));
    },
    'Log mistake',
  );
};
ops.completeRevisionRetry = el => {
  const id = el.dataset.id;
  const row = readRevisionRetries(D()).find(r => r.id === id);
  if (!row || row.retriedAt) return;
  if (
    mutate(() => {
      row.retriedAt = today();
    })
  )
    toast('Marked retried');
};
ops.rescheduleRevisionRetry = el => {
  const id = el.dataset.id;
  const row = readRevisionRetries(D()).find(r => r.id === id);
  if (!row || row.retriedAt) return;
  dialog(
    'Reschedule retry',
    '<p>' +
      esc(row.mistake) +
      '</p>' +
      line('New retry date', input('retryDate', row.retryDate >= today() ? row.retryDate : today(), 'date', 'required autofocus min="' + today() + '"')),
    form => {
      const live = readRevisionRetries(D()).find(r => r.id === id);
      const retryDate = String(form.get('retryDate') || '');
      if (!live || live.retriedAt || retryDate < today() || !isRevisionRetry({ ...live, retryDate })) {
        toast('Choose a valid retry date from today onward.', { kind: 'err' });
        return false;
      }
      return mutate(() => {
        live.retryDate = retryDate;
      });
    },
    'Reschedule',
  );
};
function schoolPage(tab) {
  const subject = u.course || '',
    ts = tasksOf(schoolId()),
    filter = x => !subject || x.subject === subject;
  const topicsHere = topics().filter(filter),
    grades = (D().grades || []).filter(filter),
    conf = D().confidence || {};
  const revision = panel(
    'Revision · ' + topicsHere.filter(x => conf[x.id] === 3).length + '/' + topicsHere.length + ' confident',
    join(
      topicsHere,
      x =>
        `<div class="xline">${pill(x.subject || 'Unassigned')}${x.tid ? btn('open', esc(x.title), attrs(x.tid), 'trunc grow') : `<button class="grow" data-x="topic" data-id="${x.id}" title="Edit topic">${esc(x.title)}</button>`}<select class="input" data-change="confidence" data-id="${x.id}" aria-label="Confidence">${options(
          levels.map((v, i) => [i, v]),
          conf[x.id] || 0,
        )}</select>${x.tid ? icon('unlink', 'x', 'Exclude from revision', attrs(x.id)) : icon('removeRecord', 'x', 'Remove topic', attrs(x.id) + ' data-table="topics"')}</div>`,
    ) || '<small>Add a topic to start tracking revision.</small>',
    btn('links', 'Sources') + btn('topic', '+ Topic'),
  );
  grades.sort((a, b) => b.date.localeCompare(a.date));
  const comparisons = gradeComparisons(grades);
  const trend = g => {
    const match = comparisons.get(g);
    if (!match) return '';
    const prior = match.previous;
    const detail = prior.name + ' (' + prior.date + '): ' + prior.score + '/' + prior.total + ' (' + gradePercent(prior) + '%)';
    if (match.type === 'topic') return `<small class="grade-comparison">${esc('Earlier on this topic: ' + detail + '. Shown for context only.')}</small>`;
    const change = match.delta === 0 ? 'No change' : (match.delta > 0 ? '+' : '') + match.delta + ' percentage points';
    return `<small class="grade-comparison">${esc('Comparison group: ' + g.comparisonGroup + ' · ' + change + ' vs ' + detail)}</small>`;
  };
  const marks = panel(
    'Grades',
    join(
      grades,
      g =>
        `<div class="xline">${pill(g.subject || 'Unassigned')}<button class="grow" data-x="grade" data-id="${g.id}" title="Edit result">${esc(g.name)}<small>${esc(g.date)} · ${g.score}/${g.total}${g.target ? ' · Target ' + g.target + '%' : ''}</small>${g.topic ? '<small>Topic: ' + esc(g.topic) + '</small>' : ''}${trend(g)}</button><b>${gradePercent(g) === null ? '—' : gradePercent(g) + '%'}</b>${icon('removeRecord', 'x', 'Remove grade', attrs(g.id) + ' data-table="grades"')}</div>`,
    ) || '<small>Add a result to compare it with your target.</small>',
    btn('grade', '+ Result'),
  );
  const next = lessons().filter(e => e.title === subject && (e.date > today() || (e.date === today() && minutes(e.time) > clock())))[0];
  const schoolTasks = panel(
    subject || 'Schoolwork',
    taskLines(ts.filter(filter).sort((a, b) => (a.due || 'z').localeCompare(b.due || 'z'))),
    btn('schoolAdd', '+ Assignment'),
  );
  return `<div class="page xpage" data-keep="school:${tab}"><div class="grid2"><div class="stack">${schoolTasks}${subject ? (next ? panel('Next lesson', esc(fmtDate(next.date) + ' · ' + next.time + ' · ' + next.room)) : '') : lessonWidget()}</div><div class="stack">${revisionRetryPanel()}${revision}${marks}</div></div></div>`;
}
ops.clearSubject = () => {
  u[u.params.tab === 'study' ? 'course' : 'schoolSubject'] = '';
  render();
};
ops.schoolAdd = () => {
  A.newTask({ dataset: { project: schoolId(), section: 'Homework' } });
  u.form.subject = u.course || '';
  render();
};
changes.confidence = el =>
  mutate(() => {
    (D().confidence ??= {})[el.dataset.id] = +el.value;
  });
ops.topic = el => {
  const row = D().topics?.find(x => x.id === el.dataset.id);
  dialog('Revision topic', subjectSelect(row?.subject) + line('Topic', input('title', row?.title || '', 'text', 'required autofocus maxlength="120"')), f =>
    mutate(() => {
      if (row) Object.assign(row, Object.fromEntries(f));
      else (D().topics ??= []).push({ id: uid('topic'), ...Object.fromEntries(f) });
    }),
  );
};
ops.grade = el => {
  const row = D().grades?.find(x => x.id === el.dataset.id);
  dialog(
    'Record a result',
    subjectSelect(row?.subject) +
      line('Assessment', input('name', row?.name ?? '', 'text', 'required autofocus')) +
      line('Topic (optional)', input('topic', row?.topic ?? '', 'text', 'maxlength="120"')) +
      line('Comparison group (optional)', input('comparisonGroup', row?.comparisonGroup ?? '', 'text', 'maxlength="80" aria-describedby="grade-group-help"')) +
      '<small id="grade-group-help">Use the same group for results you want to compare, such as timed Paper 1 practice under the same conditions.</small>' +
      line('Date', input('date', row?.date ?? today(), 'date', 'required')) +
      line('Marks', input('score', row?.score ?? '', 'number', 'min="0" step="any" required')) +
      line('Out of', input('total', row?.total ?? 100, 'number', 'min="0.01" step="any" required')) +
      line('Target %', input('target', row?.target ?? '', 'number', 'min="0" max="100"')),
    f => {
      if (+f.get('score') > +f.get('total')) {
        alert('Marks cannot exceed the total.');
        return false;
      }
      mutate(() => {
        if (row) Object.assign(row, Object.fromEntries(f), { score: +f.get('score'), total: +f.get('total') });
        else (D().grades ??= []).unshift({ id: uid('grade'), ...Object.fromEntries(f), score: +f.get('score'), total: +f.get('total') });
      });
    },
  );
};
ops.removeRecord = el =>
  mutate(() => {
    const k = el.dataset.table;
    D()[k] = D()[k].filter(x => x.id !== el.dataset.id);
  });
const listeningDefaults = [
  ['todo', 'Want to listen'],
  ['progress', 'Listening'],
  ['done', 'Finished'],
  ['revisit', 'Revisit'],
  ['favourite', 'Favourites'],
];
function listeningId(t) {
  const id = t.listening || (t.status === 'backlog' ? 'revisit' : ['progress', 'done'].includes(t.status) ? t.status : 'todo');
  return proj(t.project)?.hiddenListening?.includes(id) ? 'unassigned' : id;
}
function albums(p) {
  const ts = tasksOf(p.id),
    rated = ts.filter(t => t.rating != null),
    mean = rated.length ? (rated.reduce((n, t) => n + t.rating, 0) / rated.length).toFixed(1) : '—';
  const listening = listeningDefaults.filter(([id]) => !p.hiddenListening?.includes(id)).map(([id, n]) => [id, p.listenNames?.[id] || n]);
  for (const item of p.listenExtra || []) listening.push([item.id, p.listenNames?.[item.id] || item.name]);
  if (ts.some(t => listeningId(t) === 'unassigned')) listening.unshift(['unassigned', 'Unassigned']);
  const filter = listening.some(([id]) => id === u.albumFilter) ? u.albumFilter : '';
  return `<div class="page xpage" data-keep="albums"><div class="xtools"><b>${ts.length} albums</b><span>${ts.filter(t => t.status === 'done').length} finished</span><span>${rated.length} rated · Average ${mean}</span><span class="sp"></span>${btn('editListening', 'Statuses')}${btn('artToggle', albumArtEnabled() ? 'Turn off Apple artwork' : 'Enable Apple artwork', 'aria-pressed="' + albumArtEnabled() + '"')}</div>
 <div class="xtools">${join([['', 'All'], ...listening], ([k, n]) => btn('musicFilter', esc(n) + ' ' + ts.filter(t => !k || listeningId(t) === k).length, `data-value="${k}" aria-pressed="${filter === k}"`, 'xsubject'))}</div>
 <div class="xalbums">${join(
   ts.filter(t => !filter || listeningId(t) === filter),
   t => `<article data-ctx="task" data-id="${t.id}">
 ${btn('open', `<div class="xcover" data-art="${t.id}">${ic('disc-3', 39)}</div><b>${esc(t.title)}</b>`, attrs(t.id), 'xalbum')}
 ${albumArtEnabled() ? btn('findAlbumArt', 'Find artwork', attrs(t.id), 'btn btn-ghost btn-sm') : ''}<div class="row"><select class="input grow" data-change="listening" data-id="${t.id}" aria-label="Listening status">${options(listening, listeningId(t))}</select><input class="input num" type="number" min="0" max="100" step="1" value="${t.rating ?? ''}" placeholder="/100" data-change="rating" data-id="${t.id}" aria-label="Rate out of 100">${icon('removeAlbum', 'trash-2', 'Remove album', attrs(t.id))}</div></article>`,
 )}</div></div>`;
}
ops.editListening = () => {
  const p = current(),
    all = [...listeningDefaults, ...(p.listenExtra || []).map(x => [x.id, x.name])];
  dialog(
    'Listening statuses',
    '<p>Uncheck to hide a default or remove a custom status. Albums using a removed status return to their board status.</p>' +
      join(
        all,
        ([id, n]) =>
          `<div class="xline"><input aria-label="Keep ${esc(n)}" type="checkbox" name="keep" value="${id}" ${p.hiddenListening?.includes(id) ? '' : 'checked'}>${input(id, p.listenNames?.[id] || n, 'text', 'maxlength=40')}</div>`,
      ) +
      line('Add status', input('extra', '', 'text', 'maxlength=40')),
    f => {
      const keep = f.getAll('keep'),
        extra = f.get('extra').trim();
      if (!keep.length && !extra) {
        alert('Keep one status or add a new one.');
        return false;
      }
      mutate(() => {
        p.hiddenListening = listeningDefaults.map(x => x[0]).filter(id => !keep.includes(id));
        p.listenNames = Object.fromEntries(all.map(([id, n]) => [id, f.get(id).trim() || n]));
        p.listenExtra = (p.listenExtra || []).filter(x => keep.includes(x.id));
        if (extra) p.listenExtra.push({ id: uid('listen'), name: extra });
        for (const t of tasksOf(p.id)) if (t.listening && !keep.includes(t.listening)) delete t.listening;
      });
    },
  );
};
ops.removeAlbum = el => A.delTask(el);
ops.musicFilter = el => {
  u.albumFilter = el.dataset.value;
  render();
};
ops.artToggle = () => {
  S.prefs.appleAlbumArt = !albumArtEnabled();
  if (!albumArtEnabled()) {
    for (const controller of pendingArtwork.values()) controller.abort();
    pendingArtwork.clear();
  }
  save();
  render();
};
changes.rating = el => {
  if (!el.validity.valid) {
    el.reportValidity();
    return;
  }
  updateTask(el.dataset.id, { rating: el.value === '' ? null : +el.value });
};
changes.listening = el => {
  const v = el.value,
    t = task(el.dataset.id);
  mutate(() => {
    if (v === 'unassigned') {
      delete t.listening;
      return;
    }
    if (!listeningDefaults.some(([id]) => id === v)) {
      t.listening = v;
      return;
    }
    applyPatch(t, { status: v === 'revisit' || v === 'favourite' ? 'done' : v });
    t.listening = ['revisit', 'favourite'].includes(v) ? v : null;
  });
};
const pendingArtwork = new Map();
const albumArtEnabled = () => S.prefs.appleAlbumArt === true;
const albumArtKey = (workspace, id) => JSON.stringify(['tgol.apple-art.v1', workspace, id]);
const normalizeAlbumField = value =>
  value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
function appleArtworkUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.mzstatic.com') || url.username || url.password || url.port) return null;
    return url.href.replace('100x100bb', '400x400bb');
  } catch {
    return null;
  }
}
ops.findAlbumArt = el => {
  if (!albumArtEnabled()) return;
  const id = el.dataset.id;
  const workspace = D().ws.id;
  const key = albumArtKey(workspace, id);
  if (pendingArtwork.has(key) || !music(proj(task(id)?.project))) return;
  dialog(
    'Find Apple Music artwork',
    '<p>Only the two fields below are sent to Apple. Task titles, notes and links are not used. Apple also receives your IP address when artwork is searched or displayed.</p>' +
      line('Album title', input('album', '', 'text', 'required maxlength="80"')) +
      line('Artist', input('artist', '', 'text', 'required maxlength="80"')),
    form => {
      const album = String(form.get('album') || '').trim();
      const artist = String(form.get('artist') || '').trim();
      if (![album, artist].every(v => v.length > 0 && v.length <= 80 && !/https?:|www\.|[\r\n@]/i.test(v) && normalizeAlbumField(v))) {
        toast('Enter an album and artist, without links or email addresses.', { kind: 'err' });
        return false;
      }
      lookupAlbumArt({ id, workspace, key, album, artist });
    },
    'Search Apple Music',
  );
};
async function lookupAlbumArt({ id, workspace, key, album, artist }) {
  if (!albumArtEnabled() || pendingArtwork.has(key)) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  pendingArtwork.set(key, controller);
  try {
    const res = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({ entity: 'album', limit: '12', term: album + ' ' + artist }), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('artwork provider error');
    const data = await res.json();
    if (controller.signal.aborted || !albumArtEnabled() || D().ws.id !== workspace || !music(proj(task(id)?.project))) return;
    const found = (Array.isArray(data?.results) ? data.results : []).find(
      m =>
        typeof m?.collectionName === 'string' &&
        typeof m.artistName === 'string' &&
        normalizeAlbumField(m.collectionName) === normalizeAlbumField(album) &&
        normalizeAlbumField(m.artistName) === normalizeAlbumField(artist) &&
        appleArtworkUrl(m.artworkUrl100),
    );
    const url = appleArtworkUrl(found?.artworkUrl100);
    if (!url) {
      toast('No exact match. Check the title and artist, then try again.', { kind: 'err' });
      return;
    }
    try {
      localStorage.setItem(key, url);
    } catch {
      toast('Artwork could not be saved on this device.', { kind: 'err' });
      return;
    }
    paintArt();
    toast('Artwork added');
  } catch {
    if (pendingArtwork.get(key) === controller && albumArtEnabled() && D().ws.id === workspace)
      toast('Artwork lookup failed. Use Find artwork to retry.', { kind: 'err' });
  } finally {
    clearTimeout(timeout);
    if (pendingArtwork.get(key) === controller) pendingArtwork.delete(key);
  }
}
function paintArt() {
  if (!albumArtEnabled()) return;
  const workspace = D().ws.id;
  for (const el of $$('[data-art]')) {
    try {
      const url = appleArtworkUrl(localStorage.getItem(albumArtKey(workspace, el.dataset.art)));
      if (!url || el.querySelector('img')?.getAttribute('src') === url) continue;
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.replaceWith(document.createRange().createContextualFragment(ic('disc-3', 39))), { once: true });
      img.src = url;
      el.replaceChildren(img);
    } catch {
      /* Private storage may be unavailable. */
    }
  }
}
// Home stays above the customizable navigation.
const navNames = {
  inbox: 'Inbox',
  mytasks: 'My Tasks',
  favorites: 'Favorites',
  notifications: 'Notifications',
  overview: 'Overview',
  projects: 'Projects',
  ...(SHARING_ENABLED ? { shared: 'Shared Projects' } : {}),
  tasks: 'Tasks',
  calendar: 'Calendar',
  timeline: 'Timeline',
  activity: 'Activity',
};
const additions = { tomorrowAlert: 'Due tomorrow', upNext: 'Up next', openDays: 'App opens' };
const widgetNames = {
  ...additions,
  focus: 'Today’s focus',
  lessons: 'Today’s timetable',
  tasks: 'My tasks',
  deadlines: 'Upcoming deadlines',
  projects: 'Project progress',
  activity: 'Recent activity',
  nextAction: 'Next action',
};
const defaults = { nav: Object.keys(navNames), widgets: Object.keys(widgetNames) };
// Read across each row. Missing alerts leave the other columns in place.
const dashboardOrder = ['upNext', 'tasks', 'tomorrowAlert', 'lessons', 'activity', 'deadlines', 'openDays', 'focus', 'projects', 'nextAction'];
const expandedHome = () => S.prefs.homeLayout === 'dashboard';
function layoutPrefs(k) {
  if (k !== 'widgets' || !expandedHome()) return S.prefs;
  return (S.prefs.dashboardLayout ??= {
    widgetsOrder: [...dashboardOrder],
    widgetsHidden: [...(S.prefs.widgetsHidden || [])],
    wide: [],
  });
}
ops.homeLayout = el => {
  if (el.getAttribute('aria-pressed') === 'true') return;
  S.prefs.homeLayout = el.dataset.layout;
  layoutPrefs('widgets');
  save();
  render();
  // Home inserts these buttons after the shell restores focus.
  $('.home-layout [aria-pressed="true"]')?.focus({ preventScroll: true });
};
function ordering(k) {
  if (k === 'widgets' && expandedHome()) {
    return [...new Set([...layoutPrefs(k).widgetsOrder, ...dashboardOrder])].filter(id => dashboardOrder.includes(id));
  }
  const saved = S.prefs[k + 'Order'] || [];
  const fresh = k === 'widgets' ? Object.keys(additions).filter(id => !saved.includes(id)) : [];
  if (fresh.includes('tomorrowAlert')) fresh.unshift('tasks');
  return [...new Set([...fresh, ...saved, ...defaults[k]])].filter(x => defaults[k].includes(x));
}
function isWide(id) {
  if (expandedHome()) return layoutPrefs('widgets').wide.includes(id);
  return id === 'tasks' && !S.prefs.widgetsOrder?.includes('tomorrowAlert') ? true : S.prefs.wide?.includes(id);
}
const navStyles = ['Plain', 'Color', 'Blocks'];
const projectViews = ['list', 'tiles', 'covers'];
const selectedStyle = (choices, value) => Math.max(0, choices.indexOf(value));
const iconStyle = value => navStyles[selectedStyle(navStyles, value)].toLowerCase();

function sidebarAppearance() {
  const nav = selectedStyle(navStyles, S.prefs.sidebarNavIconStyle);
  const footer = selectedStyle(navStyles, S.prefs.sidebarFooterIconStyle);
  const project = selectedStyle(projectViews, S.prefs.sidebarProjectView);
  const choice = (name, label, values, selected) =>
    `<fieldset class="side-style-choice"><legend>${label}</legend><div class="side-segments">${values
      .map((value, i) => `<label><input class="side-segment-input" type="radio" name="${name}" value="${i}" ${i === selected ? 'checked' : ''}><span>${value}</span></label>`)
      .join('')}</div></fieldset>`;
  const sample = (key, glyph, label) =>
    `<span data-r="${key}"><span class="nav-glyph">${ic(glyph, 15)}</span>${label}</span>`;
  return `<section class="side-appearance" aria-label="Sidebar appearance">
    <div class="side-heading"><strong>Appearance</strong><small>Live preview</small></div>
    ${choice('sidebarNavIconStyle', 'Navigation icons', navStyles, nav)}
    ${choice('sidebarFooterIconStyle', 'Footer icons', navStyles, footer)}
    ${choice('sidebarProjectView', 'Project display', ['List', 'Large icons', 'Covers'], project)}
    <div class="side-preview" data-nav-icons="${navStyles[nav].toLowerCase()}" data-project-style="${project}">
      ${sample('home', 'house', 'Home')}${sample('inbox', 'inbox', navNames.inbox)}${sample('mytasks', 'circle-check', navNames.mytasks)}
      <span class="sample-project">${ic('folder-kanban', 17)}Project</span>
    </div>
    <div class="side-preview footer-preview" data-nav-icons="${navStyles[footer].toLowerCase()}">
      ${sample('bin', 'trash-2', 'Recycle bin')}${sample('sidebar', 'sliders-horizontal', 'Edit sidebar')}
      ${sample('settings', 'settings', 'Settings')}${sample('user', 'user', 'Me')}
    </div>
  </section>`;
}
function arrange(k) {
  const prefs = layoutPrefs(k);
  const names = k === 'nav' ? navNames : widgetNames;
  const d = dialog(
    k === 'nav' ? 'Sidebar' : expandedHome() ? 'Customize Dashboard' : 'Customize Reader',
    (k === 'nav' ? sidebarAppearance() + '<div class="side-heading"><strong>Navigation items</strong><small>Show, pin or reorder</small></div>' : '') + join(
      ordering(k),
      id =>
        `<div class="xline" data-order="${id}"><label class="grow"><input type="checkbox" name="${id}" ${(k === 'widgets' ? widgetVisible(prefs, id) : !prefs[k + 'Hidden']?.includes(id)) ? 'checked' : ''}> ${names[id]}</label>${k === 'widgets' ? `<label><input type="checkbox" name="wide-${id}" ${isWide(id) ? 'checked' : ''}> Full width</label>` : `<label><input type="checkbox" name="pin-${id}" ${S.prefs.pins?.includes(id) ? 'checked' : ''}> Pin</label>`}${icon('up', 'arrow-up', 'Move up')}${icon('down', 'arrow-down', 'Move down')}</div>`,
    ) +
      (k === 'widgets'
        ? '<b>Include in productivity statistics</b>' +
          join(visibleProjects(), p => `<label><input type="checkbox" name="stats-${p.id}" ${included(p) ? 'checked' : ''}> ${esc(p.name)}</label>`)
        : ''),
    f => {
      const order = $$('dialog [data-order]').map(x => x.dataset.order);
      prefs[k + 'Order'] = order;
      prefs[k + 'Hidden'] = order.filter(id => !f.has(id));
      if (k === 'nav') {
        S.prefs.pins = order.filter(id => f.has('pin-' + id));
        S.prefs.sidebarProjectView = projectViews[Number(f.get('sidebarProjectView'))] || 'list';
        S.prefs.sidebarFooterIconStyle = navStyles[Number(f.get('sidebarFooterIconStyle'))] || 'Plain';
        S.prefs.sidebarNavIconStyle = navStyles[Number(f.get('sidebarNavIconStyle'))] || 'Plain';
      } else {
        prefs.nextActionEnabled = f.has('nextAction');
        prefs.wide = order.filter(id => f.has('wide-' + id));
        S.prefs.exclude = visibleProjects()
          .filter(p => !f.has('stats-' + p.id))
          .map(p => p.id);
      }
      save();
      render();
    },
  );
  d.classList.add('custom-layout');
  if (k === 'nav') {
    d.classList.add('sidebar-customizer');
    d.querySelector('.side-appearance').addEventListener('input', e => {
      const { name, value } = e.target;
      if (name === 'sidebarProjectView') d.querySelector('.side-preview').dataset.projectStyle = value;
      else {
        const preview = name === 'sidebarFooterIconStyle' ? '.footer-preview' : '.side-preview';
        d.querySelector(preview).dataset.navIcons = iconStyle(navStyles[Number(value)]);
      }
    });
  }
  const rows = d.querySelectorAll('[data-order]');
  for (const row of rows) row.insertAdjacentHTML('afterbegin', ic('grip-vertical', 14));
  reorderable(rows);
}
ops.up = el => {
  const row = el.closest('[data-order]');
  if (row.previousElementSibling?.dataset.order) row.previousElementSibling.before(row);
};
ops.down = el => {
  const row = el.closest('[data-order]');
  if (row.nextElementSibling?.dataset.order) row.nextElementSibling.after(row);
};
ops.sidebar = () => arrange('nav');
ops.widgets = () => arrange('widgets');
export function included(p) {
  return !!p && !(S.prefs.exclude || ['pk0toby']).includes(p.id);
}
function focusWidget() {
  const ids = (D().focus?.[today()] || []).filter(task);
  return panel('Today’s focus', taskLines(ids.map(task)), btn('pickFocus', 'Choose tasks'));
}
ops.pickFocus = () =>
  dialog(
    'Today’s focus',
    join(
      allTasks().filter(t => (t.status !== 'done' && included(proj(t.project))) || D().focus?.[today()]?.includes(t.id)),
      t => `<label><input type="checkbox" name="focus" value="${t.id}" ${D().focus?.[today()]?.includes(t.id) ? 'checked' : ''}> ${esc(t.title)}</label>`,
    ),
    f => {
      const ids = f.getAll('focus');
      mutate(() => {
        (D().focus ??= {})[today()] = ids;
      });
    },
  );
// Device-local launch dates, independent of workspace changes.
const openDays = new Set([today()]);
try {
  const key = 'tgol.launchDays.v1';
  const saved = JSON.parse(localStorage.getItem(key) || '[]');
  if (Array.isArray(saved)) for (const d of saved) if (/^\d{4}-\d{2}-\d{2}$/.test(d)) openDays.add(d);
  localStorage.setItem(key, JSON.stringify([...openDays].sort()));
} catch {
  /* Private storage may be unavailable. */
}

function opensWidget() {
  const now = new Date();
  const first = addD(now, -105 - ((now.getDay() + 6) % 7));
  let count = 0;
  const rows = Array.from({ length: 112 }, (_, i) => {
    const date = iso(addD(first, i));
    if (date > today()) return '<i></i>';
    const opened = openDays.has(date);
    if (opened) count++;
    return `<i class="day ${opened ? 'opened' : ''} ${date === today() ? 'current' : ''}" title="${date} · ${opened ? 'Opened' : 'No open recorded'}"></i>`;
  });
  const label = count + ' ' + (count === 1 ? 'day' : 'days') + ' opened';
  return panel(
    'App opens',
    `<div class="open-history"><strong>${label}</strong><div role="img" aria-label="${label} over 16 weeks" class="open-cells">${rows.join('')}</div><small>16 weeks · This device</small></div>`,
    '<small>' + openDays.size + ' total ' + (openDays.size === 1 ? 'day' : 'days') + '</small>',
  );
}
function tomorrowWidget() {
  const date = iso(addD(new Date(), 1));
  const due = allTasks().filter(t => t.status !== 'done' && t.due === date);
  if (!due.length) return '';
  return `<section class="panel tomorrow-warning" role="status">
    <div class="panel-h warning-title">${ic('triangle-alert', 18)}<strong>${due.length} ${due.length === 1 ? 'task' : 'tasks'} due tomorrow!</strong></div>
    <div class="panel-b">${join(due, t => btn('open', '<b>' + esc(t.title) + '</b><small>' + esc(proj(t.project)?.name) + '</small>' + ic('chevron-right', 15), attrs(t.id), 'warning-task'))}</div>
  </section>`;
}
function widgetVisible(prefs, id) {
  return id === 'nextAction' ? prefs.nextActionEnabled === true : !prefs.widgetsHidden?.includes(id);
}
function nextActionCommitment() {
  const p = proj(schoolId());
  const calendar = calendarEvents().filter(e => {
    const owner = proj(e.project);
    return owner && !owner.archived && canSee(owner);
  });
  const event = selectNextCommitment(p && !p.archived && canSee(p) ? [...calendar, ...lessons()] : calendar, today(), clock());
  return event ? 'Next scheduled: ' + event.title + ' · ' + (event.date === today() ? 'Today' : fmtDate(event.date)) + ' ' + event.time : '';
}
function refreshNextActionCommitment() {
  const el = $('[data-next-action-commitment]');
  if (!el) return;
  const text = nextActionCommitment();
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
}
function nextActionWidget() {
  const eligible = new Set(
    visibleProjects()
      .filter(p => canSee(p) && included(p) && !music(p))
      .map(p => p.id),
  );
  const next = selectNextTask(allTasks(), eligible, D().me, today());
  const commitment = nextActionCommitment();
  let body = '<p class="next-action-empty">No unblocked open tasks with a due date.</p>';
  if (next) {
    const { task: t, kind } = next;
    const reason = kind === 'overdue' ? 'Overdue since ' + fmtDate(t.due) : kind === 'today' ? 'Due today' : 'Next due · ' + fmtDate(t.due);
    body = btn(
      'open',
      `<strong>${esc(t.title)}</strong><span><b>${esc(reason)}</b> · ${esc(proj(t.project)?.name || '')}</span>`,
      attrs(t.id),
      'next-action-task btn btn-ghost',
    );
  }
  return panel('Next action', body + `<p class="next-action-commitment" data-next-action-commitment ${commitment ? '' : 'hidden'}>${esc(commitment)}</p>`);
}
function homeGuide() {
  if (!S.prefs.startGuide || isSharedProjection()) return;
  const projects = visibleProjects().filter(p => canSee(p) && included(p) && p.status !== 'complete');
  const { step, action, project } = guideStep(projects, allTasks(), D().focus?.[today()] || []);
  const name = esc(project?.name || '');
  const [title, description, cta] = {
    newProject: ['Create a project', 'Give related tasks a home. Try a name like “Exam prep” or “Weekend plans”.', 'Create project'],
    newTask: ['What’s one thing you need to do?', 'Add a task to <strong>' + name + '</strong>. Give it a due date to see it on your calendar.', 'Add a task'],
    pickFocus: [
      'Pick a priority for today',
      'Choose an open task and save it to <strong>Today’s focus</strong>. It stays in its project, too.',
      'Choose focus',
    ],
    board: [
      'See your task on the Board',
      'Open <strong>' + name + '</strong> and drag a card to change its status. Switch to List to see the same tasks.',
      'Open Board',
    ],
  }[action];
  const button =
    action === 'pickFocus'
      ? btn('pickFocus', cta, '', 'btn btn-primary')
      : action === 'board'
        ? btn('finishGuide', cta + ic('arrow-right', 15), attrs(project.id), 'btn btn-primary')
        : '<button class="btn btn-primary" data-a="' +
          action +
          '" ' +
          (project ? 'data-project="' + esc(project.id) + '"' : '') +
          '>' +
          ic('plus', 15) +
          cta +
          '</button>';
  $('.content .ph')?.insertAdjacentHTML(
    'afterend',
    '<section class="start-guide" aria-labelledby="guide-heading"><div class="guide-copy" aria-live="polite">' +
      '<div class="guide-progress">' +
      ic('compass', 16) +
      'Getting started · ' +
      step +
      ' of 3</div>' +
      '<h2 id="guide-heading" tabindex="-1">' +
      title +
      '</h2><p>' +
      description +
      '</p></div>' +
      '<div class="guide-actions">' +
      button +
      btn('hideGuide', step === 3 ? 'Finish' : 'Skip guide', '', 'btn btn-ghost') +
      '</div></section>',
  );
}
function closeGuide() {
  delete S.prefs.startGuide;
  save();
}
ops.hideGuide = () => {
  closeGuide();
  render();
  toast('Reopen the guide in Settings → Workspace.');
};
ops.finishGuide = el => {
  closeGuide();
  go('project', { id: el.dataset.id, tab: 'board' });
};
ops.showGuide = () => {
  S.prefs.startGuide = true;
  save();
  go('home');
  $('#guide-heading')?.focus();
};

function dashboard() {
  homeGuide();
  const grid = $('.content .grid2');
  if (!grid) return;
  const [tasks, projects, deadlines, activity] = grid.querySelectorAll('section.panel');
  const html = {
    tasks: tasks?.outerHTML,
    projects: projects?.outerHTML,
    deadlines: deadlines?.outerHTML,
    activity: activity?.outerHTML,
    tomorrowAlert: tomorrowWidget(),
    upNext: proj(schoolId()) ? panel('Up next', '<div data-up-next>' + upNextBody() + '</div>', btn('jumpCal', ic('calendar', 14) + ' Calendar')) : '',
    openDays: opensWidget(),
    focus: focusWidget(),
    nextAction: widgetVisible(layoutPrefs('widgets'), 'nextAction') ? nextActionWidget() : '',
    lessons: proj(schoolId()) ? lessonWidget() : '',
  };
  grid.className = 'xwidgets';
  grid.dataset.day = today();
  const prefs = layoutPrefs('widgets');
  const fullOrder = ordering('widgets');
  const expanded = expandedHome();
  grid.closest('.page').classList.toggle('home-dashboard', expanded);
  const widgets = fullOrder.filter(k => widgetVisible(prefs, k) && html[k]);
  grid.innerHTML = widgets.map(id => html[id]).join('');
  arrangeWidgets(
    grid,
    widgets,
    widgetNames,
    isWide,
    moved => {
      const order = ordering('widgets');
      const queue = [...moved];
      prefs.wide = order.filter(isWide);
      prefs.widgetsOrder = order.map(id => (widgets.includes(id) ? queue.shift() : id));
      save();
    },
    expanded ? fullOrder : null,
  );
  const toggle = ['Reader', 'Dashboard']
    .map(name =>
      btn(
        'homeLayout',
        name,
        `data-layout="${name.toLowerCase()}" aria-pressed="${expanded === (name === 'Dashboard')}"`,
        expanded === (name === 'Dashboard') ? 'on' : '',
      ),
    )
    .join('');
  $('.content .ph .acts')?.insertAdjacentHTML(
    'afterbegin',
    `<div class="seg home-layout" role="group" aria-label="Home layout">${toggle}</div>` + btn('widgets', 'Customize'),
  );
}
function navigation() {
  const nav = $('.side-scroll'),
    group = nav.querySelector('.sgroup');
  nav.dataset.navIcons = iconStyle(S.prefs.sidebarNavIconStyle);
  const footerIcons = $('.side-bot');
  if (footerIcons) footerIcons.dataset.navIcons = iconStyle(S.prefs.sidebarFooterIconStyle);
  const all = ordering('nav')
    .map(k => nav.querySelector('.sitem[data-r="' + k + '"]'))
    .filter(Boolean);
  for (const el of all) {
    const key = el.dataset.r;
    if (S.prefs.navHidden?.includes(key)) el.remove();
    else if (S.prefs.pins?.includes(key)) group.before(el);
    else group.append(el);
  }
  group.querySelector('.sgroup-h')?.remove();
  nav.querySelector('[data-r="members"]')?.remove();
  nav.querySelector('[data-a="newTeam"]')?.closest('.sgroup')?.remove();
  $('.side-bot [data-pop="help"]')?.remove();
  $('.side-bot')?.insertAdjacentHTML(
    'afterbegin',
    btn('bin', ic('trash-2', 15) + '<span>Recycle bin</span>', 'title="Recycle bin"', 'sitem') +
      btn('sidebar', ic('sliders-horizontal', 15) + '<span>Edit sidebar</span>', 'title="Edit sidebar"', 'sitem'),
  );
  for (const item of $$('.side .sitem:not([data-r="project"])')) {
    const glyph = item.firstElementChild;
    if (!glyph || glyph.classList.contains('nav-glyph') || (glyph.localName !== 'svg' && item.dataset.pop !== 'user')) continue;
    const wrap = document.createElement('span');
    wrap.className = 'nav-glyph';
    wrap.setAttribute('aria-hidden', 'true');
    glyph.before(wrap);
    wrap.append(glyph);
  }
  $('.topsearch')?.insertAdjacentHTML(
    'beforebegin',
    btn('retry', esc(savedState), 'data-saved title="Local save status · Click to save"', 'xsave') +
      icon('undo', 'undo-2', 'Undo (Ctrl+Z)') +
      icon('redo', 'redo-2', 'Redo (Ctrl+Y)'),
  );
  $$('[data-a="invite"],[data-a="share"],[data-a="newTeam"],[data-a="requestAccess"]').forEach(x => x.remove());
}

function current() {
  return u.route === 'project' ? proj(u.params.id) : null;
}
const which = () => current() || D();
function sectionMode() {
  return !!$('.pbody [data-mode="sections"]');
}
function columnNames(owner, section) {
  return section ? layoutFor(owner.id).sections.map(id => [id, sectionName(owner, id)]) : statusesFor(owner === D() ? null : owner.id).map(x => [x.id, x.name]);
}
function management() {
  const p = current(),
    owner = which(),
    section = sectionMode();
  const subjectKey =
    p && p.id === schoolId() && ['schoolwork', 'study'].includes(u.params.tab) ? (u.params.tab === 'study' ? 'course' : 'schoolSubject') : null;
  const subjectTools = subjectKey
    ? line(
        'Subject filter',
        `<select class="input" name="subjectFilter">${options([['', 'All subjects'], ...subjects().map(x => [x, x])], u[subjectKey] || '')}</select>`,
      ) + btn('subjects', 'Edit subjects')
    : '';
  const columns = columnNames(owner, section);
  const tabs = p ? Array.from(document.querySelectorAll('.proj-h .tabs [data-tab]')).map(x => [x.dataset.tab, x.textContent.trim()]) : [];
  const key = section ? 'hiddenSections' : 'hiddenColumns';
  const group = (title, items, field) =>
    `<section class="order-block" data-field="${field}"><h3>${title}</h3>${join(
      items,
      ([id, name]) =>
        `<div class="xline" data-order="${esc(id)}">${ic('grip-vertical', 14)}
    <span class="grow">${esc(name)}</span>
    ${field === 'hiddenTabs' ? '' : dot('columnColor', owner[section ? 'sectionColors' : 'statusColors']?.[id] || '#5374c8', 'Column color', attrs(id)) + icon('nameColumn', 'pencil', 'Rename ' + name, attrs(id)) + icon('removeColumn', 'trash-2', 'Delete ' + name, attrs(id))}
    ${icon('up', 'arrow-up', 'Move up')}${icon('down', 'arrow-down', 'Move down')}
    <input type="checkbox" role="switch" aria-label="Show ${esc(name)}" name="${field}" value="${esc(id)}" ${owner[field]?.includes(id) ? '' : 'checked'}></div>`,
    )}</section>`;
  const d = dialog(
    'Customize view',
    '<small>Drag to reorder. Switch off to hide.</small>' +
      (subjectTools ? '<div class="filter-controls">' + subjectTools + '</div>' : '') +
      (p ? group('Tabs', tabs, 'hiddenTabs') : '') +
      group(section ? 'Sections' : 'Columns', columns, key),
    f => {
      if ((p && !f.has('hiddenTabs')) || !f.has(key)) {
        alert('Keep at least one tab and one column visible.');
        return false;
      }
      mutate(() => {
        const order = field => Array.from(d.querySelectorAll('[data-field="' + field + '"] [data-order]'), x => x.dataset.order);
        if (p) {
          const next = order('hiddenTabs');
          if (next.some((id, i) => tabs[i][0] !== id)) p.tabOrder = next;
        }
        const columnOrder = order(key);
        if (columnOrder.some((id, i) => columns[i][0] !== id)) owner[section ? 'sectionOrder' : 'columnOrder'] = columnOrder;
        if (subjectKey) u[subjectKey] = f.get('subjectFilter');
        owner[key] = columns.map(x => x[0]).filter(x => !f.getAll(key).includes(x));
        if (p) {
          p.hiddenTabs = tabs.map(x => x[0]).filter(x => !f.getAll('hiddenTabs').includes(x));
          if (p.hiddenTabs.includes(u.params.tab)) u.params.tab = f.get('hiddenTabs');
        }
      });
    },
  );
  d.classList.add('custom-layout');
  for (const block of d.querySelectorAll('.order-block')) reorderable(block.querySelectorAll('[data-order]'));
}
ops.manage = management;
function setName(owner, section, id, value) {
  const s = value.trim();
  if (!s || columnNames(owner, section).some(([k, n]) => k !== id && n.toLowerCase() === s.toLowerCase())) {
    toast('Use a unique name');
    render();
    return;
  }
  mutate(() => {
    const names = (owner.displayNames ??= {});
    (names[section ? 'sections' : 'stages'] ??= {})[id] = s;
  });
}
ops.nameColumn = el => {
  const id = el.dataset.id,
    owner = which(),
    section = sectionMode();
  const old = columnNames(owner, section).find(x => x[0] === id)?.[1];
  dialog('Rename list', input('name', old, 'text', 'autofocus required maxlength=40'), f => setName(owner, section, id, f.get('name')));
};
ops.removeColumn = el => deleteColumn(el.dataset.id, which(), sectionMode());
function deleteColumn(id, owner, section) {
  const d = D(),
    field = section ? 'section' : 'status',
    k = section ? 'extraSections' : 'extraLists';
  const custom = [d, ...d.projects].find(p => p[k]?.some(x => x.id === id));
  const scope = custom || owner,
    shared = scope === d;
  const values = columnNames(scope, section),
    name = values.find(x => x[0] === id)?.[1];
  if (!name) return;
  const destinations = values.filter(x => x[0] !== id && (!shared || !statusInfo(x[0]).project));
  if (section) destinations.unshift(['', 'Unsorted']);
  if (!destinations.length) {
    toast('Keep one list available');
    return;
  }
  const affected = d.tasks.filter(t => t[field] === id && (shared || t.project === scope.id));
  dialog(
    'Delete “' + name + '”?',
    `<p>${shared ? 'Across all projects' : esc(scope.name)} · ${affected.length} tasks. Tasks will be kept.</p>${line('Move tasks to', `<select name="to" class="input">${options(destinations, section ? '' : 'todo')}</select>`)}`,
    f => {
      const to = f.get('to');
      mutate(() => {
        const entry = { kind: 'List', name, id: uid('bin'), at: Date.now(), owner: shared ? '' : scope.id, k: field, ids: affected.map(t => t.id), to };
        if (custom) {
          entry.list = { ...scope[k].find(x => x.id === id), name };
          entry.field = k;
          scope[k] = scope[k].filter(x => x.id !== id);
        } else {
          entry.defaultKey = id;
          (scope.removedColumns ??= []).push(id);
        }
        (d.bin ??= []).unshift(entry);
        for (const t of affected) {
          if (section) t.section = to;
          else {
            const before = statusState(t);
            moveTaskStatus(t, to);
            (entry.statusStates ??= {})[t.id] = { before, after: statusState(t) };
          }
        }
        for (const t of d.tasks) if ((shared || t.project === scope.id) && t.prevStatus === id) t.prevStatus = to;
        for (const view of [...Object.values(S.views), ...d.savedViews]) {
          if (!shared && !custom && view.project !== scope.id && view !== S.views['p:' + scope.id]) continue;
          for (const filter of view.filters || [])
            if (filter.f === 'status' && filter.v?.includes(id)) filter.v = [...new Set(filter.v.map(v => (v === id ? to : v)))];
        }
        const hidden = section ? 'hiddenSections' : 'hiddenColumns';
        scope[hidden] = (scope[hidden] || []).filter(x => x !== to);
        u.composer = null;
      });
    },
    'Delete list',
  );
}
const deleteAction = el => {
  const id = el.dataset.id;
  u.pop = null;
  render();
  deleteColumn(id, which(), sectionMode());
};
const customizeAction = () => {
  u.pop = null;
  render();
  management();
};
let dragging;
function decorateBoards() {
  const owner = which(),
    section = sectionMode();
  const board = $('.board'),
    key = section ? 'hiddenSections' : 'hiddenColumns';
  const heads = $$('.bcol[data-drop-col],.grp[data-grp-drop]');
  for (const col of heads) {
    const id = col.dataset.dropCol || col.dataset.grpDrop;
    if (!columnNames(owner, section).some(x => x[0] === id)) continue;
    if (owner[key]?.includes(id)) {
      col.hidden = true;
      col.style.display = 'none';
      if (col.matches('.grp')) {
        let row = col.nextElementSibling;
        while (row && !row.matches('.grp')) {
          row.style.display = 'none';
          row = row.nextElementSibling;
        }
      }
      continue;
    }
    const header = col.querySelector('.bcol-h') || col;
    const title = header.querySelector(':scope > .trunc') || Array.from(header.children).find(x => x.tagName === 'SPAN' && !x.className);
    if (title) {
      title.title = 'Double-click to rename';
      title.ondblclick = e => {
        e.stopPropagation();
        inline(title, title.textContent, v => setName(owner, section, id, v));
      };
    }
    if (section && col.matches('.bcol')) {
      for (const node of header.childNodes)
        if (node.nodeType === 3 && node.textContent.trim()) {
          const span = document.createElement('span');
          span.textContent = node.textContent;
          node.replaceWith(span);
          span.ondblclick = () => inline(span, span.textContent, v => setName(owner, true, id, v));
          break;
        }
    }
    if (col.matches('.grp') && !header.querySelector('[data-a=deleteList]'))
      header.insertAdjacentHTML('beforeend', icon('removeColumn', 'trash-2', 'Delete list', attrs(id)));
    header.oncontextmenu = e => {
      if (e.target.closest('input')) return;
      e.preventDefault();
      e.stopPropagation();
      dialog(
        'List options',
        btn('nameColumn', 'Rename', attrs(id)) +
          btn('columnColor', 'Color', attrs(id)) +
          btn('manage', 'Customize view') +
          btn('removeColumn', 'Delete list', attrs(id), 'btn btn-danger-ghost'),
      );
    };
    if (!board || header === col) continue;
    header.draggable = true;
    header.style.cursor = 'grab';
    header.ondragstart = e => {
      if (e.target.closest('input')) {
        e.preventDefault();
        return;
      }
      dragging = id;
      e.dataTransfer.setData('text/plain', id);
      e.stopPropagation();
    };
    header.ondragend = () => {
      dragging = null;
      $$('.xover').forEach(x => x.classList.remove('xover'));
    };
    col.addEventListener('dragover', e => {
      if (!dragging) return;
      e.preventDefault();
      e.stopPropagation();
      $$('.xover').forEach(x => x.classList.remove('xover'));
      col.classList.add('xover');
    });
    col.addEventListener('drop', e => {
      if (!dragging) return;
      e.preventDefault();
      e.stopPropagation();
      const order = Array.from(board.querySelectorAll('[data-drop-col]')).map(x => x.dataset.dropCol);
      const to = order.indexOf(id);
      order.splice(order.indexOf(dragging), 1);
      order.splice(to, 0, dragging);
      dragging = null;
      mutate(() => {
        owner[section ? 'sectionOrder' : 'columnOrder'] = order;
      });
    });
  }
  if (board) {
    const add = $('[data-a="addList"]')?.cloneNode(true);
    if (add) {
      add.classList.add('xaddlist');
      board.append(add);
    }
  }
}
const extras = p => (p.id === schoolId() ? [['study', 'Study', 'book-open']] : music(p) ? [['albums', 'Albums', 'disc-3']] : []);
export function projectTabs(p, base) {
  if (p.projectType === 'blank') return base.filter(([tab]) => tab !== 'calendar');
  return [base[0], ...extras(p), ...base.slice(1)];
}
export function specialPage(p, tab) {
  if (tab === 'study' && p.id === schoolId()) return schoolPage(tab);
  if (tab === 'albums' && music(p)) return albums(p);
  return '';
}
function wireTabs(p, nodes) {
  const ids = [
    ...new Set([
      ...(p.tabOrder || []),
      'overview',
      ...extras(p).map(x => x[0]),
      ...(p.id === schoolId() ? ['schoolwork'] : []),
      ...projectTabs(p, PTABS).slice(1).map(x => x[0]),
      ...D()
        .savedViews.filter(v => v.project === p.id)
        .map(v => 'v:' + v.id),
    ]),
  ];
  arrangeTabs(nodes, p, ids, (order, id, bar) => {
    mutate(() => {
      p.tabOrder = order;
    });
    const moved = $$(bar ? '.proj-h .tabs [data-tab]' : '.side .sub [data-tab]').find(x => x.dataset.id === p.id && x.dataset.tab === id);
    moved?.focus({ preventScroll: true });
    moved?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}
function decorateProject(p) {
  const tab = u.params.tab;
  if (!isSharedProjection()) wireTabs(p, $$('.proj-h .tabs [data-tab]'));
  const strip = $('.proj-h .tabs');
  const active = strip?.querySelector('.tab.on');
  if (active) {
    const rect = active.getBoundingClientRect(),
      bounds = strip.getBoundingClientRect();
    if (rect.right > bounds.right || rect.left < bounds.left) strip.scrollLeft += rect.left - bounds.left - 30;
  }
  $('.proj-h [data-a=editNames]')?.insertAdjacentHTML('beforebegin', icon('manage', 'sliders-horizontal', 'Customize tabs and columns'));
  if (p.id === schoolId() && ['study', 'schoolwork'].includes(tab)) {
    const active = tab === 'study' ? u.course : u.schoolSubject;
    if (active) $('.proj-h [data-x=manage]')?.insertAdjacentHTML('beforebegin', btn('clearSubject', esc(active) + ' ×', 'aria-label="Clear subject filter"'));
  }
  if (music(p) && tab === 'albums') paintArt();
  if (tab === 'board' || tab === 'list' || tab === 'schoolwork') decorateBoards();
}
let memoryKey, memory, activeKey;
function resetMemory() {
  memoryKey = 'gr8r.ui.v3' + (D().ws.id === 'w1' ? '' : '.' + D().ws.id);
  memory = {};
  activeKey = '';
  if (isSharedProjection()) return;
  try {
    memory = JSON.parse(localStorage.getItem(memoryKey) || '{}');
  } catch {
    /* optional */
  }
  Object.assign(u, memory.ui || {});
}
resetMemory();
function remember() {
  if (isSharedProjection()) return;
  memory.ui = { openTasks: u.openTasks, expanded: u.expanded, collapsedGroups: u.collapsedGroups, collapsedCols: u.collapsedCols, subFold: u.subFold };
  try {
    localStorage.setItem(memoryKey, JSON.stringify(memory));
  } catch {
    /* optional */
  }
}

function position() {
  const p = current(),
    key = u.route + '/' + (p?.id || '') + '/' + (u.params.tab || '');
  if (p) (memory.tabs ??= {})[p.id] = u.params.tab;
  const changed = key !== activeKey;
  activeKey = key;
  const scroll = (memory.scroll ??= {});
  for (const [i, el] of $$('.content,.list-wrap,.board,.xpage,.xweek,.bcol-b').entries()) {
    const id = key + '#' + (el.dataset.colBody || i);
    if (!el.dataset.keep) el.dataset.keep = 'position:' + id;
    if (scroll[id] && (changed || (!el.scrollTop && !el.scrollLeft))) {
      const [x, y] = scroll[id];
      el.scrollTo(x, y);
    }
    el.addEventListener(
      'scroll',
      () => {
        scroll[id] = [el.scrollLeft, el.scrollTop];
        remember();
      },
      { passive: true },
    );
  }
  remember();
}
export function lastView(id) {
  const p = proj(id),
    val = memory.tabs?.[id];
  if (!p) return 'board';
  const choices = [
    ...projectTabs(p, PTABS).map(x => x[0]),
    'schoolwork',
    ...D()
      .savedViews.filter(v => v.project === id)
      .map(v => 'v:' + v.id),
  ];
  return [val, p.startView, S.prefs.defaultTab, 'board', ...choices].find(k => k && choices.includes(k) && !p.hiddenTabs?.includes(k)) || 'board';
}
export function enhance() {
  try {
    customizeColors();
    if (!isSharedProjection()) navigation();
    for (const group of $$('.side .sproj .sub')) {
      const p = proj(group.closest('[data-proj-drop]').dataset.projDrop);
      if (p) wireTabs(p, group.querySelectorAll('[data-tab]'));
    }
    const owner = which();
    for (const [id, c] of Object.entries({ ...D().statusColors, ...owner.statusColors })) $('.content')?.style.setProperty('--st-' + id, c);
    for (const col of $$('[data-drop-col],[data-grp-drop]')) {
      const id = col.dataset.dropCol || col.dataset.grpDrop;
      const c = owner.sectionColors?.[id] || owner.statusColors?.[id] || D().statusColors?.[id];
      if (c) {
        col.querySelector('.pdot')?.style.setProperty('--c', c);
        (col.querySelector('.bcol-h') || col).style.boxShadow = 'inset 3px 0 ' + c;
      }
    }
    decorateTasks();
    if (u.route === 'home') dashboard();
    if (current()) decorateProject(current());
    else if (u.route === 'tasks') {
      decorateBoards();
      $('.ph .acts')?.insertAdjacentHTML('afterbegin', icon('manage', 'sliders-horizontal', 'Customize columns'));
    }
    calendarTools();
    position();
  } catch (err) {
    console.error('Workspace controls', err);
  }
}

export function install() {
  A.deleteList = deleteAction;
  A.customizeColumns = customizeAction;
  const original = LABELS.slice();
  function syncOptions() {
    const list = D().customLabels || original;
    LABELS.splice(0, LABELS.length, ...list);
    for (const id of Object.keys(LB)) delete LB[id];
    for (const x of list) LB[x.id] = x;
    for (const k of ['course', 'schoolSubject']) if (u[k] && !subjects().includes(u[k])) u[k] = '';
  }
  window.grUI = { resetMemory, syncOptions, enhance, included, specialPage, projectTabs, lastView };
}
