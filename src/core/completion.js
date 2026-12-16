export const statusState = task => ({
  completedAt: task.completedAt ?? null,
  prevStatus: task.prevStatus ?? null,
});

export function moveTaskStatus(task, to, now = Date.now()) {
  const from = task.status;
  task.status = to;
  if (from === to) return;
  if (to === 'done') {
    task.completedAt = now;
    task.prevStatus = from;
  } else {
    delete task.completedAt;
    delete task.prevStatus;
  }
}

export function restoreTaskCompletion(task, state) {
  if (task.status === 'done' && state?.completedAt != null) task.completedAt = state.completedAt;
  else delete task.completedAt;
  if (task.status === 'done' && state?.prevStatus && state.prevStatus !== 'done') task.prevStatus = state.prevStatus;
  else delete task.prevStatus;
}
