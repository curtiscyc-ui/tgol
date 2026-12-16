import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { createLocalServer, openDatabase, provisionUser } from './local-server.mjs';
import { BACKUP_DB_ID, markSharedSchema } from './shared-schema.mjs';

const cli = fileURLToPath(new URL('./local-server.mjs', import.meta.url));
const old = 'fictional-password-old';
const replacement = 'fictional-password-replacement';

function reset(db, email, password = replacement) {
  return spawnSync(process.execPath, [cli, 'reset-password', '--db', db, '--email', email], { input: password + '\n', encoding: 'utf8', timeout: 10000 });
}

test('local operator rotates only the exact account, invalidating its sessions without losing membership', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'tgol-password-reset-'));
  const file = join(temp, 'service.sqlite');
  const db = openDatabase(file);
  const server = createLocalServer({ db });
  try {
    const owner = await provisionUser(db, { email: 'owner@example.test', name: 'Fixture Owner', password: old });
    const editor = await provisionUser(db, { email: 'editor@example.test', name: 'Fixture Editor', password: old });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const call = async (path, token, body) => {
      const headers = {};
      if (token) headers.Authorization = 'Bearer ' + token;
      if (body) headers['Content-Type'] = 'application/json';
      const result = await globalThis.fetch(base + path, { method: body ? 'POST' : 'GET', headers, ...(body && { body: JSON.stringify(body) }) });
      return [result.status, await result.json()];
    };
    const login = (id, password) => call('/session', null, { email: id, password });
    const [ownerStatus, ownSession] = await login(owner.email, old);
    const [editorStatus, editSession] = await login(editor.email, old);
    const [extraStatus, extraSession] = await login(editor.email, old);
    assert.deepEqual([ownerStatus, editorStatus, extraStatus], [200, 200, 200]);
    const [createStatus, created] = await call('/projects', ownSession.token, {
      snapshot: { project: { id: 'fixture', key: 'FIX', name: 'Fixture' }, tasks: [{ id: 'task', title: 'Untouched task' }] },
    });
    assert.equal(createStatus, 201);
    const path = '/projects/' + created.id;
    const [inviteStatus, invite] = await call(path + '/invites', ownSession.token, { email: editor.email });
    assert.equal(inviteStatus, 201);
    assert.equal((await call('/invites/accept', editSession.token, { token: invite.token }))[0], 200);
    assert.notEqual(reset(file, 'unknown@example.test').status, 0);
    assert.notEqual(reset(file, editor.email, 'too-short').status, 0);
    assert.equal((await call(path, editSession.token))[0], 200);
    const result = reset(file, editor.email);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stdout.includes(replacement) && !result.stderr.includes(replacement));
    assert.equal((await login(editor.email, old))[0], 401);
    assert.equal((await call(path, editSession.token))[0], 401);
    assert.equal((await call(path, extraSession.token))[0], 401);
    const [recoveredStatus, recovered] = await login(editor.email, replacement);
    assert.equal(recoveredStatus, 200);
    assert.equal(recovered.user.id, editor.id);
    const [viewStatus, view] = await call(path, recovered.token);
    assert.equal(viewStatus, 200);
    assert.equal(view.role, 'editor');
    assert.equal(view.snapshot.tasks[0].title, 'Untouched task');
    assert.equal((await call(path, ownSession.token))[0], 200);
    assert.equal((await login(owner.email, old))[0], 200);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    db.close();
    rmSync(temp, { recursive: true });
  }
});

test('operator refuses missing files, unrelated SQLite files and marked backups without changing them', () => {
  const temp = mkdtempSync(join(tmpdir(), 'tgol-password-reset-refusals-'));
  try {
    const absent = join(temp, 'absent.sqlite');
    const unrelated = join(temp, 'other.sqlite');
    const backup = join(temp, 'backup.sqlite');
    const other = new DatabaseSync(unrelated);
    other.exec('CREATE TABLE records (id TEXT)');
    other.close();
    const backupDb = openDatabase(backup);
    markSharedSchema(backupDb, BACKUP_DB_ID);
    backupDb.close();
    assert.notEqual(reset(absent, 'owner@example.test').status, 0);
    assert.equal(existsSync(absent), false);
    for (const file of [unrelated, backup]) {
      const before = readFileSync(file);
      assert.notEqual(reset(file, 'owner@example.test').status, 0);
      assert.deepEqual(readFileSync(file), before);
    }
  } finally {
    rmSync(temp, { recursive: true });
  }
});
