import { esc } from '../core/utils.js';
import { takeWebInvite, validInviteCode, desktopJoinUrl } from '../core/shared-invite-link.js';
import { SHARING_ENABLED, SHARING_SERVICE_ORIGIN } from '../core/shared-feature.js';
import { sharedConflictBanner } from '../components/shared-conflict-banner.js';
import { MAX_SHARED_REQUEST_BYTES, sharedBodyBytes, sharedSizeError } from '../core/shared-request.js';
import { D, S, canSee, proj } from '../core/store.js';
import { extractSharedProject } from '../core/shared-project-data.js';
import {
  attachSharedProject,
  dismissSharedAccessNotice,
  forgetSharedRecovery,
  keepSharedRecoveryFor,
  leaveSharedProject,
  resumeSharedProject,
  retrySharedProject,
  sharedWorkspace,
  subscribeSharedWorkspace,
  unsavedSharedText,
} from '../core/shared-workspace.js';
import { goShared as go, renderShared as render } from '../core/shared-navigation.js';

let client = null;
let projects = [];
let error = '';
let busy = false;
let draft = null;
let retryServer = '';
let invited = null;
const el = (sel, root = document) => root.querySelector(sel);
const action = (name, label, id = '', type = 'secondary') =>
  `<button type="button" class="btn btn-${type} btn-sm" data-shared-act="${name}"${id ? ' data-shared-id="' + esc(id) + '"' : ''}>${esc(label)}</button>`;

export function canShareProject(p) {
  return SHARING_ENABLED && !!p && !p.archived && p.id !== D().schoolCalendarId && p.id !== 'pk0toby' && !p.layoutKind && canSee(p);
}
function serverBase(value) {
  const base = new URL(value.trim() || location.origin);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (
    (base.protocol !== 'https:' && !(loopback && base.protocol === 'http:')) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== '/' ||
    base.hostname === 'gr8r.invalid'
  ) {
    throw new Error('Enter an HTTPS server address, or a localhost HTTP address for testing.');
  }
  return base.origin;
}
function defaultServer() {
  try {
    const value = window.__desktop ? SHARING_SERVICE_ORIGIN : location.origin;
    return value ? serverBase(value) : '';
  } catch {
    return '';
  }
}
const destination = () => (client?.base === defaultServer() ? 'TGOL sharing service' : client?.base || 'your sharing service');

export function makeSharedClient(base) {
  let token = '';
  async function request(path, method = 'GET', body) {
    const encoded = body === undefined ? undefined : JSON.stringify(body);
    if (encoded !== undefined && sharedBodyBytes(encoded) > MAX_SHARED_REQUEST_BYTES) throw sharedSizeError();
    const response = await fetch(base + path, {
      method,
      signal: AbortSignal.timeout(10000),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(encoded !== undefined ? { body: encoded } : {}),
    });
    const value =
      response.status === 204
        ? null
        : await response.json().catch(error => {
            if (error.name === 'SyntaxError') return null;
            throw error;
          });
    if (!response.ok) {
      const problem = new Error(typeof value?.error === 'string' ? value.error : 'Request failed (' + response.status + ').');
      problem.status = response.status;
      throw problem;
    }
    return value;
  }
  const projectPath = id => '/api/projects/' + encodeURIComponent(id);
  return {
    base,
    user: null,
    async signIn(body) {
      const session = await request('/api/session', 'POST', body);
      if (!(session?.token && session?.user?.id)) throw new Error('The server did not return a valid session.');
      token = session.token;
      this.user = session.user;
    },
    async redeemInvite(body) {
      const session = await request('/api/invites/redeem', 'POST', body);
      if (!(session?.token && session?.user?.id && session?.projectId)) throw new Error('The server did not confirm which project you joined.');
      token = session.token;
      this.user = session.user;
      return session.projectId;
    },
    config: () => request('/api/shared-config'),
    async signOut() {
      try {
        await request('/api/session', 'DELETE');
      } finally {
        token = '';
        this.user = null;
      }
    },
    listProjects: () => request('/api/projects'),
    createProject: snapshot => request('/api/projects', 'POST', { snapshot }),
    getProject: (id, known) => request(projectPath(id) + (known ? '?' + new URLSearchParams({ version: known.version, roster: known.roster }) : '')),
    putProject: (id, body) => request(projectPath(id), 'PUT', body),
    createInvite: (id, email, delivery) => request(projectPath(id) + '/invites', 'POST', { email, ...(delivery ? { delivery } : {}) }),
    revokeInvite: (id, invite) => request(projectPath(id) + '/invites', 'DELETE', invite),
    acceptInvite: token => request('/api/invites/accept', 'POST', { token }),
    removeMember: (id, memberId) => request(projectPath(id) + '/members/' + encodeURIComponent(memberId), 'DELETE'),
  };
}

