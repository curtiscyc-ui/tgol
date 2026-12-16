import { LABELS, PCOLORS, PRIOS, PSTAT, STATUSES } from './constants.js';

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/;
const sectionPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.: -]{0,95}$/;
const forbiddenKeys = new Set(Object.getOwnPropertyNames(Object.prototype).concat('prototype'));
const builtInStatuses = new Set(STATUSES.map(x => x.id));
const builtInLabels = new Set(LABELS.map(x => x.id));
const priorities = new Set(PRIOS.map(x => x.id));
const projectColors = new Set(Object.keys(PCOLORS));
const projectStatuses = new Set(Object.keys(PSTAT));
const layouts = new Set(['personal', 'build', 'goals', 'finance', 'vault']);
const colorPattern = /^(?:#[a-fA-F0-9]{6}|var\(--(?:violet|blue|teal|amber|rose|red|green|orange|gray)\))$/;

function fail(field) {
  throw new Error('Invalid shared snapshot: ' + field);
}
function obj(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(field);
  return value;
}
function rows(value, limit, field) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > limit) fail(field);
  return value;
}
function id(value, field, pattern = idPattern) {
  if (typeof value !== 'string' || !pattern.test(value) || forbiddenKeys.has(value)) fail(field);
  return value;
}
function text(value, max, field, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(field);
  return value;
}
function number(value, fallback, field) {
  if (value == null) return fallback;
  if (!Number.isSafeInteger(value) || Math.abs(value) > 8640000000000000) fail(field);
  return value;
}
function date(value, field) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(field);
  const parsed = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) fail(field);
  return value;
}
function time(value, field) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) fail(field);
  return value;
}
function unique(result, field) {
  if (new Set(result.map(x => x.id)).size !== result.length) fail(field);
  return result;
}
function ids(value, limit, field, pattern = idPattern) {
  return [...new Set(rows(value, limit, field).map(v => id(v, field, pattern)))];
}
function membersValue(value, members, field) {
  if (value == null || value === '') return null;
  if (!members.has(id(value, field))) fail(field);
  return value;
}
function listRows(value, field) {
  return unique(
    rows(value, 100, field).map(x => {
      obj(x, field);
      const item = { id: id(x.id, field), name: text(x.name, 100, field, true) };
      if (colorPattern.test(x.c || '')) item.c = x.c;
      return item;
    }),
    field,
  );
}
function nameOverrides(value) {
  if (value == null) return {};
  obj(value, 'display names');
  const out = {};
  for (const group of ['tabs', 'stages', 'sections']) {
    if (value[group] == null) continue;
    const names = Object.entries(obj(value[group], 'display names'));
    if (names.length > 120) fail('display names');
    out[group] = Object.fromEntries(names.map(([k, v]) => [id(k, 'display name key', sectionPattern), text(v, 100, 'display name')]));
  }
  return out;
}
function validateProject(p) {
  obj(p, 'project');
  return {
    id: id(p.id, 'project ID'),
    key: id(p.key ?? 'SHR', 'project key'),
    name: text(p.name, 160, 'project name', true),
    desc: text(p.desc, 16000, 'project description'),
    icon: p.icon == null ? 'folder' : id(p.icon, 'project icon'),
    color: projectColors.has(p.color) || /^#[a-fA-F0-9]{6}$/.test(p.color || '') ? p.color : 'indigo',
    status: projectStatuses.has(p.status) ? p.status : 'active',
    layoutKind: layouts.has(p.layoutKind) ? p.layoutKind : null,
    seq: number(p.seq, 200, 'project sequence'),
    start: date(p.start, 'project start'),
    due: date(p.due, 'project due'),
    extraLists: listRows(p.extraLists, 'project lists'),
    extraSections: listRows(p.extraSections, 'project sections'),
    removedColumns: ids(p.removedColumns, 128, 'removed columns', sectionPattern),
    hiddenColumns: ids(p.hiddenColumns, 128, 'hidden columns', sectionPattern),
    hiddenSections: ids(p.hiddenSections, 128, 'hidden sections', sectionPattern),
    columnOrder: ids(p.columnOrder, 128, 'column order', sectionPattern),
    sectionOrder: ids(p.sectionOrder, 128, 'section order', sectionPattern),
    displayNames: nameOverrides(p.displayNames),
  };
}
function validateSubtasks(input, members) {
  const items = unique(
    rows(input, 300, 'subtasks').map(s => {
      obj(s, 'subtask');
      return {
        id: id(s.id, 'subtask ID'),
        title: text(s.title, 500, 'subtask title'),
        done: s.done === true,
        parent: s.parent ? id(s.parent, 'subtask parent') : '',
        due: date(s.due, 'subtask due'),
        assignee: membersValue(s.assignee, members, 'subtask assignee'),
        notes: text(s.notes, 12000, 'subtask notes'),
      };
    }),
    'duplicate subtask ID',
  );
  const parents = new Map(items.map(s => [s.id, s.parent]));
  for (const s of items) {
    let p = s.parent,
      n = 0;
    while (p) {
      if (!parents.has(p) || p === s.id || ++n > 50) fail('subtask nesting');
      p = parents.get(p);
    }
  }
  return items;
}

