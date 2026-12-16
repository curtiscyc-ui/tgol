'use strict';

const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const MAX = 48 * 1024 * 1024;
const DB_ID = 0x54474f4c;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && value.length > 0;
function state(doc, active) {
  if (!object(doc) || !object(doc.ws) || !id(doc.ws.id) || typeof doc.ws.name !== 'string') return false;
  if (
    active &&
    (!Array.isArray(doc.workspaces) || !doc.workspaces.length || !doc.workspaces.every(ws => object(ws) && id(ws.id) && typeof ws.name === 'string'))
  )
    return false;
  for (const key of ['tasks', 'projects', 'members', 'projOrder', 'comments', 'events', 'files', 'activity', 'notifs'])
    if (!Array.isArray(doc[key]) || !doc[key].every(key === 'projOrder' ? id : object)) return false;
  return doc.tasks.every(t => id(t.id) && Array.isArray(t.deps) && Array.isArray(t.subtasks)) && doc.projects.every(p => id(p.id));
}
function workspace(raw) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > MAX) throw new Error('Workspace is missing or too large.');
  const doc = JSON.parse(raw);
  if (
    !object(doc) ||
    (doc.workspaceVersion != null && ![0, 1].includes(doc.workspaceVersion)) ||
    !state(doc.data, true) ||
    (doc.inactive != null && (!object(doc.inactive) || !Object.values(doc.inactive).every(v => object(v) && state(v.data, false)))) ||
    (doc.views != null && !object(doc.views)) ||
    (doc.prefs != null && !object(doc.prefs))
  )
    throw new Error('Unrecognized or incomplete workspace.');
  return doc;
}
function school(rows) {
  const time = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;
  if (rows === null) return null;
  if (
    !Array.isArray(rows) ||
    rows.length > 100000 ||
    !rows.every(
      row =>
        Array.isArray(row) &&
        row.length >= 4 &&
        row.length <= 7 &&
        row.every(value => value == null || Number.isSafeInteger(value) || (typeof value === 'string' && value.length <= 512)) &&
        typeof row[0] === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(row[0]) &&
        typeof row[1] === 'string' &&
        time.test(row[1]) &&
        (row[2] == null || row[2] === '' || (typeof row[2] === 'string' && time.test(row[2]))) &&
        typeof row[3] === 'string' &&
        row[3].trim(),
    )
  )
    throw new Error('Unrecognized timetable.');
  return rows;
}
function guardSize(value) {
  if (Buffer.byteLength(value) > MAX) throw new Error('Complete portable backup exceeds the 48 MiB limit.');
  return value;
}
function encode(doc, lessons) {
  if (!doc) throw new Error('Your workspace has not been saved yet.');
  return guardSize(JSON.stringify({ format: 'tgol-workspace-backup', version: 1, exportedAt: new Date().toISOString(), workspace: doc, schoolRows: lessons }));
}
function atomic(file, value) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, value, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
  } catch (error) {
    try {
      fs.unlinkSync(temp);
    } catch {
      /* Keep the original error. */
    }
    throw error;
  }
}
function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dbPath = path.join(dir, 'workspace.sqlite');
  const db = new DatabaseSync(dbPath);
  const transaction = fn => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const v = fn();
      db.exec('COMMIT');
      return v;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* SQLite will surface the original error. */
      }
      throw error;
    }
  };
  try {
    const check = db.prepare('PRAGMA quick_check').get()?.quick_check;
    if (check !== 'ok') throw new Error('Offline workspace database is unreadable.');
    const version = db.prepare('PRAGMA application_id').get().application_id;
    const schema = db.prepare('PRAGMA user_version').get().user_version;
    const tables = db
      .prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'")
      .all()
      .map(x => x.name)
      .sort()
      .join(',');
    if (version === 0 && schema === 0 && !tables) {
      transaction(() => {
        db.exec(
          'CREATE TABLE workspace (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL); CREATE TABLE timetable (id INTEGER PRIMARY KEY CHECK(id=1), rows TEXT NOT NULL); PRAGMA application_id=' +
            DB_ID +
            '; PRAGMA user_version=1;',
        );
      });
    } else if (version !== DB_ID || schema !== 1 || tables !== 'timetable,workspace') throw new Error('This is not a TGOL desktop workspace database.');
    if (process.platform !== 'win32') fs.chmodSync(dbPath, 0o600);
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;');
    const read = () => db.prepare('SELECT payload FROM workspace WHERE id=1').get()?.payload ?? null;
    const readSchool = () => {
      const rows = db.prepare('SELECT rows FROM timetable WHERE id=1').get()?.rows;
      return rows == null ? null : school(JSON.parse(rows));
    };
    const write = raw => db.prepare('INSERT INTO workspace VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(raw);
    const writeSchool = rows => {
      if (rows === null) db.prepare('DELETE FROM timetable WHERE id=1').run();
      else db.prepare('INSERT INTO timetable VALUES(1,?) ON CONFLICT(id) DO UPDATE SET rows=excluded.rows').run(JSON.stringify(rows));
    };
    const backupDir = path.join(dir, 'Backups');
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const prepareBackup = () => encode(workspace(read()), readSchool());
    // Publish only after SQLite commits. A failed refresh leaves the prior copy intact.
    const refreshLatest = copy => {
      // A timetable can precede the first workspace save. There is no snapshot to refresh yet.
      if (copy === null) return { backupFailed: false };
      try {
        atomic(path.join(backupDir, 'latest.json'), copy);
        return { backupFailed: false };
      } catch {
        return { backupFailed: true };
      }
    };
    return {
      read,
      readSchool,
      prepareBackup,
      save(raw) {
        const doc = workspace(raw);
        const copy = encode(doc, readSchool());
        write(raw);
        return refreshLatest(copy);
      },
      setSchool(rows) {
        const checked = school(rows);
        const copy = transaction(() => {
          const raw = read();
          const prepared = raw === null ? null : encode(workspace(raw), checked);
          writeSchool(checked);
          return prepared;
        });
        return refreshLatest(copy);
      },
      restore(raw, rows) {
        const checked = school(rows);
        const doc = workspace(raw);
        const restoreId = randomUUID();
        doc.nativeRestoreId = restoreId;
        doc.savedAt = Date.now();
        delete doc.browserRestoreId;
        const next = JSON.stringify(doc);
        const copy = encode(doc, checked);
        transaction(() => {
          const old = read();
          const prior = old
            ? encode(workspace(old), readSchool())
            : JSON.stringify({ format: 'tgol-native-recovery', version: 1, workspaceRaw: null, schoolRows: readSchool() });
          atomic(path.join(backupDir, 'before-restore-' + restoreId + '.json'), prior);
          write(next);
          writeSchool(checked);
        });
        return refreshLatest(copy);
      },
      close() {
        db.close();
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

module.exports = { openStore };
