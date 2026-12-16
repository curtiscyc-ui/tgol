import assert from 'node:assert/strict';
import test from 'node:test';
import { rebaseSharedTasks } from '../src/core/shared-rebase.js';

const fixture = () => ({
  project: { id: 'project' },
  tasks: [
    { id: 'a', title: 'A', order: 1, deps: [] },
    { id: 'b', title: 'B', order: 2, deps: [] },
  ],
  labels: [],
  events: [],
  comments: [],
});

test('only disjoint changes to existing task content are combined without mutating inputs', () => {
  const base = fixture(),
    left = structuredClone(base),
    right = structuredClone(base);
  left.tasks[0].title = 'First update';
  right.tasks[1].status = 'done';
  const out = rebaseSharedTasks(base, left, right);
  assert.equal(out.kind, 'merged');
  assert.equal(out.snapshot.tasks[0].title, 'First update');
  assert.equal(out.snapshot.tasks[1].status, 'done');
  assert.equal(right.tasks[0].title, 'A');
  assert.equal(left.tasks[1].status, undefined);
});

test('same-task edits are surfaced together even when different fields changed', () => {
  const base = fixture(),
    left = structuredClone(base),
    right = structuredClone(base);
  left.tasks[0].title = 'Left title';
  right.tasks[0].status = 'done';
  const out = rebaseSharedTasks(base, left, right);
  assert.equal(out.kind, 'overlap');
  assert.deepEqual(out.overlaps[0].fields, ['title', 'status']);
  assert.equal(out.overlaps[0].local.title, 'Left title');
  assert.equal(out.overlaps[0].remote.status, 'done');
});

test('a deletion, order change, link or project change never becomes an automatic retry', () => {
  const base = fixture(),
    left = structuredClone(base);
  left.tasks[0].title = 'Edit on old version';
  const operations = [
    d => d.tasks.shift(),
    d => (d.tasks[1].order = 3),
    d => (d.tasks[1].deps = ['a']),
    d => (d.project.title = 'Changed'),
    d => d.tasks.push({ id: 'new', title: 'New' }),
    d => d.comments.push({ id: 'note', task: 'a' }),
  ];
  for (const operation of operations) {
    const variant = structuredClone(base);
    operation(variant);
    assert.equal(rebaseSharedTasks(base, left, variant).kind, 'structural');
    assert.equal(rebaseSharedTasks(base, variant, left).kind, 'structural');
  }
});
