import assert from 'node:assert/strict';
import console from 'node:console';
import { performance } from 'node:perf_hooks';
globalThis.document = { querySelectorAll: () => [] };
let diskWrites = 0,
  messages = 0,
  cached,
  onHostMessage;
globalThis.window = {
  __desktop: true,
  chrome: {
    webview: {
      addEventListener(_, listener) {
        onHostMessage = listener;
      },
      postMessage() {
        messages++;
      },
    },
  },
};
globalThis.localStorage = {
  getItem() {
    return cached;
  },
  setItem() {
    diskWrites++;
  },
};
const { seed } = await import('../src/data/seed.js');
const { captureRemoved, recover } = await import('../src/core/records.js');
const nativeData = seed();
nativeData.ws.name = 'Fixture SQLite';
const valid = JSON.stringify({ savedAt: 1, data: nativeData, workspaceVersion: 1 });
globalThis.window.__initial = valid;
cached = JSON.stringify({ savedAt: 2, data: { tasks: null } });
const store = await import('../src/core/store.js?fallback');
assert.equal(store.S.data.ws.name, 'Fixture SQLite');
assert.equal(store.storageWritesBlocked, false);
assert.equal(store.chooseWorkspace('wrong', valid).doc.data.ws.name, 'Fixture SQLite');
assert.equal(
  store.chooseWorkspace(valid, JSON.stringify({ savedAt: 3, data: { ...nativeData, ws: { ...nativeData.ws, name: 'Fixture Cache' } }, workspaceVersion: 1 }))
    .doc.data.ws.name,
  'Fixture Cache',
);
assert.equal(store.chooseWorkspace(valid, JSON.stringify({ savedAt: 4, workspaceVersion: 2 })).blocked, true);
assert.equal(store.chooseWorkspace(undefined, undefined).blocked, false);
assert.equal(store.chooseWorkspace(valid, JSON.stringify({ savedAt: 4, data: nativeData, inactive: { bad: { data: {} } } })).doc.savedAt, 1);
const old = seed();
delete old.ws.id;
old.tasks.push({ id: 'a', deps: [], subtasks: [], status: 'review' });
assert.equal(store.chooseWorkspace(JSON.stringify({ data: old }), null).doc.data.tasks[0].status, 'progress');
globalThis.window.__initial = 'malformed';
const locked = await import('../src/core/store.js?locked');
assert.equal(locked.storageWritesBlocked, true);
locked.save();
assert.match(locked.savedState, /Save blocked/);
assert.equal(diskWrites, 0);
assert.equal(messages, 0);
globalThis.window.__initial = null;
cached = null;
const fresh = await import('../src/core/store.js?fresh');
assert.equal(fresh.storageWritesBlocked, false);
fresh.save();
assert.equal(diskWrites, 1);
assert.equal(messages, 1);
onHostMessage({ data: { type: 'stored', backupFailed: true } });
assert.equal(fresh.savedState, 'Saved · backup failed');
fresh.save();
onHostMessage({ data: { type: 'stored' } });
assert.equal(fresh.savedState, 'Saved');
const before = {
  projects: [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
  ],
  projOrder: ['a', 'b'],
  tasks: [
    { id: 'one', project: 'a', deps: [] },
    { id: 'two', project: 'b', deps: ['one'] },
  ],
  files: [],
  comments: [],
  savedViews: [],
};
const after = globalThis.structuredClone(before);
after.projects.shift();
after.projOrder.shift();
after.tasks.shift();
after.tasks[0].deps = [];
captureRemoved(before, after);
assert.equal(recover(after, after.bin[0]), true);
assert.deepEqual(after.tasks[0].deps, ['one']);
for (const n of [100, 1000, 5000, 10000]) {
  const d = { projects: [{ id: 'p' }], tasks: Array.from({ length: n }, (_, i) => ({ id: 'x' + i })), files: [], comments: [], savedViews: [] };
  const copy = globalThis.structuredClone(d);
  copy.tasks[0].title = 'edited';
  const ms = [];
  for (let i = 0; i < 7; i++) {
    const st = performance.now();
    captureRemoved(d, copy);
    ms.push(performance.now() - st);
  }
  console.log('median', n, ms.sort((a, b) => a - b)[3].toFixed(2));
}
console.log('persistence/dependency regression fixtures passed');
