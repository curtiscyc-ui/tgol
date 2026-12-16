import { createUndoHistory } from './undo-history.js';
import { captureRemoved } from './records.js';
/* ---------- store ---------- */
import { TODAY, diffD, iso, parse, uid } from './utils.js';
import { PCOLORS, TEAMS_SEED } from './constants.js';
import { seed } from '../data/seed.js';

export const STORE_KEY = 'gr8r.v2';
export const DEFAULT_PREFS = {
  theme: 'glass',
  typeface: 'default',
  accent: 'indigo',
  side: 'comfortable',
  density: 'comfortable',
  weekStart: 1,
  dateFmt: 'MMM d',
  lang: 'English (US)',
  tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  motion: 'system',
  home: 'home',
  homeLayout: 'dashboard',
  openTasks: 'drawer',
  name: 'Me',
  title: '',
};
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isId = value => typeof value === 'string' && value.length > 0;
const isView = view =>
  isRecord(view) &&
  (view.filters == null || (Array.isArray(view.filters) && view.filters.every(f => isRecord(f) && (f.f !== 'status' || f.v == null || Array.isArray(f.v)))));

function validData(data, active, legacy = false) {
  if (!isRecord(data) || !isRecord(data.ws) || (!legacy && !isId(data.ws.id)) || typeof data.ws.name !== 'string') return false;
  if (
    active &&
    (!Array.isArray(data.workspaces) || !data.workspaces.length || !data.workspaces.every(w => isRecord(w) && isId(w.id) && typeof w.name === 'string'))
  )
    return false;
  for (const key of ['tasks', 'projects', 'members', 'projOrder', 'comments', 'events', 'files', 'activity', 'notifs'])
    if (!Array.isArray(data[key]) || !data[key].every(key === 'projOrder' ? isId : isRecord)) return false;
  return (
    data.tasks.every(t => isId(t.id) && Array.isArray(t.deps) && Array.isArray(t.subtasks)) &&
    data.projects.every(p => isId(p.id)) &&
    (data.savedViews == null || (Array.isArray(data.savedViews) && data.savedViews.every(isView)))
  );
}

function decodeWorkspace(raw) {
  try {
    const doc = JSON.parse(raw);
    if (!isRecord(doc)) return { doc: null, future: false };
    const version = doc.workspaceVersion ?? 0;
    if (Number.isInteger(version) && version > 1) return { doc: null, future: true };
    if (
      (version !== 0 && version !== 1) ||
      !validData(doc.data, true, version === 0) ||
      (doc.prefs != null && !isRecord(doc.prefs)) ||
      (doc.views != null && (!isRecord(doc.views) || !Object.values(doc.views).every(isView))) ||
      (doc.inactive != null &&
        (!isRecord(doc.inactive) ||
          !Object.values(doc.inactive).every(
            entry =>
              isRecord(entry) &&
              validData(entry.data, false) &&
              (entry.prefs == null || isRecord(entry.prefs)) &&
              (entry.views == null || (isRecord(entry.views) && Object.values(entry.views).every(isView))),
          )))
    )
      return { doc: null, future: false };
    return { doc, future: false };
  } catch {
    return { doc: null, future: false };
  }
}

function migrateWorkspace(doc) {
  for (const entry of [doc, ...Object.values(doc.inactive || {})]) {
    for (const t of entry.data.tasks) {
      if (t.status === 'review') t.status = 'progress';
      if (t.prevStatus === 'review') t.prevStatus = 'progress';
    }
    for (const view of [...Object.values(entry.views || {}), ...(entry.data.savedViews || [])])
      for (const f of view.filters || []) if (f.f === 'status' && f.v?.includes('review')) f.v = [...new Set(f.v.map(x => (x === 'review' ? 'progress' : x)))];
  }
  return doc;
}

// A broken copy must not prevent reading the other copy, or become a reason to overwrite
// existing data with the demo workspace. For equal timestamps the native copy wins.
export function chooseWorkspace(nativeRaw, cacheRaw, cacheUnavailable = false) {
  const primary = decodeWorkspace(nativeRaw);
  const cache = decodeWorkspace(cacheRaw);
  const time = doc => (Number.isFinite(doc.savedAt) ? doc.savedAt : 0);
  const nativeMarker = primary.doc?.nativeRestoreId;
  const restoredNative = typeof nativeMarker === 'string' && nativeMarker && cache.doc?.nativeRestoreId !== nativeMarker;
  const selected = restoredNative ? primary.doc : !primary.doc || (cache.doc && time(cache.doc) > time(primary.doc)) ? cache.doc : primary.doc;
  const blocked = primary.future || (!restoredNative && cache.future) || (!selected && (nativeRaw != null || cacheRaw != null || cacheUnavailable));
  return { doc: selected ? migrateWorkspace(selected) : null, blocked };
}