const sharedScopeNote =
  '<p><strong>What stays local:</strong> project files and task attachments, recurring schedules, imported calendar feeds and events, activity history, and personal saved views. Existing tasks from a recurring series can be copied, but the shared copy does not create future repeats.</p>';
const pageMessage = () => `<p class="shared-message" role="status">${esc(error || (busy ? 'Working…' : ''))}</p>`;
function loginFields(advanced) {
  return `<form data-shared-form="login"${advanced ? '' : ' data-invite-login'} class="shared-form" method="post">
    ${
      advanced
        ? `<details${retryServer && retryServer !== defaultServer() ? ' open' : ''}><summary>Advanced: self-hosted server</summary>
      <label for="shared-url">Server URL</label><input id="shared-url" name="server" class="input" type="url"
        placeholder="https://your-server.example" autocomplete="url" value="${esc(retryServer !== defaultServer() ? retryServer : '')}"></details>`
        : ''
    }
    <label for="shared-email">Email</label><input id="shared-email" name="email" class="input" type="email" required autocomplete="username">
    <label for="shared-password">Password</label><input id="shared-password" name="password" class="input" type="password" required autocomplete="current-password">
    <button class="btn btn-primary" type="submit">Sign in${advanced ? '' : ' and join'}</button>
  </form>`;
}

function joinInvitePage() {
  const openInDesktop = window.__desktop ? '' : desktopJoinUrl(invited.base, invited.code);
  return `<div class="page shared-page"><div class="ph"><div><h1>Join shared project</h1><p>Only the account invited to this project can join.</p></div></div>
    <section class="panel shared-panel"><div class="panel-b">
      ${
        client?.user && client.base === invited.base
          ? `<p>Signed in as <strong>${esc(client.user.email || client.user.name)}</strong>.</p>
           <div class="shared-actions">${action('join-link', 'Join project', '', 'primary')}${action('invite-switch', 'Use a different account')}</div>`
          : `<h2>New to TGOL sharing?</h2><p>Create an account for the email address that received this invitation.</p>
           <form data-shared-form="redeem" class="shared-form" method="post">
             <label for="shared-new-name">Name (optional)</label><input id="shared-new-name" name="name" class="input" maxlength="100" autocomplete="name">
             <label for="shared-new-password">New password</label><input id="shared-new-password" name="password" class="input" type="password" required minlength="12" maxlength="256" autocomplete="new-password">
             <button class="btn btn-primary" type="submit">Create account and join</button>
           </form>
           <details${invited.hasAccount ? ' open' : ''}><summary>Already have an account? Sign in</summary>${loginFields(false)}</details>`
      }
      ${openInDesktop ? `<p><a href="${esc(openInDesktop)}">Open in TGOL for Mac</a> · Or continue here in your browser.</p>` : ''}
      ${action('cancel-link', 'Back to Shared Projects')}${pageMessage()}
    </div></section></div>`;
}

