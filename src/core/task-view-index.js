/** Per-render indexes. Intentionally not cached across mutations or workspace switches. */
export function commentCounts(comments) {
  const byTask = new Map();
  for (const { task } of comments) byTask.set(task, (byTask.get(task) || 0) + 1);
  return byTask;
}

/** Match Array.find semantics for unexpected duplicate legacy IDs. */
export function itemsById(items) {
  const byId = new Map();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  return byId;
}

/** Only allocate buckets for visible dates. Events precede tasks, preserving input order within each group. */
export function calendarItemsByDate(dates, events, tasks) {
  const byDate = new Map(dates.map(date => [date, []]));
  for (const ev of events) byDate.get(ev.date)?.push({ ev });
  for (const t of tasks) byDate.get(t.due)?.push({ t });
  return byDate;
}
