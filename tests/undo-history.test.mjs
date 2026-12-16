import assert from 'node:assert/strict';
import console from 'node:console';
import { createUndoHistory, UNDO_SNAPSHOT_BYTES } from '../src/core/undo-history.js';

const normal = createUndoHistory();
for (let i = 0; i < 50; i++) normal.record(String(i));
assert.deepEqual(normal.stats(), { undo: 45, redo: 0, bytes: 170 });
assert.equal(
  normal.travel(false, () => 'current'),
  '49',
);
assert.equal(
  normal.travel(false, () => '49'),
  '48',
);
assert.equal(
  normal.travel(true, () => '48'),
  '49',
);
normal.record('49');
assert.equal(normal.stats().redo, 0);
normal.clear();
assert.deepEqual(normal.stats(), { undo: 0, redo: 0, bytes: 0 });
assert.equal(
  normal.travel(false, () => assert.fail('empty should not serialize')),
  null,
);

const huge = createUndoHistory(8);
huge.record('one');
huge.record('🎉oversized');
assert.deepEqual(huge.stats(), { undo: 1, redo: 0, bytes: 22 });
assert.equal(
  huge.travel(false, () => 'now'),
  '🎉oversized',
);
assert.equal(
  huge.travel(true, () => '🎉oversized'),
  'now',
);

const pressure = createUndoHistory(16);
pressure.record('a1');
pressure.record('a2');
pressure.record('a3');
pressure.record('a4');
assert.equal(
  pressure.travel(false, () => 'abcdef'),
  'a4',
);
assert.deepEqual(pressure.stats(), { undo: 1, redo: 1, bytes: 16 });
assert.equal(
  pressure.travel(false, () => 'a4'),
  'a3',
);
assert.equal(
  pressure.travel(true, () => 'a3'),
  'a4',
);
assert.equal(
  pressure.travel(true, () => 'a4'),
  'abcdef',
);

const large = createUndoHistory();
const payloads = [];
const suffix = 'a'.repeat(3 * 1024 * 1024);
for (let i = 0; i < 60; i++) {
  const snapshot = JSON.stringify({ i, desc: suffix });
  if (i >= 15) payloads.push(snapshot.length * 2);
  large.record(snapshot);
  assert.ok(large.stats().bytes <= UNDO_SNAPSHOT_BYTES);
}
assert.equal(large.stats().undo, 5);
const oldLogicalBytes = payloads.reduce((a, b) => a + b, 0);
const newLogicalBytes = large.stats().bytes;
assert.equal(JSON.parse(large.travel(false, () => JSON.stringify({ i: 60, desc: suffix }))).i, 59);
assert.equal(JSON.parse(large.travel(true, () => JSON.stringify({ i: 59, desc: suffix }))).i, 60);
console.log({ syntheticEdits: 60, oldLogicalBytes, newLogicalBytes, limitedUndoDepth: 5 });

globalThis.document = { querySelectorAll: () => [] };
let cache;
let post;
let ack;
globalThis.window = {
  __desktop: true,
  chrome: {
    webview: {
      addEventListener(_event, fn) {
        ack = fn;
      },
      postMessage(value) {
        post = value;
      },
    },
  },
};
globalThis.localStorage = {
  getItem: () => null,
  setItem(_key, value) {
    cache = value;
  },
};
const store = await import('../src/core/store.js');
const acknowledge = () => ack({ data: { type: 'stored' } });
store.S.data.tasks.push({ id: 'fixture-task', project: 'p1', title: 'before', subtasks: [], deps: [] });
store.save();
acknowledge();
store.S.data.tasks[0].title = 'after';
store.save();
acknowledge();
assert.equal(store.travel(false), true);
assert.equal(store.S.data.tasks[0].title, 'before');
assert.equal(post, 'save:' + cache);
assert.equal(store.nativeSavePending(), true);
acknowledge();
assert.equal(store.travel(true), true);
assert.equal(store.S.data.tasks[0].title, 'after');
acknowledge();
store.newWorkspace('Another fixture workspace');
acknowledge();
assert.equal(store.travel(false), false);
assert.equal(store.travel(true), false);
