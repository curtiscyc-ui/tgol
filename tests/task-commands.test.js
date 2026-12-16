import assert from 'node:assert/strict';
import test from 'node:test';
import { changeTaskField, nextTaskKey, successorFields, taskRecord } from '../src/core/task-commands.js';

test('new task records honor workspace identity, provided timestamps and independent defaults', () => {
  const fields = { project: 'old', nextOccurrenceId: 'next', recurrenceAnchor: { day: 31 }, recursFrom: 'oldTask', title: 'Fixture' };
  const task = taskRecord(fields, 'p', 9, 123);
  assert.equal(task.project, 'p');
  assert.equal(task.order, 10);
  assert.equal(task.created, 123);
  assert.equal(task.updated, 123);
  assert.equal(task.title, 'Fixture');
  for (const k of ['nextOccurrenceId', 'recurrenceAnchor', 'recursFrom']) assert.equal(Object.hasOwn(task, k), false);
  assert.equal(fields.nextOccurrenceId, 'next');
  assert.notEqual(task.subtasks, taskRecord({}, 'p', 0, 0).subtasks);
});

test('sequence computation is deterministic and does not mutate project', () => {
  const p = { key: 'TGOL', seq: 201 };
  assert.deepEqual(nextTaskKey(p), { sequence: 202, key: 'TGOL-202' });
  assert.equal(p.seq, 201);
  assert.deepEqual(nextTaskKey({ key: 'NEW' }), { sequence: 201, key: 'NEW-201' });
});

test('no-op edits do not change task or generate events; completion and reopening return transition data', () => {
  const task = { status: 'todo', labels: ['a'], listening: 'progress' };
  assert.equal(changeTaskField(task, 'labels', ['a'], 10), null);
  assert.equal(changeTaskField(task, 'status', 'todo', 10), null);
  assert.equal(task.listening, 'progress');
  assert.deepEqual(changeTaskField(task, 'status', 'done', 123), { previous: 'todo', value: 'done', completed: true });
  assert.equal(task.completedAt, 123);
  assert.equal(task.prevStatus, 'todo');
  assert.equal(Object.hasOwn(task, 'listening'), false);
  assert.deepEqual(changeTaskField(task, 'status', 'progress', 456), { previous: 'done', value: 'progress', completed: false });
  assert.equal(Object.hasOwn(task, 'completedAt'), false);
  assert.equal(Object.hasOwn(task, 'prevStatus'), false);
});

test('successor draft resets completion and attachments while preserving and detaching subtask data', () => {
  const source = {
    id: 't',
    key: 'A-1',
    status: 'done',
    created: 321,
    completedAt: 456,
    attachments: [{ id: 'f' }],
    subtasks: [{ id: 's', done: true, extra: { detail: 1 } }],
  };
  const draft = successorFields(source, '2028-02-29');
  assert.deepEqual(
    [draft.id, draft.key, draft.status, draft.due, draft.start, draft.completedAt],
    [undefined, undefined, 'todo', '2028-02-29', '2028-02-29', null],
  );
  assert.equal(draft.created, 321); // legacy recurrence copy behavior
  assert.deepEqual(draft.attachments, []);
  assert.equal(draft.subtasks[0].done, false);
  draft.subtasks[0].extra.detail = 2;
  assert.equal(source.subtasks[0].extra.detail, 1);
  assert.equal(source.subtasks[0].done, true);
});
