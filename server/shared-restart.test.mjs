import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createLocalServer, openDatabase, provisionUser } from './local-server.mjs';

async function host(file, fn) {
  const db = openDatabase(file);
  const server = createLocalServer({ db });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    async function call(method, path, token, data) {
      const response = await globalThis.fetch(base + '/api' + path, {
        method,
        headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
        body: data ? JSON.stringify(data) : undefined,
      });
      return { status: response.status, data: response.status === 204 ? null : await response.json() };
    }
    return await fn(db, call);
  } finally {
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      await closed;
    }
    db.close();
  }
}

test('a separate restored shared SQLite snapshot preserves acknowledged tasks and revoked membership', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tgol-shared-restore-'));
  const original = join(folder, 'original.sqlite');
  const copy = join(folder, 'recovery.sqlite');
  const owner = { email: 'restore-owner@example.test', name: 'Restore fixture owner', password: 'synthetic-owner-restore-password' };
  const editor = { email: 'restore-editor@example.test', name: 'Restore fixture editor', password: 'synthetic-editor-restore-password' };
  try {
    const claims = await host(original, async (db, call) => {
      await provisionUser(db, owner);
      const invited = await provisionUser(db, editor);
      const a = await call('POST', '/session', null, { email: owner.email, password: owner.password });
      const b = await call('POST', '/session', null, { email: editor.email, password: editor.password });
      assert.equal(a.status, 200);
      assert.equal(b.status, 200);
      const ott = a.data.token;
      const ett = b.data.token;
      const snapshot = { project: { id: 'fixture', key: 'FIX', name: 'Restart fixture' }, tasks: [{ id: 'row', title: 'Before' }] };
      const created = await call('POST', '/projects', ott, { snapshot });
      assert.equal(created.status, 201);
      const route = '/projects/' + created.data.id;
      const issued = await call('POST', route + '/invites', ott, { email: editor.email });
      assert.equal(issued.status, 201);
      assert.equal((await call('POST', '/invites/accept', ett, { token: issued.data.token })).status, 200);
      const current = await call('GET', route, ett);
      current.data.snapshot.tasks[0].title = 'Acknowledged before restart';
      assert.equal((await call('PUT', route, ett, { version: current.data.version, snapshot: current.data.snapshot })).status, 200);
      assert.equal((await call('DELETE', route + '/members/' + invited.id, ott)).status, 204);
      const expected = await call('GET', route, ott);
      db.prepare('VACUUM INTO ?').run(copy);
      return { route, ott, ett, expected: expected.data };
    });
    for (const dbFile of [original, copy]) {
      await host(dbFile, async (_db, call) => {
        const read = await call('GET', claims.route, claims.ott);
        assert.equal(read.status, 200);
        assert.deepEqual(read.data, claims.expected);
        assert.equal(read.data.snapshot.tasks[0].title, 'Acknowledged before restart');
        assert.equal((await call('GET', claims.route, claims.ett)).status, 404);
      });
    }
  } finally {
    // Only explicitly named fixture files under the mkdtemp directory created here are removed.
    for (const file of [original, copy]) for (const suffix of ['', '-wal', '-shm']) await rm(file + suffix, { force: true });
    await rmdir(folder);
  }
});
