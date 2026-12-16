import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'virtual:icons') return { url: 'data:text/javascript,export const ICONS = {}', shortCircuit: true };
    if (specifier === '../shell/render.js' && context.parentURL?.endsWith('/ui/toast.js'))
      return { url: 'data:text/javascript,export function render() {}', shortCircuit: true };
    return next(specifier, context);
  },
});
const captures = new Map();
globalThis.window = {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = {
  activeElement: null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener(event, handler, capture) {
    if (capture === true) captures.set(event, handler);
  },
};

const { bindSharedNavigation } = await import('../src/core/shared-navigation.js');
const { attachSharedProject, leaveSharedProject, sharedWorkspace } = await import('../src/core/shared-workspace.js');
const { installSharedGuards, sharedActionAllowed } = await import('../src/actions/shared-guards.js');
hooks.deregister();
bindSharedNavigation({ go() {}, render() {} });
installSharedGuards();

const action = (name, kind, dataset) => sharedActionAllowed(name, { dataset }, kind);
function eventBlocked(type, dataset, { special, match, files } = {}) {
  let prevented = false;
  let stopped = false;
  captures.get(type)({
    target: {
      closest(selector) {
        if (selector === '[data-shared-act]') return special ? this : null;
        if (selector === '[data-drag-proj]' || selector === '[data-ctx]') return match ? this : null;
        return this;
      },
      dataset,
    },
    dataTransfer: { types: files ? ['Files'] : [] },
    preventDefault() {
      prevented = true;
    },
    stopImmediatePropagation() {
      stopped = true;
    },
  });
  assert.equal(prevented, stopped);
  return stopped;
}

test('ordinary local actions remain outside shared guards', () => {
  assert.equal(action('unknownLocalAction', 'direct'), true);
  assert.equal(eventBlocked('drop', {}, { files: true }), false);
  assert.equal(eventBlocked('click', { a: 'undo' }), false);
});

for (const role of ['viewer', 'editor', 'owner']) {
  test(role + ' dispatch and native capture capabilities stay separated', async () => {
    const editable = role !== 'viewer';
    const response = {
      role,
      members: [{ id: 'alice', name: 'Fixture Alice', role }],
      version: 1,
      snapshot: { project: { id: 'project', name: 'Fixture Project', key: 'P', color: 'indigo', status: 'active' }, tasks: [] },
    };
    try {
      assert.equal(await attachSharedProject({ getProject: async () => response }, 'remote', 'alice'), true);
      assert.equal(sharedWorkspace.editable, editable);
      assert.equal(action('go', 'action', { r: 'project', id: sharedWorkspace.projectId, tab: 'timeline' }), true);
      assert.equal(action('go', 'action', { r: 'project', id: sharedWorkspace.projectId, tab: 'files' }), false);
      assert.equal(action('openProject', 'action', { id: 'private' }), false);
      assert.equal(action('go', 'action', { r: 'settings' }), false);
      assert.equal(action('set', 'action', { k: 'drawerTab' }), true);
      assert.equal(action('set', 'action', { k: 'workspace' }), false);
      assert.equal(action('viewQ', 'change'), true);
      assert.equal(action('commitCell', 'direct'), editable);
      assert.equal(action('postComment', 'action'), editable);
      assert.equal(eventBlocked('click', { a: 'newTask' }), !editable);
      assert.equal(eventBlocked('click', { x: 'check' }), !editable);
      assert.equal(eventBlocked('beforeinput', { in: 'commitTitle' }), !editable);
      assert.equal(eventBlocked('focusout', { blur: 'commitTitle' }), !editable);
      assert.equal(eventBlocked('submit', { submit: 'submitTask' }), !editable);
      assert.equal(eventBlocked('drop', {}, { files: true }), true);
      assert.equal(eventBlocked('dragstart', {}, { match: true }), true);
      assert.equal(eventBlocked('drop', {}), !editable);
      assert.equal(eventBlocked('contextmenu', {}, { match: true }), !editable);
      assert.equal(eventBlocked('click', { a: 'undo' }), true);
      assert.equal(eventBlocked('click', { a: 'unknownAction' }), true);
      assert.equal(eventBlocked('click', { a: 'unknownAction' }, { special: true }), false);
    } finally {
      leaveSharedProject({ discard: true });
    }
    assert.equal(action('unknownLocalAction', 'direct'), true, 'leaving restores local capability behavior');
  });
}