/** Rebuild the wire object from an allowlist. Never store arbitrary fields from clients. */
export function validateSharedSnapshot(input, memberIds = []) {
  const source = obj(input, 'snapshot');
  const members = new Set(memberIds);
  const project = validateProject(source.project);
  const localStatuses = new Set(project.extraLists.map(s => s.id));
  const labels = listRows(source.labels, 'labels');
  const labelIds = new Set(labels.map(x => x.id));
  const tasks = unique(
    rows(source.tasks, 2000, 'tasks').map(t => {
      obj(t, 'task');
      if (t.project != null && t.project !== project.id) fail('task project');
      const status = id(t.status ?? 'todo', 'task status');
      if (!builtInStatuses.has(status) && !localStatuses.has(status)) fail('task status');
      return {
        id: id(t.id, 'task ID'),
        project: project.id,
        key: id(t.key ?? t.id, 'task key'),
        title: text(t.title, 500, 'task title', true),
        desc: text(t.desc, 32000, 'task description'),
        status,
        section: t.section ? id(t.section, 'task section', sectionPattern) : '',
        assignee: membersValue(t.assignee, members, 'task assignee'),
        priority: priorities.has(t.priority) ? t.priority : 'none',
        start: date(t.start, 'task start'),
        due: date(t.due, 'task due'),
        estimate: text(t.estimate, 40, 'task estimate'),
        order: number(t.order, 0, 'task order'),
        created: number(t.created, 0, 'task created'),
        updated: number(t.updated, 0, 'task updated'),
        completedAt: number(t.completedAt, null, 'task completed'),
        labels: ids(t.labels, 100, 'task labels').filter(x => builtInLabels.has(x) || labelIds.has(x)),
        deps: ids(t.deps, 100, 'dependencies'),
        subtasks: validateSubtasks(t.subtasks, members),
      };
    }),
    'duplicate task ID',
  );
  const taskIds = new Set(tasks.map(x => x.id));
  for (const t of tasks) if (t.deps.some(x => !taskIds.has(x) || t.id === x)) fail('dependency target');
  const comments = unique(
    rows(source.comments, 4000, 'comments').map(c => {
      obj(c, 'comment');
      const task = id(c.task, 'comment task');
      if (!taskIds.has(task)) fail('comment task');
      return {
        id: id(c.id, 'comment ID'),
        task,
        by: membersValue(c.by, members, 'comment author'),
        text: text(c.text, 12000, 'comment text'),
        at: number(c.at, 0, 'comment timestamp'),
      };
    }),
    'duplicate comment ID',
  );
  const events = unique(
    rows(source.events, 2000, 'events').map(e => {
      obj(e, 'event');
      if (e.project != null && e.project !== project.id) fail('event project');
      const day = date(e.date, 'event date'),
        start = time(e.time, 'event start'),
        end = time(e.end, 'event end');
      if (!day || !start || (end && end <= start)) fail('event schedule');
      return {
        id: id(e.id, 'event ID'),
        project: project.id,
        title: text(e.title, 500, 'event title', true),
        date: day,
        time: start,
        end: end || '',
        room: text(e.room, 200, 'event room'),
      };
    }),
    'duplicate event ID',
  );
  return { project, tasks, comments, labels, events };
}
