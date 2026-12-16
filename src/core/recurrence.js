import { addD, iso, parse } from './utils.js';

export const RECUR_DAYS = { Daily: 1, Weekly: 7, 'Every 2 weeks': 14 };
const valid = due => typeof due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due) && iso(parse(due)) === due;

export function nextOccurrence(t) {
  if (t.nextOccurrenceId || !valid(t.due)) return null;
  if (Object.hasOwn(RECUR_DAYS, t.recur)) return { due: iso(addD(parse(t.due), RECUR_DAYS[t.recur])) };
  if (t.recur !== 'Monthly') return null;
  const d = parse(t.due);
  // Keep the series anchor on short months unless this occurrence was manually rescheduled.
  const anchor = t.recurrenceAnchor?.forDue === t.due ? t.recurrenceAnchor.day : d.getDate();
  const day = Number.isInteger(anchor) && anchor >= 1 && anchor <= 31 ? anchor : d.getDate();
  const max = new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate();
  const due = iso(new Date(d.getFullYear(), d.getMonth() + 1, Math.min(day, max)));
  return { due, anchor: { day, forDue: due } };
}

export function existingSuccessor(data, task, next) {
  const candidates = [...data.tasks, ...(data.bin || []).flatMap(entry => entry.tasks || [])];
  // Historical copies had no relationship field but preserved the source's created timestamp
  // and subtask IDs. Use those plus project/title and the previous algorithm's due date.
  const legacyDue = task.recur === 'Monthly' ? iso(addD(parse(task.due), 30)) : next.due;
  const subtaskIds = x => (x.subtasks || []).map(s => s.id);
  return candidates.find(
    x =>
      x.id !== task.id &&
      (x.recursFrom === task.id ||
        (!x.recursFrom &&
          Number.isFinite(task.created) &&
          x.created === task.created &&
          x.project === task.project &&
          x.title === task.title &&
          x.recur === task.recur &&
          (x.due === next.due || x.due === legacyDue) &&
          JSON.stringify(subtaskIds(x)) === JSON.stringify(subtaskIds(task)))),
  );
}