export function pageSharedProjects() {
  if (invited && !sharedWorkspace.recoveryPending) return joinInvitePage();
  const list = projects
    .map(
      p => `<li class="shared-project-row">
    <span><strong>${esc(p.title)}</strong><small>${esc(p.role)} · Version ${esc(String(p.version))}</small></span>
    ${action('open', 'Open', p.id)}
    ${p.role === 'owner' ? action('manage', 'Manage sharing', p.id) : ''}
  </li>`,
    )
    .join('');
  return `<div class="page shared-page">
    <div class="ph"><div><h1>Shared Projects</h1><p>Shared projects are separate from your local workspace.</p>${sharedScopeNote}</div></div>
    ${
      client?.user
        ? `<section class="panel shared-panel"><div class="panel-b">
      <p>Signed in as <strong>${esc(client.user.email || client.user.name)}</strong></p>
      ${
        sharedWorkspace.recoveryPending
          ? `<p>Unsaved edits are held in this window. Recover them to review and retry, or discard them to open another project.</p>
      <div class="shared-actions">${action('resume', 'Recover unsaved edits', '', 'primary')}${action('forget-recovery', 'Discard unsaved edits')}</div>${pageMessage()}`
          : `<div class="shared-actions">${action('create', 'Create shared project', '', 'primary')}${action('accept', 'Accept invitation')}${window.__desktop && defaultServer() ? action('paste-link', 'Paste invitation link') : ''}${action('refresh', 'Refresh')}${action('logout', 'Sign out')}</div>
      ${pageMessage()}<ul class="shared-project-list" aria-label="Your shared projects">${list}</ul>${!list && !busy ? '<p>No shared projects yet.</p>' : ''}`
      }
    </div></section>`
        : `<section class="panel shared-panel"><div class="panel-b">
      <h2>Sign in to Shared Projects</h2>
      <p>${
        defaultServer()
          ? 'Sign in to share a project, or open an invitation from your inbox to join.'
          : 'This build does not have a default sharing service. Personal projects still work offline. For a server you control, use the advanced settings below.'
      }</p>
      ${loginFields(true)}${window.__desktop && defaultServer() ? action('paste-link', 'Paste invitation link') : ''}${pageMessage()}
    </div></section>`
    }
  </div>`;
}
export function sharedAccessBanner() {
  const notice = sharedWorkspace.accessNotice;
  if (!notice || sharedWorkspace.active) return '';
  return `<section class="shared-access-notice" tabindex="-1" aria-labelledby="shared-access-title" aria-describedby="shared-access-detail">
    <div><strong id="shared-access-title">${esc(notice.message)}</strong>
    <div id="shared-access-detail">You're back in your local workspace.${
      sharedWorkspace.recoveryPending
        ? ' Unsaved edits are held in this window. Sign in to the same server and account to recover them. Closing the app discards them.'
        : notice.unconfirmed
          ? ' TGOL could not confirm your last shared edits. Check with the project owner.'
          : ''
    }</div></div>
    ${notice.reauthenticate && !client?.user && S.ui.route !== 'shared' ? action('sign-in-again', 'Go to sign-in') : ''}
    ${sharedWorkspace.recoveryPending && !client?.user ? action('forget-recovery', 'Discard unsaved edits') : ''}
    ${action('dismiss-access', 'Dismiss')}
  </section>`;
}
export function sharedStatusBar() {
  const state = sharedWorkspace.status;
  const label =
    {
      loading: 'Loading…',
      synced: 'Saved to server',
      saving: 'Saving…',
      recovered: 'Unsaved edits recovered',
      reconciling: 'Combining separate edits…',
      offline: 'Offline · changes not synced',
      conflict: 'Conflict · server has a newer version',
      forbidden: 'Shared access removed',
      error: 'Sync unavailable',
    }[state] || 'Connected';
  return `<div class="shared-status">
    <strong class="shared-badge">Shared</strong>
    <span class="shared-connection" role="status">${esc(label)}${sharedWorkspace.detail ? ' · ' + esc(sharedWorkspace.detail) : ''}</span>
    <span class="sp"></span>
    ${['offline', 'recovered'].includes(state) ? action('retry', 'Retry sync') : ''}
    ${['conflict', 'error'].includes(state) ? action('reload', 'Review server version') : ''}
    ${sharedWorkspace.dirty && !['saving', 'reconciling'].includes(state) ? action('draft', 'Copy unsaved edits') : ''}
    ${sharedWorkspace.role === 'owner' && state !== 'forbidden' ? action('manage', 'Manage sharing', sharedWorkspace.remoteId) : ''}
    ${invited ? action('review-link', 'Review invitation') : ''}
    ${S.ui.route === 'mytasks' ? action('shared-project', 'Back to project') : action('my-assigned', 'My Tasks')}
    ${action('leave', 'Back to Local')}
  </div>`;
}
export function projectShareButton(p) {
  return canShareProject(p) ? action('preview', 'Share', p.id) : '';
}

function message(parent, value, bad = false) {
  const field = el('.shared-message', parent);
  if (field) {
    field.textContent = value;
    field.classList.toggle('shared-error', bad);
  }
}
const failure = e => (e instanceof Error && e.message ? e.message : 'The server could not be reached.');
function openDialog(title, content, button, onSubmit) {
  el('#shared-ui-dialog')?.remove();
  const opener = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.id = 'shared-ui-dialog';
  dialog.className = 'studio shared-dialog';
  dialog.setAttribute('aria-labelledby', 'shared-dialog-title');
  dialog.innerHTML = `<form class="shared-dialog-form"><header class="modal-h"><h2 id="shared-dialog-title">${esc(title)}</h2></header>
    <div class="modal-b">${content}<p class="shared-message" role="status"></p></div>
    <footer class="modal-f"><button type="button" class="btn btn-secondary" data-shared-act="close">${button ? 'Cancel' : 'Close'}</button>
    ${button ? '<button class="btn btn-primary" type="submit">' + esc(button) + '</button>' : ''}</footer></form>`;
  document.body.append(dialog);
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove();
      if (opener?.isConnected) opener.focus();
    },
    { once: true },
  );
  dialog.addEventListener('cancel', event => {
    if (dialog.dataset.saving) event.preventDefault();
  });
  dialog.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopPropagation();
    if (!onSubmit || dialog.dataset.saving) return;
    const data = new FormData(event.target);
    dialog.dataset.saving = '1';
    dialog.setAttribute('aria-busy', 'true');
    const btns = [...dialog.querySelectorAll('button')];
    btns.forEach(x => {
      x.disabled = true;
    });
    message(dialog, 'Working…');
    try {
      if ((await onSubmit(data, dialog)) !== false && dialog.open) dialog.close();
    } catch (e) {
      message(dialog, failure(e), true);
    } finally {
      delete dialog.dataset.saving;
      dialog.removeAttribute('aria-busy');
      btns.forEach(x => {
        x.disabled = false;
      });
    }
  });
  dialog.showModal();
  return dialog;
}