function readWorkspace() {
  let raw = null;
  let unavailable = false;
  try {
    raw = localStorage.getItem(STORE_KEY);
  } catch {
    unavailable = !window.__desktop;
  }
  return chooseWorkspace(window.__initial, raw, unavailable);
}
export function load() {
  return readWorkspace().doc;
}
const bootWorkspace = readWorkspace();
export const storageWritesBlocked = bootWorkspace.blocked;
export const saved = bootWorkspace.doc;
export const S = {
  data: saved?.data || seed(),
  prefs: Object.assign({}, DEFAULT_PREFS, saved?.prefs || {}),
  views: saved?.views || {},
  ui: {
    fx: {},
    auth: null,
    authStep: 'login',
    onb: 0,
    onbData: { use: 'product', team: 'kanban', size: '2-10', ws: '', proj: 'Website Launch', tmpl: 'web', invites: '' },
    route: 'home',
    params: {},
    history: [],
    collapsed: !!saved?.collapsed,
    mnav: false,
    expanded: { p1: true },
    drawer: null,
    drawerFull: false,
    drawerTab: 'comments',
    modals: [],
    pop: null,
    palette: null,
    loading: false,
    offline: false,
    sel: new Set(),
    composer: null,
    editCell: null,
    openTasks: {},
    collapsedGroups: {},
    calDate: iso(TODAY),
    calMode: 'week',
    tlZoom: 'week',
    tlGroup: 'status',
    fileView: 'grid',
    projView: 'grid',
    homeTab: 'upcoming',
    inboxCat: 'all',
    inboxUnread: false,
    inboxSel: null,
    notifFilter: 'all',
    settings: 'appearance',
    searchQ: '',
    searchCat: 'all',
    myView: 'list',
    membersTab: 'members',
    collapsedCols: {},
    errors: {},
    drafts: {},
  },
};

// Keep inactive workspaces outside the active data, including undo snapshots.
const inactive = new Map(Object.entries(saved?.inactive || {}));
const baseUI = structuredClone(S.ui);
const primary = S.data.workspaces[0];
if (!saved?.workspaceVersion) {
  // The original app switched only the display name. The first workspace owns the legacy content.
  S.data.ws = S.data.ws.name === primary.name ? { ...primary, ...S.data.ws, id: primary.id } : { ...primary };
}
const sharedKeys = ['theme', 'accent', 'motion', 'density', 'side', 'name', 'title', 'dateFmt', 'lang', 'tz', 'weekStart', 'noArt'];
function workspacePrefs() {
  return Object.fromEntries(sharedKeys.filter(k => Object.hasOwn(S.prefs, k)).map(k => [k, S.prefs[k]]));
}
function syncDirectory() {
  const w = S.data.workspaces.find(x => x.id === S.data.ws.id);
  if (w) Object.assign(w, S.data.ws);
}
export function newWorkspace(name, url) {
  if (isSharedProjection()) return false;
  const ws = {
    id: uid('w'),
    name,
    url: url || name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'workspace',
    c: ['#2F2E2A', '#5A67D8', '#23918A', '#C54B78'][S.data.workspaces.length % 4],
    plan: 'Local',
  };
  S.data.workspaces.push(ws);
  switchWorkspace(ws.id);
}
export function switchWorkspace(id, mode = 'switch') {
  if (isSharedProjection()) return false;
  syncDirectory();
  const current = S.data.ws.id;
  let directory = S.data.workspaces;
  if (mode === 'delete') directory = directory.filter(w => w.id !== current);
  const target = directory.find(w => w.id === id);
  if (!target || (mode === 'switch' && id === current)) return false;
  const shared = workspacePrefs();
  if (mode === 'switch') {
    const data = { ...S.data };
    delete data.workspaces;
    inactive.set(current, { data, views: S.views, prefs: S.prefs, collapsed: S.ui.collapsed });
  }
  const entry = inactive.get(id);
  inactive.delete(id);
  const data = entry?.data || seed();
  if (!entry) {
    data.projects = [];
    data.projOrder = [];
    const self = S.data.members.find(m => m.id === S.data.me);
    if (self) {
      data.me = self.id;
      data.members = [{ ...self, team: '', role: 'Owner' }];
    }
  }
  data.ws = { ...target };
  data.workspaces = directory;
  S.data = data;
  S.views = entry?.views || {};
  S.prefs = { ...DEFAULT_PREFS, ...entry?.prefs, ...shared };
  for (const key of Object.keys(S.ui)) delete S.ui[key];
  Object.assign(S.ui, structuredClone(baseUI), { collapsed: !!entry?.collapsed, expanded: {}, modalOpeners: [] });
  document.querySelectorAll('dialog.studio,#toasts .toast').forEach(el => el.remove());
  window.grUI?.resetMemory();
  history.clear();
  baseline = JSON.stringify(S.data);
  save();
  return true;
}

