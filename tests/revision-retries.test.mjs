import assert from 'node:assert/strict';
import { appendRevisionRetry, isRevisionRetry, readRevisionRetries, revisionRetriesWritable } from '../src/core/revision-retries.js';

globalThis.document = { querySelectorAll: () => [] };
globalThis.window = {};
let persisted;
globalThis.localStorage = {
  getItem: () => persisted ?? null,
  setItem: (_key, raw) => {
    persisted = raw;
  },
};

const { seed } = await import('../src/data/seed.js');
const store = await import('../src/core/store.js');
const { makePortableBackup, readPortableBackup } = await import('../src/core/portable-backup.js');
const good = { id: 'r1', mistake: 'Dropped negative sign', subject: 'Maths', action: 'Retry equivalent equation', retryDate: '2026-12-17' };
const legacy = seed();
assert.deepEqual(readRevisionRetries(legacy), []);
assert.equal(revisionRetriesWritable(legacy), true);

const opaque = { notAnArray: 'keep this exactly' };
const badShape = { ...seed(), revisionRetries: opaque };
assert.equal(appendRevisionRetry(badShape, good), false);
assert.deepEqual(readRevisionRetries(badShape), []);
assert.equal(badShape.revisionRetries, opaque);

const malformed = { id: 'malformed', mistake: 'Do not remove me', retryDate: 'yesterday' };
const duplicate = { ...good, id: 'duplicate' };
const mixed = [null, malformed, good, duplicate, { id: 'duplicate' }];
assert.deepEqual(readRevisionRetries({ revisionRetries: mixed }), [good]);
assert.equal(appendRevisionRetry({ revisionRetries: mixed }, duplicate), false);
assert.equal(isRevisionRetry({ ...good, subject: undefined, retryDate: '2028-02-29', retriedAt: '' }), true);
assert.equal(isRevisionRetry({ ...good, retryDate: '2026-02-29' }), false);
assert.equal(isRevisionRetry({ ...good, retriedAt: '2026-11-31' }), false);

const active = { ...seed(), revisionRetries: mixed };
const combined = {
  workspaceVersion: 1,
  data: active,
  inactive: { secondary: { data: badShape } },
};
const loaded = store.chooseWorkspace(JSON.stringify(combined), null);
assert.equal(loaded.blocked, false);
assert.deepEqual(loaded.doc.data.revisionRetries, mixed);
assert.deepEqual(loaded.doc.inactive.secondary.data.revisionRetries, opaque);
const portable = readPortableBackup(JSON.stringify(makePortableBackup(combined, null)));
assert.deepEqual(portable.workspace.data.revisionRetries, mixed);
assert.deepEqual(portable.workspace.inactive.secondary.data.revisionRetries, opaque);

assert.equal(appendRevisionRetry(store.S.data, { ...good }), true);
store.save();
const initial = readRevisionRetries(store.S.data)[0];
initial.retriedAt = '2026-12-17';
store.save();
assert.equal(store.travel(false), true);
assert.equal(readRevisionRetries(store.S.data)[0].retriedAt, undefined);
assert.equal(store.travel(true), true);
assert.equal(readRevisionRetries(store.S.data)[0].retriedAt, '2026-12-17');

const firstId = store.S.data.ws.id;
store.newWorkspace('Fixture second workspace');
assert.equal(appendRevisionRetry(store.S.data, { ...good, id: 'other' }), true);
store.save();
const afterRestart = await import('../src/core/store.js?restarted');
assert.equal(readRevisionRetries(afterRestart.S.data)[0].id, 'other');
assert.equal(afterRestart.switchWorkspace(firstId), true);
assert.equal(readRevisionRetries(afterRestart.S.data)[0].retriedAt, '2026-12-17');
