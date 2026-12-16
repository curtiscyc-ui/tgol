import { nativeSavePending, setRestoreInProgress, snapshotWorkspace, storageWritesBlocked } from '../core/store.js';
import { getBrowserRollback, makePortableBackup, MAX_BACKUP_BYTES, readPortableBackup, restoreBrowser, summarizeBackup } from '../core/portable-backup.js';
import { toast } from '../ui/toast.js';

const host = window.__desktop ? (window.tgolDesktop ?? window.chrome?.webview) : null;
let busy = false;

function nativeRequest(operation, payload) {
  return new Promise((resolve, reject) => {
    const listen = ({ data }) => {
      if (data?.type === 'backup-error' && data.operation === operation) {
        const error = new Error(typeof data.message === 'string' ? data.message : 'TGOL could not complete the backup operation.');
        error.uncertain = operation === 'restore' && data.uncertain === true;
        finish(reject, error);
      } else if (
        (operation === 'export' && ['backup-exported', 'backup-export-cancelled'].includes(data?.type)) ||
        (operation === 'restore' && data?.type === 'backup-restored')
      )
        finish(resolve, data);
    };
    const finish = (cb, value) => {
      if (timer !== null) clearTimeout(timer);
      host.removeEventListener('message', listen);
      cb(value);
    };
    // An export can wait indefinitely for the Windows Save dialog. Do not retry
    // without a completion or cancellation, which could open another dialog.
    const timer =
      operation === 'restore'
        ? setTimeout(() => {
            const error = new Error('Restore outcome is not confirmed. Close and reopen TGOL before trying again.');
            error.uncertain = true;
            finish(reject, error);
          }, 30000)
        : null;
    host.addEventListener('message', listen);
    try {
      host.postMessage(operation === 'export' ? 'backup:export' : 'backup:restore:' + JSON.stringify(payload));
    } catch {
      finish(reject, new Error('TGOL could not contact the desktop storage service.'));
    }
  });
}

function download(portable, prefix = 'tgol-backup') {
  const blob = new Blob([JSON.stringify(portable)], { type: 'application/json' });
  if (blob.size > MAX_BACKUP_BYTES) throw new Error('This backup is too large for portable import. Keep the original workspace files.');
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = prefix + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function exportWorkspace() {
  if (busy) return;
  busy = true;
  try {
    if (storageWritesBlocked) throw new Error('Recover the saved workspace before exporting it.');
    if (window.__desktop && !host) throw new Error('The desktop storage service is unavailable.');
    if (nativeSavePending()) throw new Error('Wait for the current save to finish, then export again.');
    if (host) {
      const result = await nativeRequest('export');
      if (result.type === 'backup-exported') toast('Backup saved.');
    } else {
      download(makePortableBackup(snapshotWorkspace(), null));
    }
  } catch (error) {
    toast(error.message || 'The backup could not be exported.', { kind: 'err' });
  } finally {
    busy = false;
  }
}

function showPreview(portable) {
  const info = summarizeBackup(portable);
  const dialog = document.createElement('dialog');
  dialog.className = 'studio';
  dialog.style.cssText = 'max-width:min(34rem,calc(100vw - 2rem));padding:1.5rem';
  dialog.setAttribute('aria-labelledby', 'backup-preview-title');
  dialog.innerHTML = [
    '<h2 id="backup-preview-title">Review backup before restoring</h2>',
    '<p data-backup-summary></p>',
    '<p>Restoring replaces all current personal workspaces and settings. A rollback copy must be saved first. Shared projects are not changed.</p>',
    '<p data-backup-status role="status" aria-live="polite"></p>',
    '<div style="display:flex;gap:.75rem;flex-wrap:wrap">',
    '<button type="button" class="btn btn-secondary" data-cancel autofocus>Cancel</button>',
    '<button type="button" class="btn btn-danger" data-confirm>Replace current workspace data</button>',
    '</div>',
  ].join('');
  const status = dialog.querySelector('[data-backup-status]');
  const cancel = dialog.querySelector('[data-cancel]');
  const confirm = dialog.querySelector('[data-confirm]');
  const summary = dialog.querySelector('[data-backup-summary]');
  summary.textContent =
    'Active workspace: ' +
    info.workspaceName +
    '. Exported ' +
    new Date(info.exportedAt).toLocaleString() +
    '. Contains ' +
    info.workspaces +
    ' workspaces, ' +
    info.projects +
    ' projects, and ' +
    info.tasks +
    ' tasks.' +
    (info.lessons === null
      ? ' No timetable saved. On desktop, restoring this backup removes the current imported timetable.'
      : ' Timetable: ' + info.lessons + ' lessons.');
  document.body.append(dialog);
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove();
      busy = false;
    },
    { once: true },
  );
  dialog.addEventListener('cancel', event => {
    if (cancel.disabled) event.preventDefault();
  });
  cancel.addEventListener('click', () => dialog.close());
  confirm.addEventListener('click', async () => {
    if (confirm.disabled) return;
    if (nativeSavePending()) {
      status.textContent = 'Wait for the current save to finish first.';
      return;
    }
    cancel.disabled = confirm.disabled = true;
    let committed = false;
    setRestoreInProgress(true);
    status.textContent = 'Saving a rollback copy and restoring…';
    try {
      if (window.__desktop && !host) throw new Error('The desktop storage service is unavailable.');
      if (host) {
        const workspace = { ...portable.workspace };
        delete workspace.browserRestoreId;
        const payload = { workspaceRaw: JSON.stringify(workspace), schoolRows: portable.schoolRows };
        await nativeRequest('restore', payload);
        committed = true;
        status.textContent = 'Restored. Close and reopen TGOL to open the restored workspace.';
      } else {
        restoreBrowser(localStorage, portable, () => crypto.randomUUID());
        committed = true;
        status.textContent = 'Restored. Reload to open the restored workspace.';

        confirm.textContent = 'Reload';
        confirm.replaceWith(confirm.cloneNode(true));
        const reload = dialog.querySelector('[data-confirm]');
        reload.disabled = false;
        reload.addEventListener('click', () => location.reload());
        reload.focus();
      }
    } catch (error) {
      status.textContent = error.message || 'Restore failed. Your workspace was not replaced.';
      if (!committed && !error.uncertain) {
        setRestoreInProgress(false);
        confirm.disabled = false;
      }
      cancel.disabled = false;
    }
  });
  dialog.showModal();
}

