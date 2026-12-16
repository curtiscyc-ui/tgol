import { STATUSES } from './constants.js';
import { validateSharedSnapshot } from './shared-project-schema.js';

const statuses = new Set(STATUSES.map(x => x.id));
const safeList = value => (Array.isArray(value) ? value : []);
const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function plainDescription(value) {
  return (typeof value === 'string' ? value : '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)\s*>/gi, '')
    .replace(/<\/(?:p|div|li|h[1-6])\s*>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(x[a-f0-9]+|\d+);|&([a-z]+);/gi, (whole, n, named) => {
      if (!n) return entities[named.toLowerCase()] ?? whole;
      const v = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return v > 0 && v <= 0x10ffff && !(v >= 0xd800 && v <= 0xdfff) ? String.fromCodePoint(v) : whole;
    })
    .trimEnd();
}

function descHtml(value) {
  if (!value) return '';
  const escaped = value.replace(/[&<>"']/g, c => escapes[c]);
  return '<p>' + escaped.replace(/\r\n|\r|\n/g, '<br>') + '</p>';
}

function identityFunction(mapping) {
  return mapping instanceof Map ? id => mapping.get(id) : id => (mapping && Object.hasOwn(mapping, id) ? mapping[id] : undefined);
}

/** Build a distinct copy of one chosen project. The source workspace is never mutated. */
export function extractSharedProject(workspace, projectId, identityMap = {}, { includeUnusedLabels = false } = {}) {
  const raw = safeList(workspace?.projects).find(p => p.id === projectId);
  if (!raw) throw new Error('Shared project source was not found.');
  const resolve = identityFunction(identityMap);
  const memberIds = identityMap instanceof Map ? [...identityMap.values()] : Object.values(identityMap || {});
  const sourceTasks = safeList(workspace.tasks).filter(t => t.project === projectId);
  const taskIds = new Set(sourceTasks.map(t => t.id));
  const commentRows = safeList(workspace.comments).filter(c => taskIds.has(c.task));
  const eventRows = safeList(workspace.events).filter(e => e.project === projectId);
  const usedStatuses = new Set(sourceTasks.map(t => t.status));
  const extra = safeList(raw.extraLists);
  const extraIds = new Set(extra.map(x => x.id));
  // Copy only workspace-wide lists actually used by the chosen project.
  const extraLists = [...extra, ...safeList(workspace.extraLists).filter(x => usedStatuses.has(x.id) && !extraIds.has(x.id))];
  const validStatuses = new Set([...statuses, ...extraLists.map(x => x.id)]);
  const usedLabels = new Set(sourceTasks.flatMap(t => safeList(t.labels)));
  const labels = safeList(workspace.customLabels).filter(x => includeUnusedLabels || usedLabels.has(x.id));
  const omitted = {
    assignees: 0,
    commentAuthors: 0,
    crossProjectDependencies: 0,
    attachments: 0,
    files: 0,
    calendarFeeds: workspace.schoolCalendarId === projectId ? 1 : 0,
    recurrence: 0,
    commentsReactions: 0,
  };
  const remap = (id, key) => {
    if (!id) return null;
    const mapped = resolve(id);
    if (typeof mapped === 'string' && mapped) return mapped;
    omitted[key]++;
    return null;
  };
  const tasks = sourceTasks.map(t => {
    const deps = safeList(t.deps);
    const included = deps.filter(x => taskIds.has(x) && x !== t.id);
    omitted.crossProjectDependencies += deps.length - included.length;
    omitted.attachments += safeList(t.attachments).length;
    if (t.recur) omitted.recurrence++;
    return {
      ...t,
      desc: plainDescription(t.desc),
      deps: included,
      status: validStatuses.has(t.status) ? t.status : 'todo',
      assignee: remap(t.assignee, 'assignees'),
      subtasks: safeList(t.subtasks).map(s => ({ ...s, assignee: remap(s.assignee, 'assignees') })),
    };
  });
  const comments = commentRows.map(c => {
    omitted.commentsReactions += Object.values(c.re || {}).reduce((n, a) => n + safeList(a).length, 0);
    return { ...c, by: remap(c.by, 'commentAuthors') };
  });
  const events = eventRows.filter(e => {
    const imported = !!(e.code || e.teacher || e.period || String(e.id).startsWith('school-') || e.source === 'school');
    if (imported) omitted.calendarFeeds++;
    return !imported;
  });
  omitted.files = safeList(workspace.files).filter(f => f.project === projectId).length;
  const project = { ...raw, extraLists };
  return { snapshot: validateSharedSnapshot({ project, tasks, comments, labels, events }, memberIds), omitted };
}

/** Isolated app projection. Only the separate collaboration route should install it. */
export function projectSharedSnapshot(_workspace, snapshot, members, currentMemberId) {
  const list = safeList(members);
  const memberIds = list.map(m => m.id);
  if (!memberIds.includes(currentMemberId)) throw new Error('A current shared member is required.');
  const data = validateSharedSnapshot(snapshot, memberIds);
  const localMembers = list.map(m => ({
    id: m.id,
    name: typeof m.name === 'string' && m.name.trim() ? m.name.slice(0, 160) : 'Member',
    role: m.role === 'owner' ? 'Owner' : 'Member',
    c: '#5A67D8',
    email: '',
    team: '',
    title: '',
    status: 'active',
    last: 0,
    tz: '',
  }));
  const owner = list.find(m => m.role === 'owner')?.id || currentMemberId;
  const ws = { id: 'shared:' + data.project.id, name: 'Shared project', url: 'shared', c: '#5A67D8', plan: 'Local' };
  return {
    ws,
    workspaces: [ws],
    me: currentMemberId,
    members: localMembers,
    teams: [],
    projects: [{ ...data.project, members: memberIds, lead: owner, team: '', milestones: [], last: 0 }],
    projOrder: [data.project.id],
    customLabels: data.labels,
    tasks: data.tasks.map(t => ({ ...t, desc: descHtml(t.desc), attachments: [], recur: null, fav: false, estimate: t.estimate || null })),
    comments: data.comments.map(c => ({ ...c, re: {} })),
    events: data.events,
    activity: [],
    notifs: [],
    files: [],
    savedViews: [],
    recentSearches: [],
    sessions: [],
    invoices: [],
    bin: [],
    notifPrefs: {},
    tfa: false,
  };
}
