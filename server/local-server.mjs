import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import { createHash, randomBytes, randomUUID, scrypt as deriveKey, timingSafeEqual } from 'node:crypto';
import { createReadStream, mkdirSync, realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { promisify } from 'node:util';
import { validateSharedSnapshot } from '../src/core/shared-project-schema.js';
import { MAX_SHARED_REQUEST_BYTES as MAX_BODY, sharedSizeError } from '../src/core/shared-request.js';
import { initializeSharedSchema, sharedSchemaKind, withSharedTransaction } from './shared-schema.mjs';
import { inviteMailFromEnv, inviteMessage, validateInviteMail } from './invite-mail.mjs';

const scrypt = promisify(deriveKey);

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const INVITE_MS = 72 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const INVITE_DELIVERY_WINDOW_MS = 60 * 60 * 1000;
const NATIVE_ORIGINS = new Set(['https://gr8r.invalid', 'tgol://app']);
const idPattern = '[0-9a-f-]{36}';
const projectPath = new RegExp('^/api/projects/(' + idPattern + ')(?:/(invites|members/(' + idPattern + ')))?$');
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(32);
const digest = value => createHash('sha256').update(value).digest('hex');
// The copied code is intentionally useless for registration, even if an owner shares it privately.
const emailInviteKey = token => digest('tgol/email-invite/v1:' + token);
const pendingInviteKey = token => digest('tgol/pending-email-invite/v1:' + token);
const issueToken = () => randomBytes(32).toString('base64url');
const parseStored = raw => JSON.parse(raw);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function must(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

const hasControl = text => [...text].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);

function normalizedEmail(input) {
  const email = typeof input === 'string' ? input.trim().toLowerCase() : '';
  must(Buffer.byteLength(email) <= 254 && !hasControl(email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email), 400, 'Enter a valid email address.');
  return email;
}

const validPassword = value => typeof value === 'string' && value.length >= 12 && Buffer.byteLength(value) <= 256;

async function hashPassword(password, salt) {
  return scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function openDatabase(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; PRAGMA trusted_schema = OFF;');
    initializeSharedSchema(db);
    db.exec('PRAGMA journal_mode = WAL;');
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

export async function provisionUser(db, { email, name, password }) {
  email = normalizedEmail(email);
  name = typeof name === 'string' ? name.trim() : '';
  must(name.length > 0 && name.length <= 100, 400, 'Enter a display name up to 100 characters.');
  must(validPassword(password), 400, 'Use a password at least 12 characters and at most 256 UTF-8 bytes.');
  const user = { id: randomUUID(), email, name };
  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  must(
    db.prepare('INSERT OR IGNORE INTO users (id,email,name,salt,hash) VALUES (?,?,?,?,?)').run(user.id, email, name, salt, hash).changes,
    409,
    'That account already exists.',
  );
  return user;
}

async function resetPassword(filename, email, password) {
  email = normalizedEmail(email);
  must(validPassword(password), 400, 'Use a password at least 12 characters and at most 256 UTF-8 bytes.');
  let target;
  try {
    target = realpathSync(filename);
    must(statSync(target).isFile(), 400, 'Provide an existing TGOL shared-project service database.');
  } catch {
    throw new HttpError(400, 'Provide an existing TGOL shared-project service database.');
  }

  const salt = randomBytes(16);
  const hash = await hashPassword(password, salt);
  const uri = pathToFileURL(target);
  uri.searchParams.set('mode', 'rw');
  const db = new DatabaseSync(uri);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; PRAGMA trusted_schema = OFF;');
    try {
      must(sharedSchemaKind(db) === 'service', 400, 'Provide an existing, recognized TGOL service database, not a backup or legacy copy.');
    } catch {
      throw new HttpError(400, 'Provide an existing, recognized TGOL service database, not a backup or legacy copy.');
    }
    withSharedTransaction(db, () => {
      const user = db.prepare('SELECT id FROM users WHERE email=?').get(email);
      must(user, 404, 'No existing account matches that email.');
      db.prepare('UPDATE users SET salt=?,hash=? WHERE id=?').run(salt, hash, user.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    });
  } finally {
    db.close();
  }
}

function makeJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, status === 204 ? extraHeaders : { ...extraHeaders, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(status === 204 ? undefined : JSON.stringify(data));
}

async function readBody(req) {
  must(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''), 415, 'Send application/json.');
  must(Number(req.headers['content-length'] || 0) <= MAX_BODY, 413, sharedSizeError().message);
  const payload = await new Promise((done, fail) => {
    const parts = [];
    let length = 0;
    req.on('data', part => {
      length += part.length;
      if (length > MAX_BODY) {
        parts.length = 0;
        fail(new HttpError(413, 'The request is too large.'));
      } else {
        parts.push(part);
      }
    });
    req.on('end', () => {
      if (length <= MAX_BODY) done(Buffer.concat(parts).toString('utf8'));
    });
    req.on('error', fail);
    req.on('aborted', () => fail(new HttpError(400, 'The request was interrupted.')));
  });
  try {
    const value = JSON.parse(payload);
    must(value && typeof value === 'object' && !Array.isArray(value), 400, 'Send a JSON object.');
    return value;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'The request is not valid JSON.');
  }
}

function checkedSnapshot(input, ids) {
  try {
    if (!input || Object.keys(input).some(key => !['project', 'tasks', 'comments', 'labels', 'events'].includes(key))) throw new Error();
    return validateSharedSnapshot(input, ids);
  } catch {
    throw new HttpError(400, 'The shared project contains unsupported or invalid fields.');
  }
}

function transaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function checkCommentChanges(previous, proposed, user, role) {
  const old = new Map(previous.comments.map(item => [item.id, item]));
  const changed = new Map(proposed.comments.map(item => [item.id, item]));
  for (const item of proposed.comments) {
    const prior = old.get(item.id);
    if (!prior) {
      must(item.by === user.id, 403, 'New comments must use your own account.');
    } else {
      must(item.by === prior.by && item.task === prior.task && item.at === prior.at, 403, 'Comment authorship cannot be changed.');
      must(item.text === prior.text || item.by === user.id, 403, 'You can only edit your own comments.');
    }
  }
  const retainedTaskIds = new Set(proposed.tasks.map(task => task.id));
  for (const item of previous.comments) {
    // Deleting a task removes its comments as part of the same project edit.
    if (retainedTaskIds.has(item.task) && !changed.has(item.id)) must(role === 'owner' || item.by === user.id, 403, 'You can only delete your own comments.');
  }
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function within(root, candidate) {
  const rel = relative(root, candidate);
  return rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\') && !isAbsolute(rel);
}

function staticResponse(req, res, root, pathname) {
  must(root && ['GET', 'HEAD'].includes(req.method), 404, 'Not found.');
  let candidate;
  try {
    const name = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).slice(1);
    must(!name.startsWith('.') && !name.split(/[\\/]/).some(part => part.startsWith('.')), 404, 'Not found.');
    const resolved = resolve(root, name);
    must(within(root, resolved), 404, 'Not found.');
    candidate = realpathSync(resolved);
    must(within(root, candidate), 404, 'Not found.');
    must(statSync(candidate).isFile(), 404, 'Not found.');
  } catch {
    throw new HttpError(404, 'Not found.');
  }
  res.writeHead(200, {
    'Content-Type': mimeTypes[extname(candidate)] || 'application/octet-stream',
    'Content-Length': statSync(candidate).size,
  });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(candidate);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

export function createLocalServer({ db, dist = null, allowNative = false, now = Date.now, inviteMail = null } = {}) {
  if (!db) throw new Error('A database is required.');
  const mail = validateInviteMail(inviteMail);
  const staticRoot = dist ? realpathSync(dist) : null;
  const dbQuery = sql => db.prepare(sql);
  const loginAttempts = new Map();
  const inviteDeliveries = new Map();
  const activeMail = new Set();
  let activeScrypt = 0;

  function membership(projectId, userId, includeSnapshot = true) {
    const row = dbQuery(
      'SELECT p.id,p.title,p.version,m.role' +
        (includeSnapshot ? ',p.snapshot' : '') +
        ' FROM projects p JOIN members m ON m.project_id=p.id WHERE p.id=? AND m.user_id=?',
    ).get(projectId, userId);
    must(row, 404, 'Shared project not found.');
    return row;
  }

  function members(projectId) {
    return dbQuery('SELECT u.id,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id WHERE m.project_id=? ORDER BY m.role DESC, u.name, u.id').all(
      projectId,
    );
  }

  function rosterStamp(roster, role) {
    return digest(JSON.stringify([role, roster]));
  }

  function full(row, roster = members(row.id), stamp = rosterStamp(roster, row.role)) {
    return { id: row.id, version: row.version, snapshot: parseStored(row.snapshot), role: row.role, members: roster, rosterTag: stamp };
  }

  function authenticate(req) {
    const header = req.headers.authorization || '';
    const candidate = header.startsWith('Bearer ') ? header.slice(7) : '';
    must(tokenPattern.test(candidate), 401, 'Sign in to continue.');
    const key = digest(candidate);
    const user = dbQuery('SELECT u.id,u.email,u.name FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>?').get(key, now());
    must(user, 401, 'Sign in to continue.');
    return { user, key };
  }

  function limitLogin(ip) {
    const at = now();
    for (const [key, bucket] of loginAttempts) if (bucket.until <= at) loginAttempts.delete(key);
    const bucket = loginAttempts.get(ip) || { until: at + LOGIN_WINDOW_MS, count: 0 };
    must(loginAttempts.size < 2000 || loginAttempts.has(ip), 429, 'Too many sign-in attempts. Try again later.');
    must(bucket.count < 30, 429, 'Too many sign-in attempts. Try again later.');
    bucket.count++;
    loginAttempts.set(ip, bucket);
    return bucket;
  }

  async function login(req) {
    // Never trust forwarded-for headers; this beta has no proxy configuration.
    const bucket = limitLogin(req.socket.remoteAddress || 'local');
    const { email: submitted, password } = await readBody(req);
    let email;
    try {
      email = normalizedEmail(submitted);
    } catch {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    must(validPassword(password), 401, 'Email or password is incorrect.');
    must(activeScrypt < 2, 429, 'Sign-in is busy. Try again shortly.');
    const row = dbQuery('SELECT * FROM users WHERE email=?').get(email);
    let computed;
    activeScrypt++;
    try {
      computed = await hashPassword(password, row?.salt || dummySalt);
    } finally {
      activeScrypt--;
    }
    const match = timingSafeEqual(Buffer.from(row?.hash || dummyHash), computed);
    must(match && row, 401, 'Email or password is incorrect.');
    bucket.count = Math.max(0, bucket.count - 1);
    dbQuery('DELETE FROM sessions WHERE expires_at<=?').run(now());
    const token = issueToken();
    // Recheck the verifier as part of session insertion: an operator may have reset it while scrypt was running.
    const session = dbQuery('INSERT INTO sessions SELECT ?,id,? FROM users WHERE id=? AND salt=? AND hash=?').run(
      digest(token),
      now() + SESSION_MS,
      row.id,
      row.salt,
      row.hash,
    );
    must(session.changes, 401, 'Email or password is incorrect.');
    const { id, name } = row;
    return { token, user: { id, name, email } };
  }

  async function redeemInvite(req) {
    must(mail, 503, 'Email invitations are not configured on this server.');
    const bucket = limitLogin(req.socket.remoteAddress || 'local');
    const { token, name, password, email } = await readBody(req);
    must(typeof token === 'string' && tokenPattern.test(token), 400, 'Invite is invalid or expired.');
    must(email === undefined, 400, 'The account email comes from the invitation.');
    must(validPassword(password), 400, 'Use a password at least 12 characters and at most 256 UTF-8 bytes.');
    const key = emailInviteKey(token);
    const resolveInvite = () => dbQuery('SELECT project_id,email FROM invites WHERE token_hash=? AND expires_at>?').get(key, now());
    const existingAccount = invite => {
      must(invite, 400, 'Invite is invalid or expired.');
      must(!dbQuery('SELECT 1 FROM users WHERE email=?').get(invite.email), 409, 'Sign in to the existing account for this invitation, then accept it.');
    };
    const invite = resolveInvite();
    existingAccount(invite);
    const display = name === undefined ? 'New member' : typeof name === 'string' ? name.trim() : '';
    must(display.length > 0 && display.length <= 100 && !hasControl(display), 400, 'Enter a display name up to 100 characters.');
    must(activeScrypt < 2, 429, 'Sign-in is busy. Try again shortly.');
    const salt = randomBytes(16);
    let hash;
    activeScrypt++;
    try {
      hash = await hashPassword(password, salt);
    } finally {
      activeScrypt--;
    }
    const user = { id: randomUUID(), email: invite.email, name: display };
    const sessionToken = issueToken();
    const projectId = transaction(db, () => {
      const latest = resolveInvite();
      existingAccount(latest);
      must(latest.project_id === invite.project_id && latest.email === invite.email, 400, 'Invite is invalid or expired.');
      dbQuery('INSERT INTO users (id,email,name,salt,hash) VALUES (?,?,?,?,?)').run(user.id, user.email, user.name, salt, hash);
      dbQuery("INSERT INTO members VALUES (?,?,'editor')").run(latest.project_id, user.id);
      dbQuery('DELETE FROM invites WHERE token_hash=?').run(key);
      dbQuery('DELETE FROM sessions WHERE expires_at<=?').run(now());
      dbQuery('INSERT INTO sessions VALUES (?,?,?)').run(digest(sessionToken), user.id, now() + SESSION_MS);
      return latest.project_id;
    });
    bucket.count = Math.max(0, bucket.count - 1);
    return { token: sessionToken, user, projectId };
  }

  function limitMail(owner) {
    const at = now();
    for (const [key, entry] of inviteDeliveries) if (entry.until <= at) inviteDeliveries.delete(key);
    must(inviteDeliveries.size < 2000 || inviteDeliveries.has(owner), 429, 'Invitation delivery is busy. Try again later.');
    const entry = inviteDeliveries.get(owner) || { until: at + INVITE_DELIVERY_WINDOW_MS, count: 0 };
    must(entry.count < 12, 429, 'Too many emailed invitations. Try again later.');
    entry.count++;
    inviteDeliveries.set(owner, entry);
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost');
      const method = req.method;
      const api = pathname.startsWith('/api/');
      if (!api) return staticResponse(req, res, staticRoot, pathname);
      res.setHeader('Cache-Control', 'no-store');
      const origin = req.headers.origin;
      if (allowNative && NATIVE_ORIGINS.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        if (method === 'OPTIONS') {
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
          if (req.headers['access-control-request-private-network'] === 'true') res.setHeader('Access-Control-Allow-Private-Network', 'true');
          return makeJson(res, 204);
        }
      }
      must(method !== 'OPTIONS', 404, 'Not found.');
      if (pathname === '/api/shared-config' && method === 'GET') return makeJson(res, 200, { emailInvites: !!mail });
      if (pathname === '/api/session' && method === 'POST') return makeJson(res, 200, await login(req));
      if (pathname === '/api/invites/redeem' && method === 'POST') return makeJson(res, 201, await redeemInvite(req));

      if (pathname === '/api/session' && method === 'DELETE') {
        const { key } = authenticate(req);
        dbQuery('DELETE FROM sessions WHERE token_hash=?').run(key);
        return makeJson(res, 204);
      }
      if (pathname === '/api/projects' && method === 'GET') {
        const { user } = authenticate(req);
        const projects = dbQuery(
          'SELECT p.id,p.title,m.role,p.version FROM projects p JOIN members m ON p.id=m.project_id WHERE m.user_id=? ORDER BY p.title,p.id',
        ).all(user.id);
        return makeJson(res, 200, { projects });
      }
      if (pathname === '/api/projects' && method === 'POST') {
        authenticate(req);
        const { snapshot: input } = await readBody(req);
        const { user } = authenticate(req);
        const snapshot = checkedSnapshot(input, new Set([user.id]));
        const id = randomUUID();
        const row = transaction(db, () => {
          dbQuery('INSERT INTO projects VALUES (?,?,?,?)').run(id, snapshot.project.name, 1, JSON.stringify(snapshot));
          dbQuery("INSERT INTO members VALUES (?,?,'owner')").run(id, user.id);
          return full(membership(id, user.id));
        });
        return makeJson(res, 201, row);
      }
      if (pathname === '/api/invites/accept' && method === 'POST') {
        authenticate(req);
        const { token } = await readBody(req);
        const { user } = authenticate(req);
        must(typeof token === 'string' && tokenPattern.test(token), 400, 'Invite is invalid or expired.');
        const project = transaction(db, () => {
          const key = digest(token);
          const invite = dbQuery('SELECT * FROM invites WHERE (token_hash=? OR token_hash=?) AND expires_at>?').get(
            key,
            mail ? emailInviteKey(token) : key,
            now(),
          );
          must(invite && invite.email === user.email, 400, 'Invite is invalid or expired for this account.');
          dbQuery("INSERT OR IGNORE INTO members VALUES (?,?,'editor')").run(invite.project_id, user.id);
          dbQuery('DELETE FROM invites WHERE token_hash=?').run(invite.token_hash);
          return invite.project_id;
        });
        return makeJson(res, 200, { id: project });
      }

      const path = projectPath.exec(pathname);
      must(path, 404, 'Not found.');
      const [, projectId, subroute, memberId] = path;
      if (method === 'GET' && !subroute) {
        const { user } = authenticate(req);
        const authorized = membership(projectId, user.id, false);
        const roster = members(projectId);
        const stamp = rosterStamp(roster, authorized.role);
        if (searchParams.get('version') === String(authorized.version) && searchParams.get('roster') === stamp) return makeJson(res, 204);
        return makeJson(res, 200, full(membership(projectId, user.id), roster, stamp));
      }
      if (method === 'PUT' && !subroute) {
        membership(projectId, authenticate(req).user.id);
        const { version, snapshot: input } = await readBody(req);
        const { user } = authenticate(req);
        const row = transaction(db, () => {
          const current = membership(projectId, user.id);
          must(Number.isSafeInteger(version) && version > 0, 400, 'Provide the project version you are editing.');
          must(current.version === version, 409, 'This project has changed. Reload the project before saving.');
          const snapshot = checkedSnapshot(input, new Set(members(projectId).map(member => member.id)));
          const previous = parseStored(current.snapshot);
          must(previous.project.id === snapshot.project.id, 400, 'The shared project identity cannot change.');
          checkCommentChanges(previous, snapshot, user, current.role);
          const changes = dbQuery('UPDATE projects SET snapshot=?,title=?,version=version+1 WHERE id=? AND version=?').run(
            JSON.stringify(snapshot),
            snapshot.project.name,
            projectId,
            version,
          ).changes;
          must(changes, 409, 'This project has changed. Reload the project before saving.');
          return full(membership(projectId, user.id));
        });
        return makeJson(res, 200, row);
      }
      if (method === 'POST' && subroute === 'invites') {
        must(membership(projectId, authenticate(req).user.id).role === 'owner', 403, 'Only the owner can invite members.');
        const { email: submitted, delivery = 'manual' } = await readBody(req);
        const email = normalizedEmail(submitted);
        const { user } = authenticate(req);
        must(delivery === 'manual' || delivery === 'email', 400, 'Choose manual or email invitation delivery.');
        const byMail = delivery === 'email';
        if (byMail) must(mail, 503, 'Email invitations are not configured on this server.');
        const alreadyMember = () => dbQuery('SELECT 1 FROM members m JOIN users u ON u.id=m.user_id WHERE m.project_id=? AND u.email=?').get(projectId, email);
        const flight = JSON.stringify([projectId, email]);
        must(!activeMail.has(flight), 409, 'An email invitation for this address is already being sent.');
        if (byMail) {
          must(activeMail.size < 4, 429, 'Invitation delivery is busy. Try again later.');
          limitMail(user.id);
          activeMail.add(flight);
        }
        const token = issueToken();
        // Do not activate a link until the transport actually accepts it, including across a restart.
        const key = byMail ? pendingInviteKey(token) : digest(token);
        const expires = now() + INVITE_MS;
        const expiresAt = new Date(expires).toISOString();
        try {
          transaction(db, () => {
            must(membership(projectId, user.id).role === 'owner', 403, 'Only the owner can invite members.');
            must(!alreadyMember(), 409, 'That account already belongs to the project.');
            dbQuery('DELETE FROM invites WHERE expires_at<=?').run(now());
            if (!byMail) dbQuery('DELETE FROM invites WHERE project_id=? AND email=?').run(projectId, email);
            dbQuery('INSERT INTO invites VALUES (?,?,?,?)').run(key, projectId, email, expires);
          });
          if (!byMail) return makeJson(res, 201, { token, expiresAt });
          try {
            await mail.send(inviteMessage(mail.baseUrl, token, email, expiresAt));
          } catch {
            dbQuery('DELETE FROM invites WHERE token_hash=?').run(key);
            throw new HttpError(502, 'The email provider did not confirm the invitation. The link was cancelled.');
          }
          const activated = transaction(db, () => {
            if (alreadyMember()) {
              dbQuery('DELETE FROM invites WHERE token_hash=?').run(key);
              return false;
            }
            const latestKey = emailInviteKey(token);
            const claimed = dbQuery('UPDATE invites SET token_hash=? WHERE token_hash=? AND expires_at>?').run(latestKey, key, now()).changes;
            if (!claimed) return false;
            dbQuery('DELETE FROM invites WHERE project_id=? AND email=? AND token_hash<>?').run(projectId, email, latestKey);
            return true;
          });
          must(activated, 409, 'The email provider accepted the message, but the invitation was no longer pending.');
          return makeJson(res, 201, { delivery: 'queued', expiresAt });
        } finally {
          if (byMail) activeMail.delete(flight);
        }
      }
      if (method === 'DELETE' && subroute === 'invites') {
        must(membership(projectId, authenticate(req).user.id).role === 'owner', 403, 'Only the owner can cancel invites.');
        const { token, email: submitted } = await readBody(req);
        const { user } = authenticate(req);
        must((token === undefined) !== (submitted === undefined), 400, 'Provide an invitation code or email address.');
        const email = submitted === undefined ? undefined : normalizedEmail(submitted);
        must(email !== undefined || (typeof token === 'string' && tokenPattern.test(token)), 400, 'Invite is invalid.');
        transaction(db, () => {
          must(membership(projectId, user.id).role === 'owner', 403, 'Only the owner can cancel invites.');
          const removed =
            email === undefined
              ? dbQuery('DELETE FROM invites WHERE project_id=? AND token_hash=?').run(projectId, digest(token))
              : dbQuery('DELETE FROM invites WHERE project_id=? AND email=?').run(projectId, email);
          must(removed.changes, 404, 'Invite not found.');
        });
        return makeJson(res, 204);
      }
      if (method === 'DELETE' && memberId) {
        const { user } = authenticate(req);
        transaction(db, () => {
          const current = membership(projectId, user.id);
          must(current.role === 'owner', 403, 'Only the owner can remove members.');
          must(memberId !== user.id, 400, 'The project owner cannot be removed.');
          const departing = dbQuery('SELECT email FROM users WHERE id=?').get(memberId);
          must(departing, 404, 'Project member not found.');
          must(
            dbQuery("DELETE FROM members WHERE project_id=? AND user_id=? AND role='editor'").run(projectId, memberId).changes,
            404,
            'Project member not found.',
          );
          dbQuery('DELETE FROM invites WHERE project_id=? AND email=?').run(projectId, departing.email);
          const snapshot = parseStored(current.snapshot);
          for (const task of snapshot.tasks) {
            if (task.assignee === memberId) task.assignee = null;
            for (const subtask of task.subtasks || []) if (subtask.assignee === memberId) subtask.assignee = null;
          }
          for (const comment of snapshot.comments) if (comment.by === memberId) comment.by = null;
          const verified = checkedSnapshot(snapshot, new Set(members(projectId).map(member => member.id)));
          dbQuery('UPDATE projects SET snapshot=?,version=version+1 WHERE id=?').run(JSON.stringify(verified), projectId);
        });
        return makeJson(res, 204);
      }
      throw new HttpError(404, 'Not found.');
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error instanceof HttpError) return makeJson(res, error.status, { error: error.message });
      return makeJson(res, 500, { error: 'The local server could not complete that request.' });
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.maxRequestsPerSocket = 500;
  return server;
}

function options(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const opt = args[i];
    if (opt === '--native-origin') {
      out.native = true;
      continue;
    }
    if (opt === '--allow-network') {
      out.allowNetwork = true;
      continue;
    }
    const key = opt.slice(2);
    if (!['db', 'host', 'port', 'dist', 'email', 'name'].includes(key) || !args[i + 1] || args[i + 1].startsWith('--'))
      throw new Error('Unrecognized or incomplete command option.');
    out[key] = args[++i];
  }
  return out;
}

async function cli() {
  const [command, ...args] = process.argv.slice(2);
  const opts = options(args);
  if (!['account', 'reset-password', 'serve'].includes(command)) throw new Error('Choose account, reset-password or serve. See server/README.md.');
  const filename = opts.db || join(process.env.LOCALAPPDATA || homedir(), 'TGOL Multiplayer Test', 'projects.sqlite');
  if (command === 'account' || command === 'reset-password') {
    if (command === 'reset-password' && (!opts.db || !opts.email || Object.keys(opts).some(key => key !== 'db' && key !== 'email')))
      throw new Error('Password reset requires only --db and --email. See server/README.md.');
    if (process.stdin.isTTY) throw new Error('Pipe the password on standard input, not as a command argument. See server/README.md.');
    process.stdin.setEncoding('utf8');
    let password = '';
    for await (const text of process.stdin) {
      password += text;
      if (password.length > 512) throw new Error('Password is too long.');
    }
    if (command === 'reset-password') {
      await resetPassword(opts.db, opts.email, password.replace(/\r?\n$/, ''));
      console.log('Local password reset. Previous sessions were revoked.');
      return;
    }
    const db = openDatabase(filename);
    try {
      await provisionUser(db, { email: opts.email, name: opts.name, password: password.replace(/\r?\n$/, '') });
      console.log('Local account provisioned.');
    } finally {
      db.close();
    }
    return;
  }

  const host = opts.host || '127.0.0.1';
  if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !opts.allowNetwork)
    throw new Error('Refusing non-loopback binding without --allow-network. See server/README.md.');
  const port = Number(opts.port ?? 4317);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Enter a port from 1 to 65535.');
  const inviteMail = inviteMailFromEnv(process.env);
  const db = openDatabase(filename);
  const server = createLocalServer({ db, dist: opts.dist, allowNative: opts.native, inviteMail });
  const stop = () => server.close(() => db.close());
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  server.listen(port, host, () => {
    const printableHost = host.includes(':') ? '[' + host + ']' : host;
    console.log('TGOL local test server: http://' + printableHost + ':' + port);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cli().catch(error => {
    console.error(error instanceof HttpError || error.message?.includes('server/README.md') ? error.message : 'Local server or account setup failed.');
    process.exitCode = 1;
  });
}
