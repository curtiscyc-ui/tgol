import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run production modules against a fresh non-browser fixture; no profile or network access.
globalThis.document = { querySelectorAll: () => [] };
globalThis.window = {};
globalThis.localStorage = { getItem: () => null };
if (!globalThis.navigator) globalThis.navigator = { platform: '' };

const { captureRemoved, recover } = await import('../src/core/records.js');
const { chooseWorkspace } = await import('../src/core/store.js');
const { seed } = await import('../src/data/seed.js');

function snapshot(savedAt, workspaceVersion = 1) {
  return JSON.stringify({ workspaceVersion, data: seed(), savedAt });
}

test('workspace recovery prefers the newest valid copy and never seeds over unsupported versions', () => {
  assert.equal(chooseWorkspace(snapshot(10), snapshot(11)).doc.savedAt, 11);
  assert.equal(chooseWorkspace(snapshot(10), 'bad JSON').doc.savedAt, 10);
  assert.equal(chooseWorkspace('bad JSON', snapshot(11)).doc.savedAt, 11);
  assert.deepEqual(chooseWorkspace('bad JSON', 'bad JSON'), { doc: null, blocked: true });
  assert.equal(chooseWorkspace(snapshot(10, 2), snapshot(11)).blocked, true);
  assert.deepEqual(chooseWorkspace(null, null), { doc: null, blocked: false });
});

test('recycle bin restores an ordinary task and its dependent task link', () => {
  const before = seed();
  before.tasks = [
    { id: 'a', title: 'A', project: 'p1', deps: [], subtasks: [] },
    { id: 'b', title: 'B', project: 'p1', deps: ['a'], subtasks: [] },
  ];
  const after = globalThis.structuredClone(before);
  after.tasks.shift();
  after.tasks[0].deps = [];
  captureRemoved(before, after);
  assert.equal(after.bin.length, 1);
  assert.equal(recover(after, after.bin[0]), true);
  assert.deepEqual(after.tasks.find(t => t.id === 'b').deps, ['a']);
  assert.equal(after.tasks.find(t => t.id === 'a').title, 'A');
  assert.equal(after.bin.length, 0);
});