const history = createUndoHistory();
let baseline = JSON.stringify(S.data),
  restoring = false,
  pending = 0;
const recoveryMessage = 'Save blocked: recover existing workspace data first';
export let savedState = storageWritesBlocked ? recoveryMessage : 'Saved';
function indicate(text) {
  savedState = text;
  document.querySelectorAll('[data-saved]').forEach(el => {
    el.textContent = text;
    el.classList.toggle('bad', text.includes('failed') || text.includes('blocked') || storageWritesBlocked);
  });
}
(window.tgolDesktop ?? window.chrome?.webview)?.addEventListener('message', ({ data }) => {
  if (isSharedProjection() || storageWritesBlocked || !['stored', 'failed'].includes(data?.type)) return;
  pending = Math.max(0, pending - 1);
  if (!pending) {
    if (data.type === 'failed') indicate('Save failed — retry');
    else indicate(data.backupFailed ? 'Saved · backup failed' : 'Saved');
  }
});
let restoreInProgress = false;
let sharedProjection = null;
export const isSharedProjection = () => !!sharedProjection;

function swapUI(values) {
  // Personal enhancements retain the original UI object reference.
  for (const key of Object.keys(S.ui)) delete S.ui[key];
  Object.assign(S.ui, values);
}

export function beginSharedProjection(data, onSave) {
  if (sharedProjection || restoreInProgress || storageWritesBlocked || pending) return false;
  sharedProjection = { data: S.data, prefs: S.prefs, views: S.views, ui: { ...S.ui }, savedState, onSave };
  S.data = data;
  S.prefs = { ...DEFAULT_PREFS, ...workspacePrefs(), name: '', title: '', noArt: true };
  S.views = {};
  swapUI(structuredClone(baseUI));
  document.querySelectorAll('dialog.studio,#toasts .toast').forEach(el => el.remove());
  window.grUI?.resetMemory();
  savedState = 'Shared project';
  return true;
}

export function setSharedProjectionData(data) {
  if (sharedProjection) S.data = data;
}

export function endSharedProjection() {
  if (!sharedProjection) return false;
  const previous = sharedProjection;
  sharedProjection = null;
  S.data = previous.data;
  S.prefs = previous.prefs;
  S.views = previous.views;
  swapUI(previous.ui);
  document.querySelectorAll('dialog.studio,#toasts .toast').forEach(el => el.remove());
  window.grUI?.resetMemory();
  savedState = previous.savedState;
  return true;
}
export const nativeSavePending = () => pending > 0;
export const localWorkspaceRestorePending = () => restoreInProgress;
export function setRestoreInProgress(active) {
  restoreInProgress = active;
}
function snapshotMetadata() {
  return {
    workspaceVersion: 1,
    inactive: Object.fromEntries(inactive),
    prefs: S.prefs,
    views: S.views,
    collapsed: S.ui.collapsed,
    savedAt: Date.now(),
    ...(saved?.nativeRestoreId ? { nativeRestoreId: saved.nativeRestoreId } : {}),
    ...(saved?.browserRestoreId ? { browserRestoreId: saved.browserRestoreId } : {}),
  };
}

export function snapshotWorkspace() {
  if (isSharedProjection()) throw new Error('Leave the shared project before creating a local backup.');
  return { ...snapshotMetadata(), data: S.data };
}

function serializeWorkspace(dataJson) {
  // The undo snapshot already holds exactly the serialized active workspace.
  // Only the remaining fields need encoding before assembling the same JSON envelope.
  return '{"data":' + dataJson + ',' + JSON.stringify(snapshotMetadata()).slice(1);
}

