// Only ordinary changes to different existing tasks are safe to replay automatically.
const editable = new Set(['title', 'desc', 'status', 'assignee', 'priority', 'start', 'due', 'estimate', 'updated', 'completedAt', 'labels', 'subtasks']);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function changedFields(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(field => !same(before[field], after[field]));
}

function changes(base, candidate) {
  const lists = ['project', 'labels', 'events', 'comments'];
  if (lists.some(key => !same(base[key], candidate[key])) || base.tasks.length !== candidate.tasks.length) return null;
  const altered = new Map();
  for (let index = 0; index < base.tasks.length; index++) {
    const before = base.tasks[index];
    const after = candidate.tasks[index];
    if (before.id !== after.id) return null;
    const fields = changedFields(before, after);
    if (fields.some(key => !editable.has(key))) return null;
    if (fields.length) altered.set(before.id, { after, fields });
  }
  return altered;
}

export function rebaseSharedTasks(base, local, remote) {
  const incoming = changes(base, remote);
  const yours = changes(base, local);
  if (!incoming || !yours) return { kind: 'structural' };
  const overlaps = [];
  for (const [id, change] of yours) {
    const other = incoming.get(id);
    if (other && !same(change.after, other.after)) {
      const fields = [...new Set([...change.fields, ...other.fields])].filter(field => field !== 'updated');
      overlaps.push({ id, title: other.after.title || change.after.title, fields, local: change.after, remote: other.after });
    }
  }
  if (overlaps.length) return { kind: 'overlap', overlaps };
  return { kind: 'merged', snapshot: { ...remote, tasks: remote.tasks.map(t => yours.get(t.id)?.after || t) } };
}
