import assert from 'node:assert/strict';
globalThis.document = { querySelectorAll: () => [] };
globalThis.window = {};
const { seed } = await import('../src/data/seed.js');
const { chooseWorkspace, STORE_KEY } = await import('../src/core/store.js');
const { getBrowserRollback, makePortableBackup, readPortableBackup, restoreBrowser, ROLLBACK_KEY, summarizeBackup } =
  await import('../src/core/portable-backup.js');

const create = name => {
  const data = seed();
  data.ws.name = name;
  data.workspaces[0].name = name;
  return { workspaceVersion: 1, savedAt: 1, data };
};
const newDoc = create('Restored workspace');
const oldDoc = create('Original workspace');
const exported = makePortableBackup(newDoc, null);
assert.equal(summarizeBackup(exported).workspaceName, 'Restored workspace');
assert.deepEqual(readPortableBackup(JSON.stringify(exported)).workspace, newDoc);
assert.throws(() => readPortableBackup('not JSON'), /valid JSON/);
assert.throws(() => readPortableBackup(JSON.stringify({ ...exported, version: 2 })), /compatible/);
assert.throws(() => readPortableBackup(JSON.stringify({ ...exported, workspace: { ...newDoc, workspaceVersion: 2 } })), /newer/);
assert.throws(() => readPortableBackup(JSON.stringify({ ...exported, schoolRows: [[false]] })), /timetable/);
const timetable = makePortableBackup(newDoc, [['2026-12-16', '8:00', '', 'FIXTURE', '', 1, null]]);
assert.equal(summarizeBackup(timetable).lessons, 1);

const map = new Map([[STORE_KEY, JSON.stringify(oldDoc)]]);
const makeStorage = failKey => ({
  getItem: key => map.get(key) ?? null,
  setItem: (key, value) => {
    if (key === failKey) throw new Error('fixture write blocked');
    map.set(key, value);
  },
});
assert.throws(() => restoreBrowser(makeStorage(ROLLBACK_KEY), exported, () => 'unused'), /blocked/);
assert.equal(JSON.parse(map.get(STORE_KEY)).data.ws.name, 'Original workspace');
assert.throws(() => restoreBrowser(makeStorage(STORE_KEY), exported, () => 'unused'), /blocked/);
assert.equal(JSON.parse(map.get(STORE_KEY)).data.ws.name, 'Original workspace');
assert.throws(() => restoreBrowser(makeStorage(), timetable, () => 'unused'), /desktop app/);
restoreBrowser(makeStorage(), exported, () => 'fixture-epoch');
assert.equal(JSON.parse(map.get(STORE_KEY)).browserRestoreId, 'fixture-epoch');
assert.equal(JSON.parse(map.get(STORE_KEY)).data.ws.name, 'Restored workspace');
assert.equal(getBrowserRollback(makeStorage()).workspace.data.ws.name, 'Original workspace');

const primary = JSON.stringify({ ...newDoc, nativeRestoreId: 'fixture-restore-guid' });
const futureCache = JSON.stringify({ ...oldDoc, workspaceVersion: 99, savedAt: 999999 });
const newerCache = JSON.stringify({ ...oldDoc, savedAt: 999999 });
assert.equal(chooseWorkspace(primary, futureCache).blocked, false);
assert.equal(chooseWorkspace(primary, futureCache).doc.data.ws.name, 'Restored workspace');
assert.equal(chooseWorkspace(primary, newerCache).doc.data.ws.name, 'Restored workspace');
assert.equal(
  chooseWorkspace(primary, JSON.stringify({ ...oldDoc, savedAt: 999999, nativeRestoreId: 'fixture-restore-guid' })).doc.data.ws.name,
  'Original workspace',
);
