import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { URLSearchParams } from 'node:url';
import { openDatabase, provisionUser, createLocalServer } from './local-server.mjs';

test('local server authorizes project membership, binds invites, enforces versions and revocation', async () => {
  let now = Date.parse('2026-12-16T07:00:00Z');
  const db = openDatabase(':memory:');
  const owner = await provisionUser(db, { email: 'owner@example.test', name: 'Fixture Owner', password: 'synthetic-owner-credential' });
  const editor = await provisionUser(db, { email: 'editor@example.test', name: 'Fixture Editor', password: 'synthetic-editor-credential' });
  await provisionUser(db, { email: 'otherwise@example.test', name: 'Fixture Other', password: 'synthetic-other-credential' });
  const server = createLocalServer({ db, now: () => now });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (method, path, { token, body, origin } = {}) => {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (origin) headers.Origin = origin;
    const res = await globalThis.fetch(base + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, data: res.status === 204 ? null : await res.json(), headers: res.headers };
  };
  const authed = (token, method, path, body) => call(method, path, { token, body });
  const login = (email, password) => call('POST', '/session', { body: { email, password } });
  try {
    assert.equal((await call('POST', '/signup', { body: { email: 'cannot-sign-up@example.test' } })).status, 404);
    assert.equal((await login(owner.email, 'incorrect-credentials')).status, 401);
    assert.equal((await login('unknown@example.test', 'incorrect-credentials')).status, 401);
    const first = await login('OWNER@example.test', 'synthetic-owner-credential');
    const second = await login(editor.email, 'synthetic-editor-credential');
    const third = await login('otherwise@example.test', 'synthetic-other-credential');
    assert.equal(first.status, 200);
    assert.deepEqual(first.data.user, owner);
    const ownerToken = first.data.token;
    const editorToken = second.data.token;
    const otherToken = third.data.token;

    assert.equal((await call('GET', '/projects')).status, 401);
    const noCors = await call('OPTIONS', '/projects', { origin: 'https://gr8r.invalid' });
    assert.equal(noCors.status, 404);
    assert.equal(noCors.headers.get('access-control-allow-origin'), null);

    const snapshot = {
      project: { id: 'fixture', key: 'FIX', name: 'Fixture' },
      tasks: [{ id: 'fixture-task', title: 'Fixture task' }],
      comments: [],
      labels: [],
      events: [],
    };
    const created = await authed(ownerToken, 'POST', '/projects', { snapshot });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.equal(created.data.role, 'owner');
    assert.equal(created.data.version, 1);
    assert.deepEqual(created.data.members, [{ id: owner.id, name: owner.name, role: 'owner' }]);
    const path = '/projects/' + created.data.id;
    const conditional = doc => path + '?' + new URLSearchParams({ version: doc.version, roster: doc.rosterTag });
    assert.equal((await authed(ownerToken, 'GET', conditional(created.data))).status, 204);
    assert.equal((await authed(otherToken, 'GET', conditional(created.data))).status, 404);
    assert.deepEqual((await authed(editorToken, 'GET', '/projects')).data.projects, []);
    assert.equal((await authed(editorToken, 'GET', path)).status, 404);
    assert.equal((await authed(otherToken, 'PUT', path, { version: 1, snapshot })).status, 404);

    const cancelled = await authed(ownerToken, 'POST', path + '/invites', { email: editor.email });
    assert.equal(cancelled.status, 201);
    assert.equal((await authed(ownerToken, 'DELETE', path + '/invites', { token: cancelled.data.token })).status, 204);
    assert.equal((await authed(editorToken, 'POST', '/invites/accept', { token: cancelled.data.token })).status, 400);
    const expires = await authed(ownerToken, 'POST', path + '/invites', { email: editor.email });
    now = Date.parse(expires.data.expiresAt) + 1;
    assert.equal((await authed(editorToken, 'POST', '/invites/accept', { token: expires.data.token })).status, 400);

    const invitation = await authed(ownerToken, 'POST', path + '/invites', { email: editor.email });
    assert.equal(invitation.status, 201);
    assert.equal((await authed(otherToken, 'POST', '/invites/accept', { token: invitation.data.token })).status, 400);
    assert.deepEqual((await authed(editorToken, 'POST', '/invites/accept', { token: invitation.data.token })).data, { id: created.data.id });
    assert.equal((await authed(editorToken, 'POST', '/invites/accept', { token: invitation.data.token })).status, 400);
    const invited = await authed(editorToken, 'GET', path);
    assert.equal(invited.data.role, 'editor');
    assert.deepEqual(invited.data.members.map(member => member.role).sort(), ['editor', 'owner']);
    assert.equal((await authed(editorToken, 'POST', path + '/invites', { email: 'otherwise@example.test' })).status, 403);
    assert.equal((await authed(editorToken, 'DELETE', path + '/members/' + owner.id)).status, 403);

    const rosterRefresh = await authed(ownerToken, 'GET', conditional(created.data));
    assert.equal(rosterRefresh.status, 200);
    assert.equal(rosterRefresh.data.version, created.data.version);
    assert.notEqual(rosterRefresh.data.rosterTag, created.data.rosterTag);
    assert.equal((await authed(ownerToken, 'GET', conditional(rosterRefresh.data))).status, 204);
    assert.equal((await authed(ownerToken, 'POST', '/projects', { snapshot: { ...snapshot, extra: '漢'.repeat(350000) } })).status, 413);

    const updated = globalThis.structuredClone(invited.data.snapshot);
    updated.project.name = 'Fixture edited';
    const firstUpdate = await authed(editorToken, 'PUT', path, { version: invited.data.version, snapshot: updated });
    assert.equal(firstUpdate.status, 200, JSON.stringify(firstUpdate.data));
    assert.equal(firstUpdate.data.version, 2);
    assert.equal((await authed(ownerToken, 'PUT', path, { version: 1, snapshot: updated })).status, 409);
    const ownerRead = await authed(ownerToken, 'GET', path);
    assert.equal(ownerRead.data.snapshot.project.name, 'Fixture edited');
    assert.equal((await authed(ownerToken, 'PUT', path, { version: 2, snapshot: { ...updated, privateNotes: ['not shared'] } })).status, 400);
    assert.equal((await authed(editorToken, 'PUT', path, { version: 2, snapshot: { ...updated, role: 'owner' } })).status, 400);
    const withComment = globalThis.structuredClone(ownerRead.data.snapshot);
    withComment.tasks[0].assignee = editor.id;
    withComment.comments.push({ id: 'fixture-comment', task: 'fixture-task', by: owner.id, text: 'Fixture comment', at: now });
    assert.equal((await authed(editorToken, 'PUT', path, { version: 2, snapshot: withComment })).status, 403);
    withComment.comments[0].by = editor.id;
    const concurrent = await Promise.all([
      authed(editorToken, 'PUT', path, { version: 2, snapshot: withComment }),
      authed(editorToken, 'PUT', path, { version: 2, snapshot: withComment }),
    ]);
    assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
    assert.equal((await authed(ownerToken, 'DELETE', path + '/members/' + editor.id)).status, 204);
    assert.equal((await authed(editorToken, 'GET', path)).status, 404);
    assert.equal((await authed(editorToken, 'PUT', path, { version: 2, snapshot: updated })).status, 404);
    assert.equal((await authed(editorToken, 'GET', conditional(invited.data))).status, 404);
    const done = await authed(ownerToken, 'GET', path);
    assert.equal(done.data.version, 4);
    assert.equal(done.data.snapshot.comments[0].by, null);
    assert.equal(done.data.snapshot.comments[0].text, 'Fixture comment');
    assert.equal(done.data.snapshot.tasks[0].assignee, null);
    assert.equal(done.data.members.length, 1);

    assert.equal((await authed(ownerToken, 'DELETE', '/session')).status, 204);
    assert.equal((await authed(ownerToken, 'GET', '/projects')).status, 401);
  } finally {
    server.close();
    await once(server, 'close');
    db.close();
  }
});