function snapshotMarkup(snapshot, omitted = {}) {
  const count = key => (Array.isArray(snapshot[key]) ? snapshot[key].length : 0);
  const omissions = [
    ['assignees', 'Unmapped assignees'],
    ['commentAuthors', 'Unmapped comment authors'],
    ['crossProjectDependencies', 'Cross-project dependencies'],
    ['attachments', 'Attachments'],
    ['privateLinks', 'Task links'],
    ['recurrence', 'Recurring schedules'],
    ['commentsReactions', 'Comment reactions'],
    ['calendarFeeds', 'Calendar feeds'],
    ['files', 'Files'],
  ]
    .filter(([key]) => Number(omitted[key]) > 0)
    .map(([key, text]) => esc(text) + ': ' + Number(omitted[key]));
  return `<p><strong>${esc(snapshot.project.name)}</strong> · ${count('tasks')} tasks, ${count('comments')} comments, ${count('labels')} labels, ${count('events')} events.</p>
    <p>This makes a separate shared copy. Tasks, comments, labels, and eligible project events can be copied. Later changes to the local original are not shared automatically.</p>
    ${sharedScopeNote}
    <p>Structured task links, credentials, settings, other projects, and workspace-only data stay local. Links pasted directly into task text are still part of that text; inspect the exact data before sharing.</p>
    ${omissions.length ? '<p>Not copied: ' + omissions.join(' · ') + '.</p>' : ''}
    <details><summary>Inspect the exact data to upload</summary><pre class="shared-snapshot">${esc(JSON.stringify(snapshot, null, 2))}</pre></details>`;
}
function previewShare(projectId) {
  const p = proj(projectId);
  if (!canShareProject(p)) {
    openDialog(
      'This project cannot be shared',
      '<p>Sharing supports standard active projects. School, Music, and projects with specialized layouts stay local. Create a standard project and add only the work you intend to share.</p>',
    );
    return;
  }
  let result;
  try {
    result = extractSharedProject(D(), projectId, {});
    const ids = new Set(result.snapshot.tasks.map(task => task.id));
    result.omitted.privateLinks = D()
      .tasks.filter(task => ids.has(task.id))
      .reduce((sum, task) => sum + (Array.isArray(task.links) ? task.links.length : 0), 0);
  } catch (e) {
    openDialog('Cannot share this project', '<p>' + esc(failure(e)) + '</p>');
    return;
  }
  if (copyTooLarge(result)) return;
  if (!client?.user) {
    draft = result;
    openDialog(
      'Preview project copy',
      snapshotMarkup(result.snapshot, result.omitted) + '<p>Sign in to Shared Projects before you can confirm the upload.</p>',
      'Go to Shared Projects',
      () => go('shared'),
    );
    return;
  }
  confirmCopy(result, 'Preview project copy');
}
function copyTooLarge(result) {
  const bytes = sharedBodyBytes(JSON.stringify({ snapshot: result.snapshot }));
  if (bytes <= MAX_SHARED_REQUEST_BYTES) return false;
  draft = null;
  openDialog(
    'Project is too large to share',
    '<p>This copy is ' +
      Math.ceil(bytes / 1024) +
      ' KiB. The sharing server accepts up to 1,024 KiB per save. Split the project or shorten long descriptions and comments. Your original is unchanged.</p>',
  );
  return true;
}