function chooseFile() {
  if (busy) return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.hidden = true;
  document.body.append(input);
  input.addEventListener('cancel', () => input.remove(), { once: true });
  input.addEventListener(
    'change',
    async () => {
      const file = input.files[0];
      input.remove();
      if (!file || busy) return;
      busy = true;
      try {
        if (file.size > MAX_BACKUP_BYTES) throw new Error('This backup is too large to import.');
        const portable = readPortableBackup(await file.text());
        if (!window.__desktop && portable.schoolRows?.length) throw new Error('Open the desktop app to restore a backup that includes a timetable.');
        showPreview(portable);
      } catch (error) {
        busy = false;
        toast(error.message || 'This backup could not be read.', { kind: 'err' });
      }
    },
    { once: true },
  );
  input.click();
}

document.addEventListener('click', event => {
  const button = event.target.closest?.('[data-backup-action]');
  if (!button) return;
  if (button.dataset.backupAction === 'export') void exportWorkspace();
  if (button.dataset.backupAction === 'restore') chooseFile();
  if (button.dataset.backupAction === 'rollback') {
    try {
      download(getBrowserRollback(localStorage), 'tgol-previous-workspace');
    } catch (error) {
      toast(error.message, { kind: 'err' });
    }
  }
});

export function backupSettings() {
  return [
    '<div class="sblock"><h2>Portable personal backup</h2>',
    '<p>Includes all personal workspaces, their settings, and any imported desktop timetable. Private desktop task attachments include their file contents. Legacy project file records include details only. Device-only launch history, profile photos, and interface cache stay on this device.</p>',
    '<p><strong>Shared projects are not included.</strong> Shared work is backed up separately by the sharing server operator.</p>',
    '<div style="display:flex;gap:.75rem;flex-wrap:wrap"><button class="btn btn-primary" type="button" data-backup-action="export">Download backup</button>',
    '<button class="btn btn-secondary" type="button" data-backup-action="restore">Preview a backup to restore</button>',
    window.__desktop ? '' : '<button class="btn btn-secondary" type="button" data-backup-action="rollback">Export previous browser workspace</button>',
    '</div><p class="muted">Backup files can contain private tasks, calendar entries, notes, and local attachment contents. Keep them somewhere private.</p></div>',
  ].join('');
}
