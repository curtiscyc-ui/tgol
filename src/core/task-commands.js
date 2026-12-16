import { moveTaskStatus } from './completion.js';

/** Compute the next project sequence without mutating the project. */
export function nextTaskKey(project) {
  const sequence = (project.seq || 200) + 1;
  return { sequence, key: project.key + '-' + sequence };
}

/** Build a local task record. The action adapter assigns identity and validates project lists. */
export function taskRecord(fields, projectId, maxOrder, now) {
  const task = {
    title: 'Untitled',
    status: 'todo',
    assignee: null,
    priority: 'none',
    due: null,
    start: null,
    labels: [],
    subtasks: [],
    attachments: [],
    deps: [],
    desc: '',
    estimate: null,
    created: now,
    updated: now,
    order: maxOrder + 1,
    fav: false,
    recur: null,
    ...fields,
    project: projectId,
  };
  // Clones/duplicates start independent series until the adapter explicitly links a successor.
  delete task.nextOccurrenceId;
  delete task.recursFrom;
  delete task.recurrenceAnchor;
  return task;
}

/** Apply one field to the supplied draft and describe the change before any UI side effects. */
export function changeTaskField(task, field, value, now) {
  const previous = task[field];
  if (JSON.stringify(previous) === JSON.stringify(value)) return null;
  if (field === 'status') {
    moveTaskStatus(task, value, now);
    delete task.listening;
  } else task[field] = value;
  return { previous, value, completed: field === 'status' && value === 'done' };
}

/** Build the successor payload without changing the completed occurrence. */
export function successorFields(task, due) {
  const cloned = structuredClone(task);
  return {
    ...cloned,
    id: undefined,
    key: undefined,
    status: 'todo',
    due,
    start: due,
    subtasks: cloned.subtasks.map(s => ({ ...s, done: false })),
    completedAt: null,
    attachments: [],
  };
}
