function isDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const bounded = (value, max) => typeof value === 'string' && value.length <= max;
const nonblank = (value, max) => bounded(value, max) && value.trim().length > 0;

export function isRevisionRetry(row) {
  return (
    !!row &&
    typeof row === 'object' &&
    !Array.isArray(row) &&
    nonblank(row.id, 160) &&
    nonblank(row.mistake, 240) &&
    nonblank(row.action, 240) &&
    (row.subject === undefined || bounded(row.subject, 100)) &&
    isDateOnly(row.retryDate) &&
    (row.retriedAt === undefined || row.retriedAt === '' || isDateOnly(row.retriedAt))
  );
}

// Treat optional feature data as opaque for loading/backup, and filter only at the
// UI edge. Bad rows (including ambiguous IDs) remain in the original workspace.
export function readRevisionRetries(data) {
  if (!Array.isArray(data?.revisionRetries)) return [];
  const rows = data.revisionRetries;
  const seen = new Set();
  const duplicates = new Set();
  for (const row of rows) {
    if (typeof row?.id !== 'string') continue;
    if (seen.has(row.id)) duplicates.add(row.id);
    seen.add(row.id);
  }
  return rows.filter(row => isRevisionRetry(row) && !duplicates.has(row.id));
}

export function revisionRetriesWritable(data) {
  return !!data && typeof data === 'object' && !Array.isArray(data) && (!Object.hasOwn(data, 'revisionRetries') || Array.isArray(data.revisionRetries));
}

export function appendRevisionRetry(data, item) {
  if (!revisionRetriesWritable(data) || !isRevisionRetry(item) || data.revisionRetries?.some(row => row?.id === item.id)) return false;
  (data.revisionRetries ??= []).push(item);
  return true;
}
