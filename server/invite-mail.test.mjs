import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { URL, URLSearchParams } from 'node:url';
import { inviteMailFromEnv } from './invite-mail.mjs';
import { openDatabase, provisionUser, createLocalServer } from './local-server.mjs';

const password = 'synthetic-fixture-password';
const ownerEmail = 'owner@example.test';
const existingEmail = 'existing@example.test';
const baseUrl = 'https://join.example.test';
const recipient = 'new@example.test';
const snapshot = {
  project: { id: 'fixture', key: 'FIX', name: 'Synthetic project not disclosed in email' },
  tasks: [{ id: 'sample', title: 'Synthetic task not disclosed in email' }],
  comments: [],
  labels: [],
  events: [],
};

function tokenOf(message) {
  const url = new URL(message.url);
  assert.equal(url.origin, baseUrl);
  assert.equal(url.pathname, '/');
  assert.equal(url.search, '');
  const code = new URLSearchParams(url.hash.slice(1)).get('invite');
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  return code;
}

async function fixture(t, send) {
  let clock = Date.parse('2026-12-17T00:00:00Z');
  const db = openDatabase(':memory:');
  const messages = [];
  await provisionUser(db, { email: ownerEmail, password, name: 'Synthetic Owner' });
  const existing = await provisionUser(db, { email: 'Existing@Example.TEST', password, name: 'Synthetic Existing' });
  const mail = send === false ? null : { baseUrl, send: send || (async message => messages.push(message)) };
  const server = createLocalServer({ db, inviteMail: mail, now: () => clock });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    db.close();
  });
  const address = 'http://127.0.0.1:' + server.address().port;
  const call = async (method, path, body, token) => {
    const headers = {};
    if (body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const init = { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) };
    const response = await globalThis.fetch(address + path, init);
    return { status: response.status, data: (response.headers.get('content-type') || '').includes('json') ? await response.json() : null };
  };
  const login = (email, chosen = password) => call('POST', '/api/session', { email, password: chosen });
  const { token: owner } = (await login(ownerEmail)).data;
  const create = () => call('POST', '/api/projects', { snapshot }, owner);
  const first = await create();
  assert.equal(first.status, 201);
  const path = '/api/projects/' + first.data.id;
  const issue = (email, delivery = 'email') => call('POST', path + '/invites', { email, delivery }, owner);
  const redeem = (token, info = {}) => call('POST', '/api/invites/redeem', { token, password, name: 'Synthetic New', ...info });
  return {
    call,
    login,
    path,
    id: first.data.id,
    issue,
    redeem,
    create,
    owner,
    messages,
    existing,
    advanceTo: time => {
      clock = time;
    },
  };
}

test('the delivered one-use link creates only the invited editor and never discloses private project data', async t => {
  const f = await fixture(t);
  assert.deepEqual((await f.call('GET', '/api/shared-config')).data, { emailInvites: true });
  const other = await f.create();
  const sent = await f.issue(' New@Example.TEST ');
  assert.equal(sent.status, 201);
  assert.deepEqual(Object.keys(sent.data).sort(), ['delivery', 'expiresAt']);
  assert.equal(sent.data.delivery, 'queued');
  assert.equal(f.messages.length, 1);
  const message = f.messages[0];
  assert.equal(message.to, recipient);
  assert.equal(message.expiresAt, sent.data.expiresAt);
  assert.doesNotMatch(JSON.stringify(message), /Synthetic project not disclosed|Synthetic task not disclosed|Synthetic Owner/);
  const code = tokenOf(message);
  // Ordinary link previews do not submit an authenticated join or create an account.
  await f.call('GET', '/#invite=' + code);
  assert.equal((await f.redeem(code, { email: 'unrelated@example.test' })).status, 400);
  assert.equal((await f.redeem(code, { password: 'too short' })).status, 400);
  const attempts = await Promise.all([f.redeem(code), f.redeem(code)]);
  assert.deepEqual(attempts.map(reply => reply.status).sort(), [201, 400]);
  const joined = attempts.find(reply => reply.status === 201);
  assert.equal(joined.data.user.email, recipient);
  assert.equal(joined.data.projectId, f.id);
  const visible = await f.call('GET', '/api/projects', null, joined.data.token);
  assert.deepEqual(
    visible.data.projects.map(project => project.id),
    [f.id],
  );
  assert.notEqual(other.data.id, f.id);
  const project = await f.call('GET', f.path, null, joined.data.token);
  assert.equal(project.data.role, 'editor');
  assert.equal((await f.login('NEW@example.test')).data.user.id, joined.data.user.id);
  assert.equal((await f.redeem(code)).status, 400);
});

test('a manually provisioned account keeps its password; the emailed link can only be accepted by the matching account', async t => {
  const f = await fixture(t);
  assert.equal((await f.issue('EXISTING@example.test')).status, 201);
  const code = tokenOf(f.messages[0]);
  const attempt = await f.redeem(code, { password: 'another-fictional-password' });
  assert.equal(attempt.status, 409);
  assert.equal((await f.login(existingEmail, 'another-fictional-password')).status, 401);
  assert.equal((await f.call('POST', '/api/invites/accept', { token: code }, f.owner)).status, 400);
  const login = await f.login('EXISTING@example.test');
  assert.equal(login.data.user.id, f.existing.id);
  assert.equal((await f.call('POST', '/api/invites/accept', { token: code }, login.data.token)).data.id, f.id);
  assert.equal((await f.call('POST', '/api/invites/accept', { token: code }, login.data.token)).status, 400);
});

