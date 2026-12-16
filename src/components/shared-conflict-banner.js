import { esc } from '../core/utils.js';
import { sharedWorkspace } from '../core/shared-workspace.js';

export function sharedConflictBanner() {
  if (!sharedWorkspace.active || sharedWorkspace.status !== 'conflict') return '';
  return (
    '<div class="alert danger" style="margin-bottom:12px"><span role="status">' +
    esc(sharedWorkspace.detail) +
    '</span><button type="button" class="btn btn-secondary btn-sm" data-shared-act="reload">Review server version</button></div>'
  );
}
