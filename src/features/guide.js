/** Follow real work, so cancelling a dialog or undoing an edit never fakes progress. */
export function guideStep(projects, tasks, focusIds) {
  const available = new Map(projects.map(p => [p.id, p]));
  if (!available.size) return { step: 1, action: 'newProject' };
  const open = tasks.filter(t => t.status !== 'done' && !t.archived && available.has(t.project));
  const focused = open.find(t => focusIds.includes(t.id));
  if (focused) return { step: 3, action: 'board', project: available.get(focused.project) };
  if (open.length) return { step: 2, action: 'pickFocus' };
  return { step: 1, action: 'newTask', project: projects[0] };
}