function confirmCopy(result, title) {
  if (copyTooLarge(result)) return;
  openDialog(
    title,
    snapshotMarkup(result.snapshot, result.omitted) +
      '<p>Destination: <strong>' +
      esc(destination()) +
      '</strong>. Only your account has access until you invite someone.</p>' +
      (client.base === defaultServer() ? '<details><summary>Sharing service address</summary><p>' + esc(client.base) + '</p></details>' : ''),
    'Create shared copy',
    async () => {
      const copied = await client.createProject(result.snapshot);
      draft = null;
      error = 'Shared project created. The local project was not changed.';
      if (copied?.id && (await attachSharedProject(client, copied.id, client.user.id))) {
        // Directly offer the invite on configured services. Keep compatibility with manual servers.
        setTimeout(() => void manageSharing(copied.id, { emailOnly: true }), 0);
        return;
      }
      go('shared');
      await refreshProjects(true);
    },
  );
}
async function refreshProjects(keepMessage = false) {
  if (!client?.user) return;
  if (!keepMessage) error = '';
  busy = true;
  if (!sharedWorkspace.active && S.ui.route === 'shared') render();
  try {
    const result = await client.listProjects();
    projects = Array.isArray(result?.projects) ? result.projects : [];
  } catch (e) {
    if (e?.status === 401) {
      client = null;
      projects = [];
    }
    error = failure(e);
  } finally {
    busy = false;
    if (!sharedWorkspace.active && S.ui.route === 'shared') render();
  }
}
function createEmpty() {
  if (!client?.user) return;
  openDialog(
    'Create shared project',
    '<p>This creates an empty project on ' +
      esc(destination()) +
      '.</p><label for="shared-title">Project name</label><input id="shared-title" name="title" class="input" required maxlength="100" autofocus>',
    'Review project',
    form => {
      const name = String(form.get('title') || '').trim();
      if (!name) throw new Error('Enter a project name.');
      const id = 'p_' + crypto.randomUUID().replaceAll('-', '');
      const result = extractSharedProject({ projects: [{ id, name, key: 'NEW' }], tasks: [], comments: [], events: [], customLabels: [] }, id, {});
      // Defer replacement until the native naming dialog closes.
      setTimeout(() => confirmCopy(result, 'Preview new shared project'), 0);
    },
  );
}
function inviteAccept() {
  if (!client?.user) return;
  openDialog(
    'Accept invitation',
    '<p>Paste the code the project owner gave you. It only works for the account they invited.</p><label for="shared-invite-code">Invitation code</label><input id="shared-invite-code" name="code" class="input" required maxlength="256" autocomplete="off" spellcheck="false" autofocus>',
    'Accept invitation',
    async form => {
      const code = String(form.get('code') || '').trim();
      if (!code) throw new Error('Enter the invitation code.');
      const accepted = await client.acceptInvite(code);
      if (!accepted?.id) throw new Error('The server did not identify the shared project.');
      error = 'Invitation accepted.';
      if (!(await attachSharedProject(client, accepted.id, client.user.id))) await refreshProjects(true);
    },
  );
}
async function manageSharing(id, { emailOnly = false } = {}) {
  const activeClient = client;
  if (!activeClient?.user || !id) return;
  let metadata;
  let emailInvites = false;
  try {
    const [config, currentProject] = await Promise.all([activeClient.config().catch(() => null), activeClient.getProject(id)]);
    emailInvites = config?.emailInvites === true;
    if (emailOnly && !emailInvites) return;
    metadata = currentProject;
  } catch (e) {
    if (!emailOnly) openDialog('Cannot load sharing', '<p>' + esc(failure(e)) + '</p>');
    return;
  }
  if (client !== activeClient || metadata.role !== 'owner') return;
  if (
    emailOnly &&
    (sharedWorkspace.remoteId !== id ||
      S.ui.route !== 'project' ||
      S.ui.drawer ||
      S.ui.modals.length ||
      S.ui.pop ||
      el('dialog[open]') ||
      document.activeElement?.closest('input,textarea,select,[contenteditable="true"]'))
  )
    return;
  const members = Array.isArray(metadata.members) ? metadata.members : [];
  const rows = members
    .map(
      member =>
        `<li class="shared-project-row"><span><strong>${esc(member.name)}</strong><small>${esc(member.role)}</small></span>
      ${member.role !== 'owner' ? action('remove-member', 'Remove access', member.id) : ''}
    </li>`,
    )
    .join('');
  const dialog = openDialog(
    'Manage sharing',
    `<p>Members of <strong>${esc(metadata.snapshot?.project?.name || 'this project')}</strong>.</p>
      <ul class="shared-project-list" aria-label="Project members">${rows}</ul>
      <label for="shared-invite-email">Invite by email</label><input id="shared-invite-email" name="email" class="input" type="email" required maxlength="254" autocomplete="email">
      <p>${
        emailInvites
          ? 'This sends a private join link. Only the invited address can use it.'
          : 'Email invitations are unavailable on this service. You can create a code for someone with an account instead.'
      }</p>
      <div data-shared-invitation></div>`,
    emailInvites ? 'Send invitation' : 'Create invitation',
    async (form, target) => {
      const email = String(form.get('email') || '').trim();
      const recipient = await activeClient.createInvite(id, email, emailInvites ? 'email' : undefined);
      const destination = el('[data-shared-invitation]', target);
      if (emailInvites) {
        if (recipient?.delivery !== 'queued') throw new Error('The server did not confirm it queued an invitation. No delivery was confirmed.');
        destination.innerHTML = action('revoke-invite', 'Cancel invitation', email);
        message(target, 'Invitation queued for ' + email + '. Email delivery has not been confirmed.');
        return false;
      }
      if (!recipient?.token) throw new Error('No invitation code returned.');
      destination.innerHTML =
        '<label for="shared-new-code">Invitation code for ' +
        esc(email) +
        '</label><input id="shared-new-code" class="input" readonly value="' +
        esc(recipient.token) +
        '">' +
        action('copy-invite', 'Copy invitation code') +
        action('revoke-invite', 'Revoke invitation');
      el('#shared-new-code', target)?.select();
      message(target, 'Invitation created. Share the code privately with the intended editor.');
      return false;
    },
  );
  dialog.dataset.sharedProject = id;
}
function removeMember(id, memberId) {
  openDialog(
    'Remove member access',
    '<p>This member will no longer be able to open or save the shared project. Their previous edits will remain.</p>',
    'Remove access',
    async () => {
      await client.removeMember(id, memberId);
      setTimeout(() => manageSharing(id), 0);
    },
  );
}

