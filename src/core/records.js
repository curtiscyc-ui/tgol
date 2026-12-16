import { statusState, restoreTaskCompletion } from './completion.js';
import { uid } from './utils.js';
export function captureRemoved(before, after) {
  const entries = [];
  const missing = (a, b) => {
    const retained = new Set((b || []).map(y => y.id));
    return (a || []).filter(x => !retained.has(x.id));
  };
  const gone = missing(before.projects, after.projects);
  for (const p of gone) {
    const tasks = before.tasks.filter(t => t.project === p.id);
    const taskIds = new Set(tasks.map(t => t.id));
    entries.push({
      kind: 'Project',
      name: p.name,
      p,
      tasks,
      files: before.files.filter(f => f.project === p.id),
      comments: before.comments.filter(c => taskIds.has(c.task)),
      dependencyEdges: before.tasks.flatMap(t => (taskIds.has(t.id) ? [] : (t.deps || []).filter(id => taskIds.has(id)).map(id => [t.id, id]))),
      views: before.savedViews.filter(v => v.project === p.id),
    });
  }
  for (const t of missing(before.tasks, after.tasks))
    if (!gone.some(p => p.id === t.project)) {
      entries.push({
        kind: 'Task',
        name: t.title,
        tasks: [t],
        comments: before.comments.filter(c => c.task === t.id),
        links: before.tasks.filter(x => x.deps?.includes(t.id)).map(x => x.id),
      });
    }
  for (const p of [before, ...before.projects]) {
    const dest = p === before ? after : after.projects.find(x => x.id === p.id);
    if (!dest) continue;
    for (const field of ['extraLists', 'extraSections'])
      for (const list of missing(p[field], dest[field])) {
        if (after.bin?.some(e => e.list?.id === list.id)) continue;
        const k = field === 'extraLists' ? 'status' : 'section';
        entries.push({
          kind: 'List',
          name: list.name,
          list,
          field,
          k,
          owner: p === before ? '' : p.id,
          ids: before.tasks.filter(t => t[k] === list.id).map(t => t.id),
          ...(k === 'status'
            ? { statusStates: Object.fromEntries(before.tasks.filter(t => t.status === list.id).map(t => [t.id, { before: statusState(t) }])) }
            : {}),
        });
      }
  }
  for (const entry of entries) (after.bin ??= []).unshift({ ...entry, id: uid('bin'), at: Date.now() });
}
export function recover(d, e) {
  const merge = (key, items) => {
    for (const x of items || []) if (!d[key].some(v => v.id === x.id)) d[key].push(x);
  };
  if (e.p) {
    merge('projects', [e.p]);
    if (!d.projOrder.includes(e.p.id)) d.projOrder.push(e.p.id);
  }
  if (e.list || e.defaultKey) {
    const p = e.owner ? d.projects.find(x => x.id === e.owner) : d;
    if (!p) return false;
    if (e.defaultKey) p.removedColumns = (p.removedColumns || []).filter(k => k !== e.defaultKey);
    else {
      p[e.field] ??= [];
      if (!p[e.field].some(x => x.id === e.list.id)) p[e.field].push(e.list);
    }
    const ids = new Set(e.ids || []);
    for (const t of d.tasks) {
      if (!ids.has(t.id) || (e.owner && e.owner !== t.project) || t[e.k] !== (e.to ?? (e.k === 'section' ? '' : 'todo'))) continue;
      const state = e.statusStates?.[t.id];
      if (e.k === 'status' && state?.after && JSON.stringify(statusState(t)) !== JSON.stringify(state.after)) continue;
      t[e.k] = e.defaultKey || e.list.id;
      if (e.k === 'status') restoreTaskCompletion(t, state?.before);
    }
  } else {
    if (e.tasks.some(t => !d.projects.some(p => p.id === t.project))) return false;
    merge('tasks', e.tasks);
    merge('comments', e.comments);
    merge('files', e.files);
    merge('savedViews', e.views);
    const tasksById = new Map(d.tasks.map(t => [t.id, t]));
    for (const [sourceId, targetId] of e.dependencyEdges || []) {
      const source = tasksById.get(sourceId);
      if (source && tasksById.has(targetId) && !source.deps.includes(targetId)) source.deps.push(targetId);
    }
    for (const id of e.links || []) {
      const t = d.tasks.find(t => t.id === id);
      if (t && !t.deps.includes(e.tasks[0].id)) t.deps.push(e.tasks[0].id);
    }
  }
  d.bin = d.bin.filter(x => x.id !== e.id);
  return true;
}
