import assert from 'node:assert/strict';
import console from 'node:console';
globalThis.document = { querySelectorAll: () => [] };
const { seed } = await import('../src/data/seed.js');
function fixture(n) {
  const doc = seed();
  doc.tasks = Array.from({ length: n }, (_, i) => ({
    id: 't' + i,
    project: 'p1',
    title: 'Synthetic task ' + i,
    desc: 'An ordinary fixture description for measuring a workspace save; no personal data.',
    status: 'todo',
    deps: i ? ['t' + (i - 1)] : [],
    subtasks: [{ id: 'st' + i, title: 'Fixture subtask', done: false }],
    labels: ['fixture'],
    created: 1000,
    updated: 1000,
  }));
  return { workspaceVersion: 1, data: doc, savedAt: 1, browserRestoreId: 'fixture-marker', nativeRestoreId: 'fixture-native-marker' };
}
async function setup(mod, n, desktop = true) {
  let browser, native, responses;
  globalThis.window = {
    __desktop: desktop,
    __initial: JSON.stringify(fixture(n)),
    chrome: {
      webview: {
        addEventListener(_, fn) {
          responses = fn;
        },
        postMessage(s) {
          native = s;
        },
      },
    },
  };
  globalThis.localStorage = {
    getItem() {
      return browser ?? null;
    },
    setItem(_, s) {
      browser = s;
    },
  };
  const store = await import(mod);
  return { store, cache: () => browser, message: () => native, ack: (data = { type: 'stored' }) => responses({ data }) };
}
const { store, cache, message, ack } = await setup('../src/core/store.js?test', 4);
const original = store.S.data.tasks[0].title;
store.S.data.tasks[0].title = 'Updated, with "quotes" & } and Unicode →';
store.save();
assert.equal(store.nativeSavePending(), true);
const raw = cache();
assert.equal(message(), 'save:' + raw);
const written = JSON.parse(raw);
const manual = store.snapshotWorkspace();
manual.savedAt = written.savedAt;
assert.deepEqual(written, manual);
assert.ok(written.savedAt > 1);
assert.equal(written.browserRestoreId, 'fixture-marker');
assert.equal(written.nativeRestoreId, 'fixture-native-marker');
ack({ type: 'stored', backupFailed: true });
assert.equal(store.savedState, 'Saved · backup failed');
store.save();
ack({ type: 'failed' });
assert.match(store.savedState, /Save failed/);
assert.equal(store.travel(false), true);
assert.equal(store.S.data.tasks[0].title, original);
ack();
assert.equal(store.travel(true), true);
ack();
store.S.data.tasks.splice(1, 1);
store.save();
ack();
assert.equal(JSON.parse(cache()).data.bin[0].tasks[0].id, 't1');
assert.equal(store.travel(false), true);
ack();
assert.equal(store.S.data.tasks[1].id, 't1');
assert.equal(store.travel(true), true);
ack();
assert.equal(store.S.data.bin[0].tasks[0].id, 't1');
store.setRestoreInProgress(true);
const prev = cache();
store.save();
assert.equal(cache(), prev);
assert.equal(store.nativeSavePending(), false);
assert.match(store.savedState, /blocked/);
console.log('Save correctness: duplicate no-op undo, history, recycle bin, valid wire JSON, both writes, marker retention, ack/backup warning, restore lock.');