document.addEventListener('submit', async event => {
  const form = event.target;
  const mode = form.dataset?.sharedForm;
  if (!['login', 'redeem'].includes(mode)) return;
  event.preventDefault();
  if (busy || !SHARING_ENABLED) return;
  const status = el('.shared-message', form.closest('.shared-panel'));
  const fields = new FormData(form);
  const submit = el('[type="submit"]', form);
  let candidate;
  const link = (mode === 'redeem' || form.hasAttribute('data-invite-login')) && !sharedWorkspace.recoveryPending ? invited : null;
  busy = true;
  submit.disabled = true;
  if (status) status.textContent = 'Signing in…';
  try {
    const override = String(fields.get('server') || '').trim();
    const base = link?.base || (override ? serverBase(override) : defaultServer());
    if (!base) throw new Error('No default sharing service is configured. Enter your own server under Advanced.');
    candidate = makeSharedClient(base);
    const email = String(fields.get('email') || '').trim();
    const password = String(fields.get('password') || '');
    let joinedId;
    if (mode === 'redeem') {
      if (!link) throw new Error('Open a valid invitation link first.');
      const name = String(fields.get('name') || '').trim();
      joinedId = await candidate.redeemInvite({ token: link.code, password, ...(name ? { name } : {}) });
    } else {
      await candidate.signIn({ email, password });
    }
    form.reset();
    client = candidate;
    retryServer = '';
    const pending = draft;
    const retained = keepSharedRecoveryFor(candidate);
    dismissSharedAccessNotice();
    if (sharedWorkspace.recoveryPending) {
      error = '';
      busy = false;
      render();
      return;
    }
    if (!retained) error = 'Unsaved edits from the previous sign-in were discarded because the server or account changed.';
    if (link) {
      if (joinedId) await completeInvite(candidate, joinedId, link);
      else {
        try {
          const accepted = await candidate.acceptInvite(link.code);
          await completeInvite(candidate, accepted?.id, link);
        } catch (e) {
          error = failure(e);
          render();
        }
      }
      return;
    }
    await refreshProjects(!retained);
    if (pending && S.ui.route === 'shared' && client?.user) confirmCopy(pending, 'Preview project copy');
  } catch (e) {
    if (mode === 'redeem' && link && invited === link && e?.status === 409) {
      invited.hasAccount = true;
      error = 'This account already exists. Sign in with the email address that received the invitation.';
      render();
      el('#shared-email')?.focus();
    } else if (status) status.textContent = failure(e);
  } finally {
    busy = false;
    if (submit.isConnected) submit.disabled = false;
  }
});

async function completeInvite(candidate, id, link) {
  if (typeof id !== 'string' || !id) throw new Error('The server did not identify the shared project.');
  if (invited === link) invited = null;
  error = 'Invitation accepted.';
  // Load this account's index before opening the project. Returning to Shared Projects
  // after joining must not show an empty or previous account's list.
  projects = [];
  await refreshProjects(true);
  if (client === candidate && client.user && S.ui.route === 'shared') await attachSharedProject(candidate, id, candidate.user.id);
}

function offerInvite(code, origin, { explicit = false } = {}) {
  if (!validInviteCode(code) || !origin || origin !== defaultServer()) {
    const text = 'This invitation link is invalid or belongs to a service this app does not trust.';
    const live = el('#sr-live');
    if (live) live.textContent = text;
    if (!sharedWorkspace.active && (explicit || S.ui.route === 'shared')) {
      error = text;
      const panel = el('.shared-panel');
      if (panel) message(panel, text, true);
    }
    return;
  }
  invited = { code, base: origin, hasAccount: false };
  error = '';
  if (sharedWorkspace.active) {
    updateSharedStatus(); // Do not replace a focused shared editor because a system link arrived.
    return;
  }
  const editing =
    S.ui.drawer ||
    S.ui.modals.length ||
    S.ui.pop ||
    S.ui.editCell ||
    S.ui.composer ||
    S.ui.palette ||
    el('dialog[open]') ||
    document.activeElement?.closest('input,textarea,select,[contenteditable="true"]');
  if (explicit || (!editing && !busy)) go('shared');
  else {
    const live = el('#sr-live');
    if (live) live.textContent = 'Invitation ready. Open Shared Projects when you finish editing.';
    const sidebar = el('.side .sitem[data-r="shared"]');
    if (sidebar) sidebar.title = 'An invitation is ready to review';
  }
}

