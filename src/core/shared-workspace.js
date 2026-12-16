import { D, S, beginSharedProjection, endSharedProjection, setSharedProjectionData } from './store.js';
import { extractSharedProject, projectSharedSnapshot } from './shared-project-data.js';
import { goShared as go, renderShared as render } from './shared-navigation.js';
import { rebaseSharedTasks } from './shared-rebase.js';
import { SHARING_ENABLED } from './shared-feature.js';

let current;
let generation = 0;
let timer;
let status = 'local';
let detail = '';
let accessNotice = null;
// Only the shared projection is held here, in this window, with no token and no local-store writes.
let pendingRecovery = null;
const listeners = new Set();
const editableRoles = new Set(['owner', 'editor']);
const tabs = new Set(['overview', 'board', 'list', 'table', 'calendar', 'timeline']);

export const sharedWorkspace = Object.freeze({
  get active() {
    return !!current;
  },
  get status() {
    return status;
  },
  get detail() {
    return detail;
  },
  get accessNotice() {
    return accessNotice;
  },
  get recoveryPending() {
    return !!pendingRecovery;
  },
  get conflict() {
    return current?.review ?? null;
  },
  get role() {
    return current?.role ?? null;
  },
  get projectId() {
    return current?.projectId ?? null;
  },
  get remoteId() {
    return current?.id ?? null;
  },
  get members() {
    return current?.members ?? [];
  },
  get version() {
    return current?.version ?? null;
  },
  get dirty() {
    return !!current?.dirty;
  },
  get editable() {
    return editableRoles.has(current?.role) && ['synced', 'saving', 'error'].includes(status);
  },
});

