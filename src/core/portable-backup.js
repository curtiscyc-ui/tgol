import { chooseWorkspace, STORE_KEY } from './store.js';
import { profileAttachmentUsage } from './local-attachments.js';

export const BACKUP_FORMAT = 'tgol-workspace-backup';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 48 * 1024 * 1024;
export const ROLLBACK_KEY = 'tgol.backup.rollback.v1';

const timePattern = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;
export function validSchoolRows(rows) {
  return (
    rows === null ||
    (Array.isArray(rows) &&
      rows.length <= 100000 &&
      rows.every(
        row =>
          Array.isArray(row) &&
          row.length >= 4 &&
          row.length <= 7 &&
          row.every(value => value == null || Number.isSafeInteger(value) || (typeof value === 'string' && value.length <= 512)) &&
          typeof row[0] === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(row[0]) &&
          typeof row[1] === 'string' &&
          timePattern.test(row[1]) &&
          (row[2] == null || row[2] === '' || (typeof row[2] === 'string' && timePattern.test(row[2]))) &&
          typeof row[3] === 'string' &&
          row[3].trim().length > 0,
      ))
  );
}

export function readPortableBackup(raw) {
  let document;
  try {
    document = JSON.parse(raw);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (document?.format !== BACKUP_FORMAT) throw new Error('This isn’t a portable TGOL backup.');
  if (document.version !== BACKUP_VERSION) throw new Error('This backup format needs a compatible version of TGOL.');
  if (typeof document.exportedAt !== 'string' || !Number.isFinite(Date.parse(document.exportedAt))) throw new Error('The backup has an invalid export date.');
  const { doc, blocked } = chooseWorkspace(JSON.stringify(document.workspace), null);
  if (!doc || blocked) throw new Error('The workspace is incomplete or was saved by a newer TGOL version.');
  if (!validSchoolRows(document.schoolRows)) throw new Error('The backup has an invalid timetable.');
  return { ...document, workspace: doc };
}

export function makePortableBackup(workspace, schoolRows) {
  return readPortableBackup(
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      workspace,
      schoolRows,
    }),
  );
}

export function summarizeBackup({ workspace, exportedAt, schoolRows }) {
  const { data, inactive = {} } = workspace;
  const sections = [data, ...Object.values(inactive).map(entry => entry.data)];
  return {
    exportedAt,
    workspaceName: data.ws.name,
    workspaces: data.workspaces.length,
    projects: sections.reduce((n, state) => n + state.projects.length, 0),
    tasks: sections.reduce((n, state) => n + state.tasks.length, 0),
    lessons: schoolRows?.length ?? null,
  };
}

// Stage the exact previous storage value before replacing the active key. localStorage
// updates a single key atomically; if either write is refused the active data stays put.
export function restoreBrowser(storage, portable, makeId) {
  if (portable.schoolRows?.length || profileAttachmentUsage(portable.workspace).count)
    throw new Error('Open the desktop app to restore a backup that includes a timetable or local files.');
  const prior = storage.getItem(STORE_KEY);
  storage.setItem(ROLLBACK_KEY, JSON.stringify({ workspaceRaw: prior }));
  const { nativeRestoreId: ignoredMarker, ...data } = portable.workspace;
  void ignoredMarker;
  const restored = { ...data, savedAt: Date.now(), browserRestoreId: makeId() };
  storage.setItem(STORE_KEY, JSON.stringify(restored));
}

export function getBrowserRollback(storage) {
  const record = JSON.parse(storage.getItem(ROLLBACK_KEY) || 'null');
  if (!record?.workspaceRaw) throw new Error('There’s no previous browser workspace to export.');
  const { doc, blocked } = chooseWorkspace(record.workspaceRaw, null);
  if (!doc || blocked) throw new Error('The previous copy is unreadable. It is still stored and has not been overwritten.');
  return makePortableBackup(doc, null);
}
