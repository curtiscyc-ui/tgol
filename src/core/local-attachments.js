export const MAX_LOCAL_FILE_BYTES = 256 * 1024;
export const MAX_LOCAL_ATTACHMENTS_BYTES = 2 * 1024 * 1024;
export const MAX_LOCAL_ATTACHMENTS = 32;
export const localAttachmentsEnabled = () => globalThis.window?.__desktop === true && !!(globalThis.window?.tgolDesktop ?? globalThis.window?.chrome?.webview);

export function safeAttachmentName(name) {
  let value = String(name ?? '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/[\p{Cc}\p{Cf}]/gu, '_')
    .slice(0, 160)
    .replace(/^[ .]+|[ .]+$/g, '');
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(value)) value = '_' + value;
  return value || 'attachment.bin';
}

function contentShape(record) {
  const { bytes, contentBase64 } = record ?? {};
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > MAX_LOCAL_FILE_BYTES || typeof contentBase64 !== 'string') return false;
  if (contentBase64.length !== 4 * Math.ceil(bytes / 3)) return false;
  const padding = bytes % 3 === 0 ? 0 : 3 - (bytes % 3);
  const textEnd = contentBase64.length - padding;
  return (padding === 0 || contentBase64.slice(textEnd) === '='.repeat(padding)) && !/[^A-Za-z0-9+/]/.test(contentBase64.slice(0, textEnd));
}
export const hasFileBytes = record => typeof record?.contentBase64 === 'string';

export function decodeLocalFile(record) {
  if (!contentShape(record)) throw new Error('These file contents are no longer readable.');
  const value = atob(record.contentBase64);
  if (value.length !== record.bytes || btoa(value) !== record.contentBase64) throw new Error('These file contents are no longer readable.');
  return Uint8Array.from(value, ch => ch.charCodeAt(0));
}

export function profileAttachmentUsage(workspace) {
  const states = [workspace?.data, ...Object.values(workspace?.inactive ?? {}).map(item => item.data)];
  let bytes = 0;
  let count = 0;
  for (const state of states) {
    const taskGroups = [state?.tasks, ...(Array.isArray(state?.bin) ? state.bin.map(item => item?.tasks) : [])];
    for (const tasks of taskGroups) {
      if (!Array.isArray(tasks)) continue;
      for (const task of tasks) {
        if (!Array.isArray(task?.attachments)) continue;
        for (const attachment of task.attachments) {
          if (!hasFileBytes(attachment)) continue;
          count++;
          bytes += Math.ceil(attachment.contentBase64.length / 4) * 3;
          if (contentShape(attachment)) bytes -= (3 - (attachment.bytes % 3)) % 3;
        }
      }
    }
  }
  return { bytes, count };
}

export async function encodeLocalFile(file) {
  if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_LOCAL_FILE_BYTES) throw new Error('Each attachment must be 256 KiB or smaller.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== file.size) throw new Error('TGOL could not read the selected file.');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { name: safeAttachmentName(file.name), bytes: bytes.length, contentBase64: btoa(binary) };
}
