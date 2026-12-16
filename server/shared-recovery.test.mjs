import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { createLocalServer, openDatabase, provisionUser } from './local-server.mjs';
import { recoverSharedDatabase } from './shared-recovery.mjs';
import { SHARED_DB_VERSION, initializeSharedSchema, sharedSchemaKind } from './shared-schema.mjs';

const cli = fileURLToPath(new URL('./shared-recovery.mjs', import.meta.url));
const owner = { email: 'backup-owner@example.test', name: 'Fixture owner', password: 'fixture-owner-password-private' };
const editor = { email: 'backup-editor@example.test', name: 'Fixture editor', password: 'fixture-editor-password-private' };
const removed = { email: 'backup-removed@example.test', name: 'Fixture former editor', password: 'fixture-former-password-private' };

function files(t, names) {
  const root = mkdtempSync(join(tmpdir(), 'tgol-backup-tests-'));
  const paths = Object.fromEntries(names.map(name => [name, join(root, name + '.sqlite')]));
  t.after(() => {
    for (const path of Object.values(paths))
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        try {
          unlinkSync(path + suffix);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
    rmdirSync(root);
  });
  return paths;
}

async function host(db) {
  const server = createLocalServer({ db });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    async call(method, path, token, body) {
      const response = await globalThis.fetch(base + '/api' + path, {
        method,
        headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return [response.status, response.status === 204 ? null : await response.json()];
    },
    async close() {
      const closed = once(server, 'close');
      server.close();
      await closed;
      db.close();
    },
  };
}

function run(command, source, destination) {
  const run = spawnSync(process.execPath, [cli, command, '--db', source, '--out', destination], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim().split(/\r?\n/).at(-1));
}

test('operator backup captures a live WAL commit and restore refuses old approvals and sessions', async t => {
  const { source, archive, recovered } = files(t, ['source', 'archive', 'recovered']);
  const db = openDatabase(source);
  const own = await provisionUser(db, owner);
  const coworker = await provisionUser(db, editor);
  const former = await provisionUser(db, removed);
  const original = await host(db);
  let path, oldOwner, oldEditor, outstanding, revision;
  try {
    [, oldOwner] = await original.call('POST', '/session', null, owner);
    [, oldEditor] = await original.call('POST', '/session', null, editor);
    const [, oldRemoved] = await original.call('POST', '/session', null, removed);
    const [made, newProject] = await original.call('POST', '/projects', oldOwner.token, {
      snapshot: { project: { id: 'test', name: 'Fixture kept', key: 'FIX' }, tasks: [{ id: 'one', title: 'Before' }] },
    });
    assert.equal(made, 201);
    path = '/projects/' + newProject.id;
    for (const [record, session] of [
      [editor, oldEditor],
      [removed, oldRemoved],
    ]) {
      const [issued, invite] = await original.call('POST', path + '/invites', oldOwner.token, { email: record.email });
      assert.equal(issued, 201);
      assert.equal((await original.call('POST', '/invites/accept', session.token, { token: invite.token }))[0], 200);
    }
    const [removedStatus] = await original.call('DELETE', path + '/members/' + former.id, oldOwner.token);
    assert.equal(removedStatus, 204);
    const [, invite] = await original.call('POST', path + '/invites', oldOwner.token, { email: removed.email });
    outstanding = invite.token;
    const [, before] = await original.call('GET', path, oldEditor.token);
    before.snapshot.tasks[0].title = 'Committed in WAL';
    before.snapshot.tasks[0].assignee = coworker.id;
    before.snapshot.tasks[0].subtasks = [{ id: 'sub', title: 'Subtask retained', assignee: coworker.id }];
    before.snapshot.comments = [{ id: 'note', task: 'one', by: coworker.id, text: 'Comment retained', at: 1 }];
    const [status, after] = await original.call('PUT', path, oldEditor.token, { version: before.version, snapshot: before.snapshot });
    assert.equal(status, 200);
    revision = after.version;
    assert.ok(existsSync(source + '-wal'));
    assert.equal(run('backup', source, archive).projects, 1);
    assert.throws(() => openDatabase(archive), /backup.*restore-copy/i);
    const result = run('restore-copy', archive, recovered);
    assert.equal(result.projects, 1);
    assert.equal(result.editorsReset, 1);
    assert.equal(result.invitesReset, 1);
    assert.equal(result.sessionsReset, 3);
    assert.throws(() => recoverSharedDatabase('backup', source, archive), /new output path/);
    assert.throws(() => recoverSharedDatabase('restore-copy', archive, source), /new output path/);
    const [, stillLive] = await original.call('GET', path, oldEditor.token);
    assert.equal(stillLive.snapshot.tasks[0].assignee, coworker.id);
    assert.equal(stillLive.version, revision);
  } finally {
    await original.close();
  }
  const restored = await host(openDatabase(recovered));
  try {
    assert.equal((await restored.call('GET', path, oldOwner.token))[0], 401);
    assert.equal((await restored.call('GET', path, oldEditor.token))[0], 401);
    const [, newOwner] = await restored.call('POST', '/session', null, owner);
    const [, newEditor] = await restored.call('POST', '/session', null, editor);
    const [, newRemoved] = await restored.call('POST', '/session', null, removed);
    assert.equal((await restored.call('GET', path, newEditor.token))[0], 404);
    assert.equal((await restored.call('POST', '/invites/accept', newRemoved.token, { token: outstanding }))[0], 400);
    const [ok, record] = await restored.call('GET', path, newOwner.token);
    assert.equal(ok, 200);
    assert.equal(record.version, revision + 1);
    assert.deepEqual(
      record.members.map(m => m.id),
      [own.id],
    );
    assert.equal(record.snapshot.tasks[0].title, 'Committed in WAL');
    assert.equal(record.snapshot.tasks[0].assignee, null);
    assert.equal(record.snapshot.tasks[0].subtasks[0].title, 'Subtask retained');
    assert.equal(record.snapshot.tasks[0].subtasks[0].assignee, null);
    assert.equal(record.snapshot.comments[0].text, 'Comment retained');
    assert.equal(record.snapshot.comments[0].by, null);
    const [, fresh] = await restored.call('POST', path + '/invites', newOwner.token, { email: editor.email });
    assert.equal((await restored.call('POST', '/invites/accept', newEditor.token, { token: fresh.token }))[0], 200);
    assert.equal((await restored.call('GET', path, newEditor.token))[0], 200);
  } finally {
    await restored.close();
  }
});

test('legacy database is upgraded transactionally; future files are rejected without changes', async t => {
  const { legacy, unrelated, unused } = files(t, ['legacy', 'unrelated', 'unused']);
  const db = openDatabase(legacy);
  const user = await provisionUser(db, owner);
  db.exec('PRAGMA application_id=0; PRAGMA user_version=0;');
  db.close();
  const upgraded = openDatabase(legacy);
  assert.equal(sharedSchemaKind(upgraded), 'service');
  assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version, SHARED_DB_VERSION);
  assert.equal(upgraded.prepare('SELECT id FROM users').get().id, user.id);
  upgraded.exec('PRAGMA user_version=99;');
  upgraded.close();
  const before = readFileSync(legacy);
  assert.throws(() => openDatabase(legacy), /newer/);
  assert.throws(() => recoverSharedDatabase('backup', legacy, unused), /newer/);
  assert.deepEqual(readFileSync(legacy), before);
  assert.equal(existsSync(unused), false);
  const other = new DatabaseSync(unrelated);
  other.exec('CREATE TABLE workspace (data TEXT);');
  other.close();
  const untouched = readFileSync(unrelated);
  assert.throws(() => openDatabase(unrelated), /not a recognized/);
  assert.deepEqual(readFileSync(unrelated), untouched);
});

test('bad snapshots and existing destination sidecars never publish a recovery output', t => {
  const { invalid, source, existing, unused } = files(t, ['invalid', 'source', 'existing', 'unused']);
  writeFileSync(invalid, 'not a SQLite database');
  assert.throws(() => recoverSharedDatabase('restore-copy', invalid, unused));
  assert.equal(existsSync(unused), false);
  const db = openDatabase(source);
  db.close();
  writeFileSync(existing + '-wal', 'fixture sidecar');
  assert.throws(() => recoverSharedDatabase('backup', source, existing), /sidecar/);
  assert.equal(existsSync(existing), false);
  assert.equal(readFileSync(existing + '-wal', 'utf8'), 'fixture sidecar');
});

test('a failed version write rolls back the migration marker and leaves legacy data', async t => {
  const { legacy } = files(t, ['legacy']);
  const db = openDatabase(legacy);
  try {
    const user = await provisionUser(db, owner);
    db.exec('PRAGMA application_id=0; PRAGMA user_version=0;');
    const faulted = {
      prepare: (...args) => db.prepare(...args),
      exec(sql) {
        if (sql.startsWith('PRAGMA application_id')) {
          db.exec(sql.split(';')[0] + ';');
          throw Error('fixture forced failure before setting the schema version');
        }
        db.exec(sql);
      },
    };
    assert.throws(() => initializeSharedSchema(faulted), /forced failure/);
    assert.equal(sharedSchemaKind(db), 'legacy');
    assert.equal(db.prepare('SELECT id FROM users').get().id, user.id);
    initializeSharedSchema(db);
    assert.equal(sharedSchemaKind(db), 'service');
  } finally {
    db.close();
  }
});
