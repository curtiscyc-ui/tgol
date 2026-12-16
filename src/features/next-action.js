const priorities = ['urgent', 'high', 'medium', 'low'];
const rank = value => {
  const index = priorities.indexOf(value);
  return index < 0 ? priorities.length : index;
};
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const validDay = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
};
export function selectNextTask(tasks, eligibleProjects, me, today) {
  const open = new Set(tasks.filter(t => t.status !== 'done').map(t => t.id));
  const candidate = tasks
    .filter(t => eligibleProjects.has(t.project) && t.status !== 'done' && validDay(t.due) && !(Array.isArray(t.deps) && t.deps.some(id => open.has(id))))
    .sort((a, b) => compare(a.due, b.due) || compare(a.assignee !== me, b.assignee !== me) || rank(a.priority) - rank(b.priority) || compare(a.id, b.id))[0];
  if (!candidate) return null;
  return { task: candidate, kind: candidate.due < today ? 'overdue' : candidate.due === today ? 'today' : 'upcoming' };
}

export function selectNextCommitment(events, day, minute) {
  return (
    events
      .flatMap(event => {
        if (!validDay(event.date) || typeof event.time !== 'string' || typeof event.title !== 'string' || !event.title.trim()) return [];
        const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(event.time);
        if (!time) return [];
        const starts = +time[1] * 60 + +time[2];
        return event.date > day || (event.date === day && starts > minute) ? [{ event, starts }] : [];
      })
      .sort((a, b) => compare(a.event.date, b.event.date) || a.starts - b.starts || compare(a.event.id, b.event.id))[0]?.event ?? null
  );
}