export function save() {
  if (sharedProjection) return sharedProjection.onSave();
  if (restoreInProgress) {
    indicate('Save blocked: finish restoring workspace');
    return;
  }
  if (!window.__desktop) {
    try {
      const previous = localStorage.getItem(STORE_KEY);
      const marker = previous?.includes('"browserRestoreId":') ? JSON.parse(previous)?.browserRestoreId : null;
      if (marker && marker !== saved?.browserRestoreId) {
        indicate('Save blocked: reload to open the restored workspace');
        return;
      }
    } catch {
      /* Normal storage errors are handled below. */
    }
  }
  if (storageWritesBlocked) {
    indicate(recoveryMessage);
    return;
  }
  syncDirectory();
  let next = JSON.stringify(S.data);
  if (!restoring && next !== baseline) {
    const prev = JSON.parse(baseline);
    const binLength = S.data.bin?.length || 0;
    captureRemoved(prev, S.data);
    // captureRemoved only changes active data when it appends recycle-bin entries.
    if ((S.data.bin?.length || 0) !== binLength) next = JSON.stringify(S.data);
    history.record(baseline);
  }
  baseline = next;
  const raw = serializeWorkspace(next);
  try {
    localStorage.setItem(STORE_KEY, raw);
    indicate('Saved');
  } catch {
    indicate('Save failed · retry');
  }
  if (window.__desktop) {
    try {
      pending++;
      indicate('Saving…');
      const desktopHost = window.tgolDesktop ?? window.chrome?.webview;
      if (!desktopHost) throw new Error('Desktop bridge unavailable');
      desktopHost.postMessage('save:' + raw);
    } catch {
      pending--;
      indicate('Save failed · retry');
    }
  }
}
export function travel(redo) {
  if (isSharedProjection()) return false;
  const snapshot = history.travel(redo, () => JSON.stringify(S.data));
  if (snapshot === null) return false;
  S.data = JSON.parse(snapshot);
  S.ui.pop = null;
  S.ui.drawer = null;
  S.ui.composer = null;
  S.ui.sel.clear();
  S.ui.modals = [];
  S.ui.subOpen = null;
  if (S.ui.route === 'project' && !S.data.projects.some(p => p.id === S.ui.params.id)) S.ui.route = 'projects';
  restoring = true;
  try {
    save();
  } finally {
    restoring = false;
  }
  return true;
}
/* ---------- lookups ---------- */
export const D = () => S.data;
export const me = () => D().members.find(m => m.id === D().me);
export const mem = id => D().members.find(m => m.id === id);
export const proj = id => D().projects.find(p => p.id === id);
export const task = id => D().tasks.find(t => t.id === id);
export const pColor = p => PCOLORS[p?.color] || (/^#[a-f0-9]{6}$/i.test(p?.color) ? p.color : PCOLORS.slate);
export const visibleProjects = () =>
  D()
    .projOrder.map(proj)
    .filter(Boolean)
    .filter(p => !p.archived);
export const canSee = p => !p.private || p.members.includes(D().me);
export const tasksOf = pid => D().tasks.filter(t => t.project === pid && !t.archived);
export const allTasks = () => D().tasks.filter(t => !t.archived && canSee(proj(t.project)));
export const isOver = t => t.due && t.status !== 'done' && diffD(parse(t.due), TODAY) < 0;
export const commentsOf = tid => D().comments.filter(c => c.task === tid);
export function progressOf(pid) {
  const ts = tasksOf(pid);
  if (!ts.length) return 0;
  return Math.round((ts.filter(t => t.status === 'done').length / ts.length) * 100);
}
export function taskProg(t) {
  if (t.status === 'done') return 100;
  if (t.subtasks.length) return Math.round((t.subtasks.filter(s => s.done).length / t.subtasks.length) * 100);
  return { backlog: 0, todo: 5, progress: 45 }[t.status] || 0;
}

/* ---------- activity + notification helpers ---------- */
export function logAct(verb, t, extra = '') {
  D().activity.unshift({ id: uid('a'), by: D().me, verb, task: t?.id || null, project: t?.project || null, at: Date.now(), extra });
  if (t) t.updated = Date.now();
}

/* ---------- teams (workspace data, seeded on first use) ---------- */
export const NO_TEAM = { id: '', name: 'No team', icon: 'users', c: '#8A867E', desc: '' };
export function teamsList() {
  const d = D();
  if (!d.teams) d.teams = TEAMS_SEED.map(t => ({ ...t }));
  return d.teams;
}
export function team(id) {
  return teamsList().find(t => t.id === id) || null;
}
export const TM = new Proxy({}, { get: (_, k) => team(k) || NO_TEAM });