export function initializeSharedInvites() {
  const readLocation = (explicit = false) => {
    try {
      const result = takeWebInvite(location.href, value => history.replaceState(history.state, '', value));
      if (result && SHARING_ENABLED) {
        offerInvite(result.code, result.base, { explicit });
        if (!result.code && explicit) go('shared');
      }
    } catch {
      // Do not use an invitation if the private token could not be removed from the URL.
    }
  };
  if (!window.__desktop) {
    readLocation(true);
    window.addEventListener('hashchange', () => readLocation());
  }
  if (!SHARING_ENABLED) return;
  const host = window.tgolDesktop ?? window.chrome?.webview;
  if (host) {
    host.addEventListener('message', ({ data }) => {
      if (data?.type === 'shared-invite') offerInvite(data.invite?.code, data.invite?.serverUrl);
    });
    host.postMessage('shared:invite-ready');
  }
}

function conflictMarkup(review) {
  if (!review) return '';
  if (!review.overlaps.length) return '<p>Automatic merging is limited to edits on different existing tasks. This draft was not replayed.</p>';
  const summarize = (record, fields) =>
    fields.length
      ? fields.map(field => field + ': ' + (typeof record[field] === 'string' ? record[field] : JSON.stringify(record[field] ?? null))).join('\n')
      : 'Task changed on both sides.';
  return (
    '<p>These tasks changed on both sides. Server revision ' +
    esc(String(review.version)) +
    '.</p>' +
    review.overlaps
      .map(
        item =>
          '<details><summary>' +
          esc(item.title) +
          '</summary><p>Your unsaved version</p><pre class="shared-snapshot">' +
          esc(summarize(item.local, item.fields)) +
          '</pre><p>Server version</p><pre class="shared-snapshot">' +
          esc(summarize(item.remote, item.fields)) +
          '</pre></details>',
      )
      .join('') +
    (review.total > review.overlaps.length ? '<p>More tasks also conflict. Copy the full draft to review them.</p>' : '')
  );
}

