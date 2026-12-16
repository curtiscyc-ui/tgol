import console from 'node:console';
import process from 'node:process';
import { chmodSync, closeSync, fsyncSync, linkSync, lstatSync, mkdtempSync, openSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { BACKUP_DB_ID, SHARED_DB_ID, markSharedSchema, sharedSchemaKind, withSharedTransaction } from './shared-schema.mjs';
import { validateSharedSnapshot } from '../src/core/shared-project-schema.js';

const sidecars = ['', '-wal', '-shm', '-journal'];
function assertFree(path) {
  for (const suffix of sidecars) {
    try {
      lstatSync(path + suffix);
      throw new Error('Choose a new output path with no database or SQLite sidecar files.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

function checkContent(db, visitor) {
  const rows = db.prepare('PRAGMA quick_check').all();
  if (rows.length !== 1 || rows[0].quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) throw new Error('The SQLite integrity checks failed.');
  let count = 0;
  const getMembers = db.prepare('SELECT user_id,role FROM members WHERE project_id=? ORDER BY user_id');
  for (const row of db.prepare('SELECT id,title,version,snapshot FROM projects ORDER BY id').all()) {
    const members = getMembers.all(row.id);
    const owners = members.filter(m => m.role === 'owner');
    if (owners.length !== 1 || !Number.isSafeInteger(row.version) || row.version < 1) throw new Error('The shared project has an invalid owner or revision.');
    const data = validateSharedSnapshot(
      JSON.parse(row.snapshot),
      members.map(m => m.user_id),
    );
    if (data.project.name !== row.title) throw new Error('A shared project has inconsistent metadata.');
    visitor?.(row, data, owners[0].user_id);
    count++;
  }
  return count;
}

export function recoverSharedDatabase(command, source, output) {
  if (!['backup', 'restore-copy'].includes(command) || !source || !output) throw new Error('Specify backup or restore-copy with --db and --out.');
  const file = realpathSync(source);
  if (!lstatSync(file).isFile()) throw new Error('The input must be a database file.');
  const abs = resolve(output);
  const dest = join(realpathSync(dirname(abs)), basename(abs));
  assertFree(dest);
  const work = mkdtempSync(join(dirname(dest), '.tgol-recovery-'));
  const stage = join(work, 'candidate.sqlite');
  let result, failure, cleanupFailure;
  try {
    const original = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
    try {
      original.exec('PRAGMA trusted_schema = OFF;');
      const kind = sharedSchemaKind(original);
      if (command === 'restore-copy' ? kind !== 'backup' : kind === 'backup')
        throw new Error(command === 'restore-copy' ? 'Restore requires a marked backup made by this tool.' : 'A backup is not a running service database.');
      original.prepare('VACUUM INTO ?').run(stage);
    } finally {
      original.close();
    }
    if (process.platform !== 'win32') chmodSync(stage, 0o600);
    const db = new DatabaseSync(stage, { timeout: 5000 });
    let projects = 0,
      editorsReset = 0,
      sessionsReset = 0,
      invitesReset = 0;
    try {
      db.exec('PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = ON; PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;');
      sharedSchemaKind(db);
      if (command === 'backup') {
        projects = checkContent(db);
        withSharedTransaction(db, () => markSharedSchema(db, BACKUP_DB_ID));
      } else {
        withSharedTransaction(db, () => {
          const update = db.prepare('UPDATE projects SET snapshot=?,version=version+1 WHERE id=?');
          projects = checkContent(db, (row, snapshot, owner) => {
            for (const task of snapshot.tasks) {
              if (task.assignee !== owner) task.assignee = null;
              for (const subtask of task.subtasks) if (subtask.assignee !== owner) subtask.assignee = null;
            }
            for (const comment of snapshot.comments) if (comment.by !== owner) comment.by = null;
            update.run(JSON.stringify(validateSharedSnapshot(snapshot, [owner])), row.id);
          });
          editorsReset = db.prepare("DELETE FROM members WHERE role='editor'").run().changes;
          sessionsReset = db.prepare('DELETE FROM sessions').run().changes;
          invitesReset = db.prepare('DELETE FROM invites').run().changes;
          markSharedSchema(db, SHARED_DB_ID);
        });
        checkContent(db);
      }
    } finally {
      db.close();
    }
    const fd = openSync(stage, 'r+');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    assertFree(dest);
    // Both paths are on the destination filesystem. A hard link publishes a complete
    // file in one step and cannot replace an existing file. No partial copy fallback.
    linkSync(stage, dest);
    result = { projects, editorsReset, sessionsReset, invitesReset };
  } catch (error) {
    failure = error;
  }
  for (const suffix of sidecars) {
    try {
      unlinkSync(stage + suffix);
    } catch (error) {
      if (error.code !== 'ENOENT') cleanupFailure ||= error;
    }
  }
  try {
    rmdirSync(work);
  } catch (error) {
    cleanupFailure ||= error;
  }
  if (cleanupFailure && failure)
    throw new AggregateError([failure, cleanupFailure], 'Recovery failed. Temporary files may remain in the private output folder.');
  if (failure) throw failure;
  if (cleanupFailure) result.cleanupNeeded = true;
  return result;
}

function cli() {
  const [command, ...args] = process.argv.slice(2);
  const params = new Map();
  if (args.length !== 4) throw new Error('Usage: node server/shared-recovery.mjs backup|restore-copy --db INPUT --out NEW.sqlite');
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i],
      value = args[i + 1];
    if (!['--db', '--out'].includes(key) || params.has(key) || !value || value.startsWith('--')) throw new Error('Use exactly one --db and one --out option.');
    params.set(key, value);
  }
  const result = recoverSharedDatabase(command, params.get('--db'), params.get('--out'));
  console.log(
    command === 'backup'
      ? 'Private backup created. Originals were not overwritten.'
      : 'Separate recovery database created. Review and re-invite editors before any cutover.',
  );
  console.log(JSON.stringify(result));
  if (result.cleanupNeeded) console.warn('The output was created, but temporary files may remain in its private parent folder.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    cli();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