export function subscribeSharedWorkspace(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify(next, message = '', force = false) {
  const changed = next !== status || message !== detail;
  status = next;
  detail = message;
  if (changed || force) for (const fn of [...listeners]) fn(sharedWorkspace);
}

export function dismissSharedAccessNotice() {
  accessNotice = null;
  render();
}

function recoveryMatches(api) {
  return !!pendingRecovery && api?.base === pendingRecovery.base && api?.user?.id === pendingRecovery.userId;
}

export function forgetSharedRecovery() {
  if (!pendingRecovery) return false;
  pendingRecovery = null;
  if (status === 'loading' && !current) {
    ++generation;
    notify('local');
  } else notify(status, detail, true);
  return true;
}

export function keepSharedRecoveryFor(api) {
  if (!pendingRecovery || recoveryMatches(api)) return true;
  forgetSharedRecovery();
  return false;
}

function normalizeResponse(response, memberId) {
  if (
    !response ||
    !Number.isSafeInteger(response.version) ||
    response.version < 0 ||
    !Array.isArray(response.members) ||
    !['owner', 'editor', 'viewer'].includes(response.role)
  )
    throw new Error('Unexpected shared project response');
  const data = projectSharedSnapshot(null, response.snapshot, response.members, memberId);
  if (!data?.projects?.[0]?.id) throw new Error('Shared project has no visible project');
  return {
    data,
    version: response.version,
    role: response.role,
    members: response.members,
    rosterTag: typeof response.rosterTag === 'string' ? response.rosterTag : null,
  };
}

function isCurrent(s) {
  return current === s && s.generation === generation;
}

function exitSurface() {
  S.ui.drawer = null;
  S.ui.pop = null;
  S.ui.palette = null;
  S.ui.modals = [];
  S.ui.modalOpeners = [];
  S.ui.composer = null;
  S.ui.editCell = null;
  S.ui.subOpen = null;
  S.ui.sel?.clear();
}

function apply(s, incoming, redraw = true) {
  Object.assign(s, {
    version: incoming.version,
    role: incoming.role,
    members: incoming.members,
    rosterTag: incoming.rosterTag,
    clean: structuredClone(incoming.data),
  });
  s.projectId = incoming.data.projects[0].id;
  s.intent = snapshotKey(s, s.clean);
  s.review = null;
  s.deferredRender = !redraw && isEditing();
  setSharedProjectionData(incoming.data);
  if (redraw) {
    if (S.ui.drawer && !D().tasks.some(t => t.id === S.ui.drawer)) exitSurface();
    render();
  }
}

function rosterDiffers(visible, next) {
  return visible.length !== next.length || visible.some((m, i) => ['id', 'name', 'role'].some(k => m[k] !== next[i]?.[k]));
}

function refreshProjectedRoster(s, incoming) {
  const projection = D();
  if (!rosterDiffers(projection.members, incoming.data.members)) return;
  const nextProject = incoming.data.projects[0];
  projection.members = incoming.data.members;
  const project = projection.projects.find(p => p.id === s.projectId);
  Object.assign(project, { members: nextProject.members, lead: nextProject.lead });
  // Do not interrupt an editor or replace pending task changes just to update its roster.
  if (isEditing()) s.deferredRender = true;
  else render();
}

function isEditing() {
  return (
    S.ui.modals.length > 0 ||
    !!(S.ui.editCell || S.ui.composer || S.ui.pop || S.ui.palette) ||
    !!document.activeElement?.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')
  );
}

function later(s) {
  clearTimeout(timer);
  if (isCurrent(s))
    timer = setTimeout(
      () => {
        void poll(s);
      },
      globalThis.document?.hidden ? 4000 : 1000,
    );
}

function code(error) {
  return Number(error?.status ?? error?.statusCode ?? error?.response?.status);
}

function failed(s, error, localInvalid = false) {
  if (!isCurrent(s)) return;
  const c = code(error);
  if (c === 401 || c === 403 || c === 404) {
    // Expiry is not proof of revocation, but never leave the shared projection visible.
    // A confirmed denial (403/404) does not retain any pending work.
    clearTimeout(timer);
    ++generation;
    const expired = c === 401;
    pendingRecovery =
      expired && s.dirty && typeof s.api.base === 'string' && s.api.base && s.api.user?.id === s.userId
        ? {
            base: s.api.base,
            userId: s.userId,
            id: s.id,
            projectId: s.projectId,
            version: s.version,
            role: s.role,
            members: s.members,
            clean: s.clean,
            draft: structuredClone(D()),
            intent: s.intent,
          }
        : null;
    accessNotice = {
      projectId: s.id,
      message: expired ? 'Your sharing session ended. Sign in again to check access.' : 'You no longer have access to this shared project.',
      unconfirmed: s.dirty || s.inFlight,
      reauthenticate: expired,
    };
    current = undefined;
    endSharedProjection();
    render();
    notify(expired ? 'session-expired' : 'forbidden', accessNotice.message, true);
    return;
  }
  if (c === 409 || c === 412) notify('conflict', 'Someone else saved first. Your changes were not sent. Reload to discard this unsaved version.');
  else if (c === 413) notify('error', 'This project is too large for one sync. Shorten or remove content, or copy your draft before discarding it.');
  else if (localInvalid || (c >= 400 && c < 500)) notify('error', 'This change was not saved. Correct it, copy the draft, or review the server version.');
  else
    notify(
      'offline',
      s.dirty ? 'Server unreachable. Your edits are in this tab only. Retry to send them.' : 'Server unreachable. Showing the last version received.',
    );
}

async function poll(s) {
  if (!isCurrent(s)) return;
  if (s.inFlight || s.polling) {
    later(s);
    return;
  }
  if (s.deferredRender && !isEditing()) {
    s.deferredRender = false;
    render();
  }
  s.polling = true;
  try {
    const known = !s.dirty && s.rosterTag ? { version: s.version, roster: s.rosterTag } : undefined;
    const response = await s.api.getProject(s.id, known);
    if (!isCurrent(s)) return;
    if (known && response === null) {
      // The response only confirms the revision requested before a possible local edit.
      if (!s.inFlight && !s.dirty && s.version === known.version && s.rosterTag === known.roster && status === 'offline') notify('synced');
      return;
    }
    // A PUT that began while a GET was in flight takes precedence.
    if (s.inFlight) return;
    const incoming = normalizeResponse(response, s.userId);
    if (incoming.version < s.version) return;
    if (s.dirty) {
      if (s.intent && snapshotKey(s, incoming.data) === s.intent) {
        s.dirty = false;
        apply(s, incoming, !isEditing());
        notify('synced');
      } else if (!editableRoles.has(incoming.role)) {
        s.role = incoming.role;
        s.members = incoming.members;
        notify('conflict', 'Your role changed to view-only. Unsaved edits were not sent.');
      } else if (incoming.version !== s.version && status !== 'conflict') {
        let result;
        try {
          result = inspectOverlap(s, incoming);
        } catch {
          result = { kind: 'structural' };
        }
        showMergeConflict(s, result.kind === 'merged' ? { kind: 'advanced' } : result, incoming);
      }
      return;
    }
    if ((incoming.version !== s.version || rosterDiffers(D().members, incoming.data.members)) && !isEditing()) {
      apply(s, incoming);
      notify('synced', '', true);
    } else {
      const changedRole = s.role !== incoming.role;
      s.role = incoming.role;
      s.members = incoming.members;
      // Keeping the old version ensures an overlapping edit cannot overwrite the newer snapshot.
      if (incoming.version !== s.version) notify('synced', 'Newer changes are available. Finish editing to refresh.', changedRole);
      else notify('synced', '', changedRole);
    }
  } catch (error) {
    // Transport noise must not erase already-known conflict.
    if (status !== 'conflict' || [401, 403, 404].includes(code(error))) failed(s, error);
  } finally {
    s.polling = false;
    later(s);
  }
}

function sameMembership(s, incoming) {
  const roles = people => JSON.stringify(people.map(({ id, name, role }) => [id, name, role]));
  return editableRoles.has(incoming.role) && incoming.role === s.role && roles(s.members) === roles(incoming.members);
}

function inspectOverlap(s, incoming, local = localSnapshot(s)) {
  if (!sameMembership(s, incoming)) return { kind: 'membership' };
  return rebaseSharedTasks(localSnapshot(s, s.clean), local, localSnapshot(s, incoming.data));
}

function reviewLatestChanges(s, incoming, fallbackKind) {
  let result;
  try {
    result = !sameMembership(s, incoming) ? { kind: 'membership' } : inspectOverlap(s, incoming);
  } catch {
    result = { kind: 'structural' };
  }
  showMergeConflict(s, result.kind === 'merged' ? { kind: fallbackKind } : result, incoming);
}

function showMergeConflict(s, result, incoming) {
  s.review = { kind: result.kind, version: incoming.version, overlaps: result.overlaps?.slice(0, 8) ?? [], total: result.overlaps?.length ?? 0 };
  const reason =
    result.kind === 'overlap'
      ? 'You and a teammate edited the same task.'
      : result.kind === 'membership'
        ? 'Project access changed while you were editing.'
        : result.kind === 'advanced'
          ? 'The project changed again while the app was trying to combine edits.'
          : result.kind === 'reauthenticated'
            ? 'A teammate saved while your session was disconnected.'
            : 'One of the edits changed project structure, such as adding, deleting, moving or linking a task.';
  notify('conflict', reason + ' Your draft is still here. Review the server version before reapplying it.');
}

async function reconcilePut(s) {
  notify('reconciling', 'Checking whether these were edits to different tasks.');
  let incoming;
  try {
    incoming = normalizeResponse(await s.api.getProject(s.id), s.userId);
    if (!isCurrent(s)) return false;
    const local = localSnapshot(s);
    const result = inspectOverlap(s, incoming, local);
    if (incoming.version <= s.version || result.kind !== 'merged') {
      showMergeConflict(s, incoming.version <= s.version ? { kind: 'advanced' } : result, incoming);
      return false;
    }
    const intendedKey = JSON.stringify(local);
    const serverKey = snapshotKey(s, incoming.data);
    const saved =
      JSON.stringify(result.snapshot) === serverKey
        ? incoming
        : normalizeResponse(await s.api.putProject(s.id, { version: incoming.version, snapshot: result.snapshot }), s.userId);
    if (!isCurrent(s)) return false;
    if (snapshotKey(s) !== intendedKey) {
      showMergeConflict(s, { kind: 'advanced' }, saved);
      return false;
    }
    s.dirty = false;
    apply(s, saved, !isEditing());
    notify('synced', 'Kept your changes and the edits to other tasks.');
    return true;
  } catch (error) {
    if (!isCurrent(s)) return false;
    if (incoming && [409, 412].includes(code(error))) showMergeConflict(s, { kind: 'advanced' }, incoming);
    else failed(s, error);
    return false;
  }
}

function localSnapshot(s, data = D()) {
  const identities = new Map(s.members.map(m => [m.id, m.id]));
  return extractSharedProject(data, s.projectId, identities, { includeUnusedLabels: true }).snapshot;
}

async function flush(s) {
  if (!isCurrent(s) || s.inFlight || !s.dirty || !editableRoles.has(s.role) || ['conflict', 'error'].includes(status)) return false;
  const seq = s.seq;
  let snapshot;
  try {
    snapshot = localSnapshot(s);
  } catch (error) {
    failed(s, error, true);
    return false;
  }
  s.inFlight = true;
  notify('saving');
  try {
    const response = await s.api.putProject(s.id, { version: s.version, snapshot });
    if (!isCurrent(s)) return false;
    const incoming = normalizeResponse(response, s.userId);
    s.version = incoming.version;
    s.rosterTag = incoming.rosterTag;
    s.clean = structuredClone(incoming.data);
    s.role = incoming.role;
    s.members = incoming.members;
    const acknowledged = snapshotKey(s, s.clean);
    s.dirty = s.seq !== seq && s.intent !== acknowledged;
    if (!s.dirty && s.intent !== acknowledged) apply(s, incoming, !isEditing());
    else refreshProjectedRoster(s, incoming);
    if (!s.dirty) notify('synced');
    return true;
  } catch (error) {
    if ([409, 412].includes(code(error)) && isCurrent(s)) return await reconcilePut(s);
    failed(s, error);
    return false;
  } finally {
    s.inFlight = false;
    if (isCurrent(s) && s.dirty && s.seq !== seq && status === 'saving') void flush(s);
    later(s);
  }
}

function snapshotKey(s, data = D()) {
  return JSON.stringify(localSnapshot(s, data));
}

export function unsavedSharedText() {
  const s = current;
  if (!s?.dirty) return '';
  const data = D();
  try {
    return JSON.stringify(localSnapshot(s), null, 2);
  } catch {
    // Invalid draft: only the shared projection, never the personal workspace or credentials.
    return JSON.stringify({ project: data.projects[0], tasks: data.tasks, comments: data.comments, labels: data.customLabels, events: data.events }, null, 2);
  }
}

function stored(s) {
  if (!isCurrent(s)) return;
  let intended;
  try {
    intended = snapshotKey(s);
    if (intended === s.intent) return;
  } catch {
    // Mark an invalid edit dirty so it can be recovered or corrected.
  }
  if (!sharedWorkspace.editable) {
    // Defense in depth for a mutation path that did not pass through a UI guard.
    if (!s.dirty) {
      setSharedProjectionData(structuredClone(s.clean));
      exitSurface();
      render();
    }
    return;
  }
  s.intent = intended;
  s.dirty = true;
  s.seq++;
  if (status === 'error') notify('saving');
  void flush(s);
}

export function attachSharedProject(api, id, userId = api?.user?.id) {
  if (pendingRecovery) {
    if (id === pendingRecovery.id && userId === pendingRecovery.userId && recoveryMatches(api)) return resumeSharedProject(api);
    return false;
  }
  return openSharedProject(api, id, userId);
}

export function resumeSharedProject(api) {
  if (!recoveryMatches(api)) return false;
  const recovery = pendingRecovery;
  return openSharedProject(api, recovery.id, recovery.userId, recovery);
}

async function openSharedProject(api, id, userId, recovery = null) {
  if (current || status === 'loading' || !userId || !id) return false;
  const epoch = ++generation;
  notify('loading');
  try {
    const response = await api.getProject(id);
    if (epoch !== generation) return false;
    if (recovery && (pendingRecovery !== recovery || !recoveryMatches(api))) return false;
    // A fresh, authenticated GET must confirm both the remote ID and live edit membership.
    if (
      recovery &&
      (response?.id !== id ||
        response?.snapshot?.project?.id !== recovery.projectId ||
        !editableRoles.has(response.role) ||
        !Array.isArray(response.members) ||
        !response.members.some(member => member.id === userId && member.role === response.role))
    ) {
      throw Object.assign(new Error('Project access could not be verified.'), { status: 403 });
    }
    const incoming = normalizeResponse(response, userId);
    const s = {
      id,
      api,
      userId,
      generation: epoch,
      dirty: false,
      seq: 0,
      inFlight: false,
      polling: false,
      members: incoming.members,
      projectId: incoming.data.projects[0].id,
    };
    const needsRetry = recovery && (!recovery.intent || snapshotKey(s, incoming.data) !== recovery.intent);
    if (!beginSharedProjection(needsRetry ? recovery.draft : incoming.data, () => stored(s))) {
      notify('error', 'Finish the local workspace save or recovery before opening a shared project.');
      return false;
    }
    current = s;
    accessNotice = null;
    if (!needsRetry) {
      apply(s, incoming, false);
      go('project', { id: s.projectId, tab: 'board' });
      pendingRecovery = null;
      notify('synced', '', true);
    } else {
      Object.assign(s, {
        version: recovery.version,
        role: recovery.role,
        members: recovery.members,
        clean: recovery.clean,
        intent: recovery.intent,
        dirty: true,
      });
      go('project', { id: s.projectId, tab: 'board' });
      pendingRecovery = null;
      if (!sameMembership(s, incoming) || incoming.version !== s.version) reviewLatestChanges(s, incoming, 'reauthenticated');
      else notify('recovered', 'Your edits are back in this window. Retry sync to send them.');
    }
    later(s);
    return true;
  } catch (error) {
    if (epoch !== generation) return false;
    if (current?.generation === epoch) {
      current = undefined;
      endSharedProjection();
      render();
    }
    if (recovery && [401, 403, 404].includes(code(error))) {
      const expired = code(error) === 401;
      if (!expired) pendingRecovery = null;
      accessNotice = {
        projectId: id,
        message: expired ? 'Your sharing session ended. Sign in again to check access.' : 'You no longer have editing access to this shared project.',
        unconfirmed: true,
        reauthenticate: expired,
      };
      notify(expired ? 'session-expired' : 'forbidden', accessNotice.message, true);
    } else
      notify(
        [401, 403, 404].includes(code(error)) ? 'forbidden' : 'error',
        recovery ? 'Could not verify access. Your pending edits are still held in this window.' : 'Could not open this shared project.',
      );
    return false;
  }
}

export function leaveSharedProject({ discard = false } = {}) {
  if (!current) {
    ++generation;
    notify('local');
    return true;
  }
  if (current.inFlight || (current.dirty && !discard)) return false;
  clearTimeout(timer);
  ++generation;
  current = undefined;
  endSharedProjection();
  render();
  notify('local', '', true);
  return true;
}

export async function retrySharedProject({ discard = false } = {}) {
  const s = current;
  if (!s || s.inFlight || s.polling) return false;
  if (s.dirty && !discard) {
    if (!['offline', 'recovered'].includes(status)) return false;
    s.polling = true;
    try {
      // A timed-out write might have committed. Reconcile before sending it again.
      const incoming = normalizeResponse(await s.api.getProject(s.id), s.userId);
      if (!isCurrent(s)) return false;
      if (s.intent && snapshotKey(s, incoming.data) === s.intent) {
        s.dirty = false;
        apply(s, incoming, !isEditing());
        notify('synced');
        return true;
      }
      if (!sameMembership(s, incoming) || incoming.version !== s.version) {
        reviewLatestChanges(s, incoming, 'reauthenticated');
        return false;
      }
    } catch (error) {
      failed(s, error);
      return false;
    } finally {
      s.polling = false;
      later(s);
    }
    return flush(s);
  }
  s.polling = true;
  try {
    const incoming = normalizeResponse(await s.api.getProject(s.id), s.userId);
    if (!isCurrent(s)) return false;
    if (s.dirty) exitSurface();
    s.dirty = false;
    apply(s, incoming);
    notify('synced', '', true);
    return true;
  } catch (error) {
    failed(s, error);
    return false;
  } finally {
    s.polling = false;
    later(s);
  }
}

if (typeof window !== 'undefined' && window.addEventListener) {
  let guardActive = false;
  const warn = event => {
    event.preventDefault();
    event.returnValue = true;
  };
  subscribeSharedWorkspace(() => {
    const needed = sharedWorkspace.dirty || sharedWorkspace.recoveryPending;
    if (needed === guardActive) return;
    guardActive = needed;
    if (needed) window.addEventListener('beforeunload', warn);
    else window.removeEventListener('beforeunload', warn);
    (window.tgolDesktop ?? window.chrome?.webview)?.postMessage(needed ? 'shared:pending' : 'shared:clean');
  });
}

globalThis.document?.addEventListener?.('visibilitychange', () => {
  if (!document.hidden && current && !current.inFlight && !current.polling) {
    clearTimeout(timer);
    void poll(current);
  }
});

export function allowSharedRoute(route, params) {
  if (route === 'shared' && !SHARING_ENABLED) return false;
  return !current || route === 'mytasks' || (route === 'project' && params.id === current.projectId && (!params.tab || tabs.has(params.tab)));
}
