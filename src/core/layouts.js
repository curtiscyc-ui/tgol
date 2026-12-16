import { esc } from './utils.js';
import { STATUSES, ST } from './constants.js';
import { D, proj, visibleProjects, canSee } from './store.js';

export const kits = [
  ['personal', 'Personal', 'zap', 'amber', 'list'],
  ['build', 'Build Lab', 'code', 'violet', 'board'],
  ['goals', 'Goals', 'target', 'teal', 'timeline'],
  ['finance', 'Finance', 'briefcase', 'green', 'table'],
  ['vault', 'Vault', 'layers', 'slate', 'board'],
];
export const layouts = {
  personal: { kind: 'personal', field: 'Routine', sections: ['Daily', 'Weekly', 'Life admin', 'Errands'] },
  build: {
    kind: 'build',
    stages: ['Ideas', 'Planning', 'Building', 'Shipped'],
    field: 'Type',
    sections: ['AI', 'Website', 'App', 'Automation', 'Business', 'Experiment'],
  },
  goals: { kind: 'goals', field: 'Area', sections: ['Academic', 'Technical', 'Career', 'Personal'] },
  finance: { kind: 'finance', field: 'Category', sections: ['Wishlist', 'Subscriptions', 'Savings', 'Purchases'] },
  vault: { kind: 'vault', field: 'Collection', sections: ['AI tools', 'GitHub', 'Learning', 'Entertainment', 'Ideas'] },
};
const school = { kind: 'school', field: 'Work type', sections: ['Homework', 'Exams', 'Revision', 'Coursework'] };
export const subjects = () =>
  D().subjects ?? ['History', 'Maths', 'Chemistry', 'English', 'Economics', 'Physics', 'Biology', 'Global Perspectives', 'Chinese', 'Other'];
export function layoutFor(id) {
  const p = proj(id);
  const base =
    id && id === D().schoolCalendarId
      ? school
      : id === 'pnuapy7'
        ? { kind: 'life', field: 'Category', sections: ['Shopping', 'Errands', 'Social', 'Health', 'Responsibilities', 'Goals'] }
        : layouts[p?.layoutKind];
  if (!base) return base;
  const sections = [...base.sections, ...(p?.extraSections || []).map(x => x.id)].filter(id => !p?.removedColumns?.includes(id));
  return { ...base, sections: ordered(sections, p?.sectionOrder, x => x) };
}
export function sectionName(p, id) {
  return displayName(p, 'sections', id, p.extraSections?.find(x => x.id === id)?.name || id);
}
export function statusInfo(id) {
  if (ST[id]) return ST[id];
  const shared = D().extraLists?.find(x => x.id === id);
  if (shared) return shared;
  for (const p of D().projects) {
    const item = p.extraLists?.find(x => x.id === id);
    if (item) return { ...item, project: p.id, name: displayName(p, 'stages', id, item.name) };
  }
  return { id, name: 'Unsorted' };
}
function ordered(list, order, key) {
  if (!order) return list;
  const rank = x => (order.includes(key(x)) ? order.indexOf(key(x)) : order.length);
  return list.sort((a, b) => rank(a) - rank(b));
}
export function statusesFor(projectId, ts) {
  const p = proj(projectId);
  const extra = [...(D().extraLists || [])];
  const used = ts && new Set(ts.map(t => t.status));
  for (const owner of p ? [p] : visibleProjects().filter(canSee)) {
    for (const item of owner.extraLists || []) {
      if (p || !used || used.has(item.id)) extra.push({ ...item, project: owner.id, name: displayName(owner, 'stages', item.id, item.name) });
    }
  }
  const result = ordered(
    [...STATUSES.slice(0, -1), ...extra, ST.done].filter(s => !(p || D()).removedColumns?.includes(s.id) || used?.has(s.id)),
    (p || D()).columnOrder,
    s => s.id,
  );
  return result.map(s => ({ ...s, name: stageName(p, s) }));
}
export function normalizeList(t) {
  if (t.status?.startsWith('list_') && !statusesFor(t.project).some(s => s.id === t.status)) t.status = 'todo';
  if (t.prevStatus?.startsWith('list_') && !statusesFor(t.project).some(s => s.id === t.prevStatus)) delete t.prevStatus;
}

export const displayName = (p, group, id, fallback) => p?.displayNames?.[group]?.[id] || fallback;
export function stageName(p, status) {
  const stages = p?.id === 'pk0toby' ? ['Revisit', 'Want to listen', 'Listening', 'Finished'] : layoutFor(p?.id)?.stages;
  return displayName(p || D(), 'stages', status.id, stages?.[STATUSES.findIndex(x => x.id === status.id)] || status.name);
}
export function namingGroups(p) {
  const layout = layoutFor(p.id);
  const tabs = [
    ['board', 'Board'],
    ['list', 'List'],
  ];
  if (layout?.kind === 'school') tabs.push(['schoolwork', 'Schoolwork']);
  const groups = [
    ['tabs', 'View tabs', tabs],
    [
      'stages',
      layout?.kind === 'vault' ? 'List statuses' : 'Status columns and list groups',
      [...STATUSES.map((s, i) => [s.id, layout?.stages?.[i] || s.name]), ...(p.extraLists || []).map(x => [x.id, x.name])],
    ],
  ];
  if (layout)
    groups.push([
      'sections',
      layout.kind === 'vault' ? 'Board collections' : layout.field + ' sections',
      layout.sections.map(x => [x, p.extraSections?.find(s => s.id === x)?.name || x]),
    ]);
  return groups;
}
export const sectionOf = t => (layoutFor(t.project)?.sections.includes(t.section) ? t.section : '');
export function sectionGroups(ts, p, subject = '') {
  const layout = layoutFor(p.id);
  const sections = [...layout.sections];
  if (ts.some(t => !sectionOf(t))) sections.unshift('');
  return sections.map(section => ({
    key: section || 'unsorted',
    name: section ? sectionName(p, section) : 'Unsorted',
    html:
      '<span class="pdot" style="--c:var(--' +
      (section ? ['blue', 'violet', 'teal', 'amber', 'rose', 'green'][layout.sections.indexOf(section) % 6] : 'gray') +
      ')"></span>',
    set: { project: p.id, section, assignee: D().me, ...(subject ? { subject } : {}) },
    tasks: ts.filter(t => sectionOf(t) === section),
  }));
}
export function extraFields(t, drawer = false) {
  const layout = layoutFor(t.project);
  if (!layout) return '';
  const data = f => (drawer ? 'data-in="sectionChange" data-id="' + t.id + '" data-f="' + f + '"' : 'data-in="form" data-f="' + f + '"');
  const select = (title, f, values) =>
    '<label>' +
    title +
    '<select class="select" ' +
    data(f) +
    '><option value="">Unsorted</option>' +
    values
      .map(
        v =>
          '<option value="' + esc(v) + '" ' + (t[f] === v ? 'selected' : '') + '>' + esc(f === 'section' ? sectionName(proj(t.project), v) : v) + '</option>',
      )
      .join('') +
    '</select></label>';
  let fields = select(layout.field, 'section', layout.sections);
  if (layout.kind === 'school') fields += select('Subject', 'subject', subjects());
  if (layout.kind === 'finance')
    fields +=
      '<label>Amount (HKD)<input class="input" type="number" min="0" step="0.01" placeholder="0.00" ' +
      (drawer ? 'data-blur="amountChange" data-id="' + t.id + '"' : data('amount')) +
      ' value="' +
      esc(t.amount) +
      '"></label>';
  return '<div class="project-fields">' + fields + '</div>';
}