document.addEventListener('click', async event => {
  if (!SHARING_ENABLED) return;
  const button = event.target.closest?.('[data-shared-act]');
  if (!button || button.disabled) return;
  const id = button.dataset.sharedId;
  const name = button.dataset.sharedAct;
  if (name === 'dismiss-access') {
    dismissSharedAccessNotice();
    el('#main-content')?.focus({ preventScroll: true });
  } else if (name === 'sign-in-again') go('shared');
  else if (name === 'forget-recovery' && !busy && sharedWorkspace.recoveryPending) {
    openDialog(
      'Discard unsaved edits?',
      '<p>This removes the edits held in this window. It does not change anything saved on the server.</p>',
      'Discard unsaved edits',
      async () => {
        forgetSharedRecovery();
        dismissSharedAccessNotice();
        if (client?.user && S.ui.route === 'shared') await refreshProjects();
      },
    );
  } else if (name === 'resume' && !busy && client?.user && sharedWorkspace.recoveryPending) {
    busy = true;
    error = '';
    try {
      if (await resumeSharedProject(client)) return;
      error = sharedWorkspace.detail || 'Could not recover your edits. Try again.';
      if (client?.user && !sharedWorkspace.recoveryPending) await refreshProjects(true);
    } finally {
      busy = false;
      if (!sharedWorkspace.active && S.ui.route === 'shared') render();
    }
  } else if (name === 'review-link' && invited) {
    if (leaveSharedProject()) go('shared');
    else openDialog('Save your changes first', '<p>Finish syncing or resolve the current draft before opening the invitation.</p>');
  } else if (name === 'paste-link' && !busy) {
    openDialog(
      'Paste invitation link',
      '<p>Copy the full link from your invitation email.</p><label for="shared-pasted-link">Invitation link</label><input class="input" id="shared-pasted-link" name="url" type="url" required maxlength="2048" autocomplete="off" spellcheck="false">',
      'Review invitation',
      form => {
        const value = String(form.get('url') || '').trim();
        let link;
        try {
          link = takeWebInvite(value, () => {});
        } catch {
          // The original text may not even be a URL.
        }
        if (!link?.code || link.base !== defaultServer()) throw new Error('Paste the original invitation link from the sharing service.');
        offerInvite(link.code, link.base, { explicit: true });
      },
    );
  } else if (name === 'cancel-link' && !busy) {
    invited = null;
    error = '';
    render();
    if (client?.user) await refreshProjects();
  } else if (name === 'invite-switch' && client?.user && !busy) {
    busy = true;
    try {
      await client.signOut();
    } catch {
      // Clear the local sign-in even when the server cannot be reached.
    } finally {
      client = null;
      projects = [];
      busy = false;
      error = '';
      render();
    }
  } else if (name === 'join-link' && invited && client?.user && client.base === invited.base && !busy) {
    busy = true;
    button.disabled = true;
    const link = invited;
    const candidate = client;
    try {
      const accepted = await candidate.acceptInvite(link.code);
      await completeInvite(candidate, accepted?.id, link);
    } catch (e) {
      error = failure(e);
      render();
    } finally {
      busy = false;
      if (button.isConnected) button.disabled = false;
    }
  } else if (name === 'close') el('#shared-ui-dialog')?.close();
  else if (name === 'preview') previewShare(id);
  else if (name === 'create') createEmpty();
  else if (name === 'accept') inviteAccept();
  else if (name === 'refresh' && !busy) await refreshProjects();
  else if (name === 'manage') await manageSharing(id);
  else if (name === 'copy-invite') {
    const dialog = button.closest('dialog');
    const input = dialog?.querySelector('#shared-new-code');
    if (!input?.value) return;
    try {
      await navigator.clipboard.writeText(input.value);
      message(dialog, 'Code copied. Send it privately to the intended editor.');
    } catch {
      input.focus();
      input.select();
      message(dialog, 'Code selected. Press Command+C on Mac or Ctrl+C on Windows to copy it.');
    }
  } else if (name === 'revoke-invite' && client) {
    const dialog = button.closest('dialog');
    const code = dialog?.querySelector('#shared-new-code')?.value;
    if (!dialog || (!code && !id)) return;
    button.disabled = true;
    try {
      await client.revokeInvite(dialog.dataset.sharedProject, code ? { token: code } : { email: id });
      el('[data-shared-invitation]', dialog).replaceChildren();
      message(dialog, 'Invitation revoked. It can no longer be accepted.');
    } catch (e) {
      message(dialog, failure(e), true);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  } else if (name === 'remove-member') removeMember(button.closest('dialog')?.dataset.sharedProject, id);
  else if (name === 'open' && client?.user && !busy) {
    busy = true;
    error = '';
    render();
    try {
      if (!(await attachSharedProject(client, id, client.user.id))) error = sharedWorkspace.detail || 'Unable to open the shared project.';
    } catch (e) {
      error = failure(e);
    } finally {
      busy = false;
      if (!sharedWorkspace.active && S.ui.route === 'shared') render();
    }
  } else if (name === 'logout' && client && !busy) {
    busy = true;
    forgetSharedRecovery();
    try {
      await client.signOut();
    } catch {
      /* Always forget the client on this device. */
    } finally {
      busy = false;
      client = null;
      projects = [];
      draft = null;
      error = '';
      render();
    }
  } else if (name === 'leave' && !leaveSharedProject()) {
    openDialog(
      'Leave shared project?',
      '<p>There are unsaved shared edits. Leaving now discards them. Your local workspace is unchanged.</p>',
      'Discard shared edits and leave',
      () => leaveSharedProject({ discard: true }),
    );
  } else if (name === 'my-assigned' && sharedWorkspace.active) go('mytasks');
  else if (name === 'shared-project' && sharedWorkspace.active) go('project', { id: sharedWorkspace.projectId, tab: 'board' });
  else if (name === 'retry') await retrySharedProject();
  else if (name === 'draft') {
    const text = unsavedSharedText();
    if (!text) return;
    openDialog(
      'Copy unsaved shared edits',
      '<p>Copy what you need before leaving. These edits have not been confirmed by the server.</p><textarea class="input" rows="8" readonly aria-label="Unsaved shared edits" autofocus>' +
        esc(text) +
        '</textarea>',
    );
  } else if (name === 'reload') {
    openDialog(
      'Load server version?',
      '<p>Loading the server version discards unsynced edits in this window and does not overwrite the server. Copy anything you need first.</p>' +
        conflictMarkup(sharedWorkspace.conflict),
      'Discard local edits and reload',
      () => retrySharedProject({ discard: true }),
    );
  }
});
subscribeSharedWorkspace(() => {
  const noticeSlot = el('[data-shared-drawer-state]');
  const drawerState = sharedConflictBanner();
  if (noticeSlot && noticeSlot.innerHTML !== drawerState) noticeSlot.innerHTML = drawerState;
  const accessNotice = sharedWorkspace.accessNotice;
  if (sharedWorkspace.status === 'session-expired' && accessNotice) {
    retryServer = client?.base || retryServer;
    client = null;
    projects = [];
    draft = null;
    if (S.ui.route === 'shared') render();
    el('.shared-access-notice')?.focus();
  } else if (sharedWorkspace.status === 'forbidden' && accessNotice) {
    projects = projects.filter(project => project.id !== accessNotice.projectId);
    if (S.ui.route === 'shared') render();
    el('.shared-access-notice')?.focus();
  }
  updateSharedStatus();
});

function updateSharedStatus() {
  const current = el('.shared-status');
  if (!current || !sharedWorkspace.active) return;
  const staging = document.createElement('template');
  staging.innerHTML = sharedStatusBar();
  const updated = staging.content.firstElementChild;
  if (!updated || current.innerHTML === updated.innerHTML) return;
  const focused = current.contains(document.activeElement) ? document.activeElement.dataset : null;
  current.replaceWith(updated);
  if (focused?.sharedAct) {
    const equivalent = [...updated.querySelectorAll('[data-shared-act]')].find(
      node => node.dataset.sharedAct === focused.sharedAct && node.dataset.sharedId === focused.sharedId,
    );
    (equivalent || el('[data-shared-act="leave"]', updated))?.focus({ preventScroll: true });
  }
}
