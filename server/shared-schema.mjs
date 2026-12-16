export const SHARED_DB_ID = 0x54474f4c;
export const BACKUP_DB_ID = 0x5447424b;
export const SHARED_DB_VERSION = 1;

// Version zero is the original unmarked schema. Version one records ownership and version
// explicitly, preserving every row. A differently shaped or newer file is never changed.
const definitions = [
  'CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, salt BLOB NOT NULL, hash BLOB NOT NULL)',
  'CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL)',
  'CREATE INDEX sessions_by_expiry ON sessions(expires_at)',
  'CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, version INTEGER NOT NULL, snapshot TEXT NOT NULL)',
  "CREATE TABLE members (project_id TEXT NOT NULL REFERENCES projects(id), user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL CHECK (role IN ('owner','editor')), PRIMARY KEY (project_id, user_id))",
  'CREATE INDEX members_by_user ON members(user_id)',
  'CREATE TABLE invites (token_hash TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), email TEXT NOT NULL, expires_at INTEGER NOT NULL)',
  'CREATE INDEX invites_by_project_email ON invites(project_id, email)',
];
const normalized = sql =>
  sql
    ?.replace(/\bIF NOT EXISTS\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
const expected = new Set(definitions.map(normalized));

export function withSharedTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function sharedSchemaKind(db, { allowEmpty = false } = {}) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  const type = db.prepare('PRAGMA application_id').get().application_id;
  if (version > SHARED_DB_VERSION) throw new Error('Database schema is newer than this TGOL version.');
  const rows = db
    .prepare('SELECT name,sql FROM sqlite_schema')
    .all()
    .filter(row => !row.name.startsWith('sqlite_'));
  if (allowEmpty && !rows.length && version === 0 && type === 0) return 'empty';
  if (rows.length !== expected.size || !rows.every(row => expected.has(normalized(row.sql))))
    throw new Error('This file is not a recognized TGOL shared-project database.');
  if (version === 0 && type === 0) return 'legacy';
  if (version === SHARED_DB_VERSION && type === SHARED_DB_ID) return 'service';
  if (version === SHARED_DB_VERSION && type === BACKUP_DB_ID) return 'backup';
  throw new Error('This file is not a recognized TGOL shared-project database.');
}

export function markSharedSchema(db, type) {
  if (![SHARED_DB_ID, BACKUP_DB_ID].includes(type)) throw new Error('Unknown TGOL database type.');
  db.exec('PRAGMA application_id = ' + type + '; PRAGMA user_version = ' + SHARED_DB_VERSION + ';');
}

export function initializeSharedSchema(db) {
  return withSharedTransaction(db, () => {
    const kind = sharedSchemaKind(db, { allowEmpty: true });
    if (kind === 'backup') throw new Error('This is a backup. Use restore-copy to make a separate service database.');
    if (kind === 'empty') db.exec(definitions.join(';') + ';');
    if (kind !== 'service') markSharedSchema(db, SHARED_DB_ID);
  });
}
