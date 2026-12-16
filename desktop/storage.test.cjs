const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { openStore } = require('./storage.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'TGOL-Storage-QA-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function doc(title) {
  const ws = { id: 'fixture', name: title };
  const fields = ['members', 'projOrder', 'comments', 'events', 'files', 'activity', 'notifs'];
  const data = Object.fromEntries(fields.map(f => [f, []]));
  return {
    workspaceVersion: 1,
    data: {
      ...data,
      ws,
      workspaces: [ws],
      projects: [{ id: 'project' }],
      tasks: [{ id: 'task', subtasks: [], deps: [], attachments: [{ name: 'test.bin', bytes: 3, contentBase64: 'AP+A' }] }],
    },
  };
}
test('offline workspace and timetable survive close and reopen, and portable backup includes exact data', t => {
  const dir = fixture(t);
  const original = doc('First');
  const timetable = [['2027-01-28', '09:00', '10:00', 'Fixture lesson']];
  let store = openStore(dir);
  assert.equal(store.read(), null);
  assert.equal(store.save(JSON.stringify(original)).backupFailed, false);
  store.setSchool(timetable);
  store.close();
  store = openStore(dir);
  try {
    assert.deepEqual(JSON.parse(store.read()), original);
    assert.deepEqual(store.readSchool(), timetable);
    const backup = JSON.parse(store.prepareBackup());
    assert.deepEqual(backup.workspace, original);
    assert.deepEqual(backup.schoolRows, timetable);
  } finally {
    store.close();
  }
});
test('restore rejects malformed input atomically, creates a rollback copy and replaces data with a cache-reset marker', t => {
  const dir = fixture(t);
  const store = openStore(dir);
  try {
    const first = doc('First');
    const two = doc('Second');
    store.save(JSON.stringify(first));
    store.setSchool([['2027-01-28', '09:00', '10:00', 'Before']]);
    assert.throws(() => store.restore(JSON.stringify(two), [['not a lesson']]));
    assert.deepEqual(JSON.parse(store.read()), first);
    assert.equal(store.readSchool()[0][3], 'Before');
    store.restore(JSON.stringify(two), null);
    const restored = JSON.parse(store.read());
    assert.ok(restored.nativeRestoreId);
    assert.deepEqual(restored.data, two.data);
    assert.equal(store.readSchool(), null);
    const rollback = JSON.parse(fs.readFileSync(path.join(dir, 'Backups', 'before-restore-' + restored.nativeRestoreId + '.json'), 'utf8'));
    const latest = JSON.parse(fs.readFileSync(path.join(dir, 'Backups', 'latest.json'), 'utf8'));
    assert.deepEqual(latest.workspace, restored);
    assert.equal(latest.schoolRows, null);
    assert.deepEqual(rollback.workspace, first);
    assert.equal(rollback.schoolRows[0][3], 'Before');
  } finally {
    store.close();
  }
});
test('refuses an unrelated database without changing its contents', t => {
  const dir = fixture(t);
  const filename = path.join(dir, 'workspace.sqlite');
  const db = new DatabaseSync(filename);
  db.exec("CREATE TABLE independent (value TEXT); INSERT INTO independent VALUES ('keep');");
  db.close();
  const before = fs.readFileSync(filename);
  assert.throws(() => openStore(dir), /not a TGOL/);
  assert.deepEqual(fs.readFileSync(filename), before);
});

test('an initial timetable import waits for the first workspace save before creating a recovery copy', t => {
  const dir = fixture(t);
  const store = openStore(dir);
  const current = path.join(dir, 'Backups', 'latest.json');
  try {
    const timetable = [['2027-01-28', '09:00', '10:00', 'Fixture lesson']];
    assert.equal(store.read(), null);
    assert.equal(store.setSchool(timetable).backupFailed, false);
    assert.deepEqual(store.readSchool(), timetable);
    assert.equal(fs.existsSync(current), false);
    const original = doc('First');
    assert.equal(store.save(JSON.stringify(original)).backupFailed, false);
    const latest = JSON.parse(fs.readFileSync(current, 'utf8'));
    assert.deepEqual(latest.workspace, original);
    assert.deepEqual(latest.schoolRows, timetable);
  } finally {
    store.close();
  }
});

test('automatic recovery copy tracks timetable imports and clears without a later save', t => {
  const dir = fixture(t);
  const store = openStore(dir);
  const latest = () => JSON.parse(fs.readFileSync(path.join(dir, 'Backups', 'latest.json'), 'utf8'));
  try {
    const original = doc('First');
    const timetable = [['2027-01-28', '09:00', '10:00', 'Fixture lesson']];
    store.save(JSON.stringify(original));
    store.setSchool(timetable);
    assert.deepEqual(latest().schoolRows, timetable);
    assert.throws(() => store.setSchool([['invalid']]), /timetable/);
    assert.deepEqual(latest().schoolRows, timetable);
    store.setSchool(null);
    assert.equal(latest().schoolRows, null);
    assert.deepEqual(latest().workspace, original);
  } finally {
    store.close();
  }
});

test('failed automatic backup does not undo a committed timetable or restore', t => {
  const dir = fixture(t);
  const store = openStore(dir);
  try {
    store.save(JSON.stringify(doc('First')));
    const current = path.join(dir, 'Backups', 'latest.json');
    const prior = fs.readFileSync(current, 'utf8');
    const rename = fs.renameSync;
    t.mock.method(fs, 'renameSync', (from, to) => {
      if (to === current) throw new Error('Fixture: cannot replace recovery copy');
      return rename(from, to);
    });
    const timetable = [['2027-01-28', '09:00', '10:00', 'Fixture lesson']];
    assert.equal(store.setSchool(timetable).backupFailed, true);
    assert.deepEqual(store.readSchool(), timetable);
    const next = doc('Restored');
    assert.equal(store.restore(JSON.stringify(next), null).backupFailed, true);
    const restored = JSON.parse(store.read());
    assert.deepEqual(restored.data, next.data);
    assert.equal(store.readSchool(), null);
    assert.equal(fs.readFileSync(current, 'utf8'), prior);
    const rollback = JSON.parse(fs.readFileSync(path.join(dir, 'Backups', 'before-restore-' + restored.nativeRestoreId + '.json'), 'utf8'));
    assert.deepEqual(rollback.schoolRows, timetable);
  } finally {
    store.close();
  }
});

test('failed pre-restore rollback leaves the workspace and latest backup untouched', t => {
  const dir = fixture(t);
  const store = openStore(dir);
  try {
    const original = doc('First');
    store.save(JSON.stringify(original));
    const current = path.join(dir, 'Backups', 'latest.json');
    const prior = fs.readFileSync(current, 'utf8');
    const rename = fs.renameSync;
    t.mock.method(fs, 'renameSync', (from, to) => {
      if (path.basename(to).startsWith('before-restore-')) throw new Error('Fixture: cannot save rollback');
      return rename(from, to);
    });
    assert.throws(() => store.restore(JSON.stringify(doc('Replacement')), null), /cannot save rollback/);
    assert.deepEqual(JSON.parse(store.read()), original);
    assert.equal(fs.readFileSync(current, 'utf8'), prior);
  } finally {
    store.close();
  }
});