test('manual codes cannot provision new accounts, mailed links expire, and the owner can revoke an emailed invite by recipient', async t => {
  const f = await fixture(t);
  const manual = await f.issue(recipient, 'manual');
  assert.match(manual.data.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await f.redeem(manual.data.token)).status, 400);
  const sent = await f.issue(recipient);
  f.advanceTo(Date.parse(sent.data.expiresAt) + 1);
  assert.equal((await f.redeem(tokenOf(f.messages[0]))).status, 400);
  const next = await f.issue(recipient);
  assert.equal(next.status, 201);
  assert.equal((await f.call('DELETE', f.path + '/invites', { email: ' NEW@example.test ' }, f.owner)).status, 204);
  assert.equal((await f.redeem(tokenOf(f.messages[1]))).status, 400);
});

test('disabled delivery advertises no email invitations and does not enable unsolicited signup', async t => {
  const f = await fixture(t, false);
  assert.deepEqual((await f.call('GET', '/api/shared-config')).data, { emailInvites: false });
  assert.equal((await f.issue(recipient)).status, 503);
  const manual = await f.issue(existingEmail, 'manual');
  assert.equal(manual.status, 201);
  assert.equal((await f.redeem(manual.data.token)).status, 503);
  const login = await f.login(existingEmail);
  assert.equal((await f.call('POST', '/api/invites/accept', { token: manual.data.token }, login.data.token)).status, 200);
});

test('overlapping sends do not replace an in-flight link and a failed provider invalidates it', async t => {
  let capture;
  let fail;
  const sending = new Promise(resolve => {
    capture = resolve;
  });
  const f = await fixture(t, message => {
    capture(message);
    return new Promise((_resolve, reject) => {
      fail = reject;
    });
  });
  const first = f.issue(recipient);
  const pending = await sending;
  try {
    assert.equal((await f.issue(recipient)).status, 409);
    assert.equal((await f.issue(recipient, 'manual')).status, 409);
    assert.equal((await f.redeem(tokenOf(pending))).status, 400);
  } finally {
    fail(new Error('Fixture provider rejected mail'));
  }
  assert.equal((await first).status, 502);
  assert.equal((await f.redeem(tokenOf(pending))).status, 400);
});

test('a rejected resend preserves the previous link, and a successful resend replaces the previous link', async t => {
  const mail = [];
  const f = await fixture(t, async message => {
    mail.push(message);
    if (mail.length === 2) throw new Error('Fixture provider rejected resend');
  });
  assert.equal((await f.issue(recipient)).status, 201);
  assert.equal((await f.issue(recipient)).status, 502);
  assert.equal((await f.redeem(tokenOf(mail[1]))).status, 400);
  assert.equal((await f.redeem(tokenOf(mail[0]))).status, 201);
  const next = 'another@example.test';
  assert.equal((await f.issue(next)).status, 201);
  assert.equal((await f.issue(next)).status, 201);
  assert.equal((await f.redeem(tokenOf(mail[2]))).status, 400);
  const unnamed = await f.redeem(tokenOf(mail[3]), { name: undefined });
  assert.equal(unnamed.status, 201);
  assert.equal(unnamed.data.user.name, 'New member');
});

test('the configured webhook uses only its fixed HTTPS URL, bound timeout, bearer authentication and generic message', async () => {
  assert.equal(inviteMailFromEnv({}), null);
  assert.throws(() => inviteMailFromEnv({ TGOL_INVITE_BASE_URL: baseUrl }), /Configure/);
  assert.throws(() =>
    inviteMailFromEnv({
      TGOL_INVITE_BASE_URL: 'http://example.test',
      TGOL_INVITE_WEBHOOK_URL: 'https://mailer.example.test/dispatch',
      TGOL_INVITE_WEBHOOK_TOKEN: 'synthetic-webhook-secret',
    }),
  );
  let actual;
  const config = inviteMailFromEnv(
    {
      TGOL_INVITE_BASE_URL: baseUrl + '/',
      TGOL_INVITE_WEBHOOK_URL: 'https://mailer.example.test/dispatch',
      TGOL_INVITE_WEBHOOK_TOKEN: 'synthetic-webhook-secret',
    },
    async (url, init) => {
      actual = { url, init };
      return new globalThis.Response(null, { status: 202 });
    },
  );
  await config.send({ to: recipient, subject: 'Synthetic mail' });
  assert.equal(config.baseUrl, baseUrl);
  assert.equal(actual.url.href, 'https://mailer.example.test/dispatch');
  assert.equal(actual.init.headers.Authorization, 'Bearer synthetic-webhook-secret');
  assert.equal(actual.init.redirect, 'error');
  assert.ok(actual.init.signal instanceof globalThis.AbortSignal);
  assert.deepEqual(JSON.parse(actual.init.body), { to: recipient, subject: 'Synthetic mail' });
});
