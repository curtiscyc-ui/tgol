import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.document ??= { querySelectorAll: () => [] };
const { nextOccurrence, existingSuccessor } = await import('../src/core/recurrence.js');
const { moveTaskStatus, statusState } = await import('../src/core/completion.js');
const { recover } = await import('../src/core/records.js');

test('monthly recurrence clamps February and returns to its original calendar-day anchor', () => {
  const feb = nextOccurrence({ recur: 'Monthly', due: '2028-01-31' });
  assert.deepEqual(feb, { due: '2028-02-29', anchor: { day: 31, forDue: '2028-02-29' } });
  assert.equal(nextOccurrence({ recur: 'Monthly', due: feb.due, recurrenceAnchor: feb.anchor }).due, '2028-03-31');
  assert.equal(nextOccurrence({ recur: 'Monthly', due: '2026-01-31' }).due, '2026-02-28');
  assert.equal(nextOccurrence({ recur: 'Monthly', due: '2026-12-31' }).due, '2027-01-31');
  assert.equal(nextOccurrence({ recur: 'Monthly', due: '2028-02-20', recurrenceAnchor: feb.anchor }).due, '2028-03-20');
});

test('daily and weekly recurrence use local calendar days and reject invalid dates', () => {
  assert.equal(nextOccurrence({ recur: 'Daily', due: '2027-03-14' }).due, '2027-03-15');
  assert.equal(nextOccurrence({ recur: 'Weekly', due: '2026-12-28' }).due, '2027-01-04');
  assert.equal(nextOccurrence({ recur: 'Every 2 weeks', due: '2026-12-28' }).due, '2027-01-11');
  for (const due of ['', null, '2027-02-29', '2026-2-1', '2026-04-31']) {
    assert.equal(nextOccurrence({ recur: 'Daily', due }), null);
  }
  assert.equal(nextOccurrence({ recur: 'Custom', due: '2026-01-31' }), null);
});

test('saved successor pointer suppresses respawn even after removal', () => {
  const task = { status: 'todo', recur: 'Monthly', due: '2028-01-31', nextOccurrenceId: 'deleted-successor' };
  moveTaskStatus(task, 'done', 123);
  assert.equal(nextOccurrence(task), null);
  moveTaskStatus(task, 'todo');
  moveTaskStatus(task, 'done', 456);
  assert.equal(nextOccurrence(task), null);
});

test('identifies explicit and matching legacy successors, live or in the recycle bin', () => {
  const original = { id: 't', title: 'Fixture', project: 'p', recur: 'Monthly', due: '2026-01-31', created: 17, subtasks: [{ id: 's' }] };
  const next = nextOccurrence(original);
  const legacy = { ...original, id: 'legacy', due: '2026-03-02' };
  const foreign = { ...legacy, id: 'foreign', subtasks: [{ id: 'unrelated' }] };
  assert.equal(existingSuccessor({ tasks: [original, foreign] }, original, next), undefined);
  assert.equal(existingSuccessor({ tasks: [original, legacy] }, original, next), legacy);
  assert.equal(existingSuccessor({ tasks: [original], bin: [{ tasks: [legacy] }] }, original, next), legacy);
  const linked = { id: 'linked', recursFrom: original.id, due: '2026-07-01', title: 'Renamed' };
  assert.equal(existingSuccessor({ tasks: [original], bin: [{ tasks: [linked] }] }, original, next), linked);
});

function listRecovery(task, old, to, now) {
  const before = statusState(task);
  moveTaskStatus(task, to, now);
  const record = {
    id: 'bin-list',
    owner: task.project,
    k: 'status',
    ids: [task.id],
    to,
    defaultKey: old,
    statusStates: { [task.id]: { before, after: statusState(task) } },
  };
  return { record, data: { projects: [{ id: task.project }], tasks: [task], bin: [record] } };
}

test('restoring a list removes a synthetic completion and restores genuine completion metadata', () => {
  const open = { id: 't', project: 'p', status: 'progress' };
  let { data, record } = listRecovery(open, 'progress', 'done', 123);
  assert.deepEqual(statusState(open), { completedAt: 123, prevStatus: 'progress' });
  assert.equal(recover(data, record), true);
  assert.equal(open.status, 'progress');
  assert.deepEqual(statusState(open), { completedAt: null, prevStatus: null });
  const done = { id: 't', project: 'p', status: 'done', completedAt: 321, prevStatus: 'todo' };
  ({ data, record } = listRecovery(done, 'done', 'todo', 123));
  assert.equal(recover(data, record), true);
  assert.equal(done.status, 'done');
  assert.deepEqual(statusState(done), { completedAt: 321, prevStatus: 'todo' });
});

test('restoring an old list clears stale completion without overwriting later task changes', () => {
  const task = { id: 't', project: 'p', status: 'progress' };
  const { data, record } = listRecovery(task, 'progress', 'done', 123);
  moveTaskStatus(task, 'todo', 345);
  moveTaskStatus(task, 'done', 456);
  assert.equal(recover(data, record), true);
  assert.equal(task.status, 'done');
  assert.deepEqual(statusState(task), { completedAt: 456, prevStatus: 'todo' });
  const old = { ...record };
  delete old.statusStates;
  data.bin.push(old);
  assert.equal(recover(data, old), true);
  assert.equal(task.status, 'progress');
  assert.deepEqual(statusState(task), { completedAt: null, prevStatus: null });
});
