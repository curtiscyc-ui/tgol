import { setImmediate } from 'node:timers';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};
globalThis.localStorage = {
  getItem: () => null,
  setItem() {
    throw new Error('Shared recovery must not touch local storage.');
  },
};
globalThis.document = { activeElement: null, querySelectorAll: () => [] };
const { D, S, save } = await import('../src/core/store.js');
const { bindSharedNavigation } = await import('../src/core/shared-navigation.js');
const {
  attachSharedProject,
  sharedWorkspace,
  leaveSharedProject,
  retrySharedProject,
  unsavedSharedText,
  resumeSharedProject,
  keepSharedRecoveryFor,
  forgetSharedRecovery,
} = await import('../src/core/shared-workspace.js');
bindSharedNavigation({ go() {}, render() {} });

const draftTitle = 'Unconfirmed after sign-in expired';
const settle = () => new Promise(resolve => setImmediate(resolve));
const account = { base: 'https://fictional.test', user: { id: 'alice' } };
const issue = status => Object.assign(new Error('Fixture could not confirm edit access.'), { status });

const fixtureProject = () => ({
  id: 'remote',
  role: 'owner',
  members: [{ id: 'alice', name: 'Alice', role: 'owner' }],
  version: 1,
  snapshot: {
    project: { id: 'project', name: 'Fictional group project', key: 'P', color: 'indigo', status: 'active' },
    tasks: [{ id: 'task', key: 'P-1', title: 'Alpha', status: 'todo', priority: 'none' }],
  },
});
const confirm = (project, input) => {
  assert.equal(input.version, project.version);
  project.version++;
  project.snapshot = input.snapshot;
  return structuredClone(project);
};
const cleanup = () => {
  leaveSharedProject({ discard: true });
  forgetSharedRecovery();
};

async function expire(project, { afterCommit = false, status = 401 } = {}) {
  const personal = D();
  const api = {
    ...account,
    getProject: async () => structuredClone(project),
    putProject: async (_id, input) => {
      if (afterCommit) confirm(project, input);
      throw issue(status);
    },
  };
  assert.equal(await attachSharedProject(api, project.id), true);
  D().tasks[0].title = draftTitle;
  save();
  await settle();
  assert.equal(sharedWorkspace.active, false);
  assert.equal(D(), personal);
  assert.equal(S.data, personal);
  assert.equal(unsavedSharedText(), '');
  assert.equal(sharedWorkspace.recoveryPending, status === 401);
  return personal;
}

test('expiry restores only after a fresh membership check, then retries only on request', async () => {
  const project = fixtureProject();
  let reveal;
  let writes = 0;
  try {
    const personal = await expire(project);
    const client = {
      ...account,
      getProject: id => {
        assert.equal(id, project.id);
        return new Promise(resolve => {
          reveal = resolve;
        });
      },
      putProject: async (_id, input) => {
        writes++;
        return confirm(project, input);
      },
    };
    const recovery = resumeSharedProject(client);
    assert.equal(D(), personal);
    assert.equal(unsavedSharedText(), '');
    assert.equal(sharedWorkspace.active, false);
    reveal(structuredClone(project));
    assert.equal(await recovery, true);
    assert.equal(D().tasks[0].title, draftTitle);
    assert.equal(sharedWorkspace.dirty, true);
    assert.equal(sharedWorkspace.status, 'recovered');
    assert.equal(sharedWorkspace.recoveryPending, false);
    assert.equal(writes, 0);
    client.getProject = async () => structuredClone(project);
    assert.equal(await retrySharedProject(), true);
    assert.equal(project.snapshot.tasks[0].title, draftTitle);
    assert.equal(writes, 1);
    assert.equal(sharedWorkspace.status, 'synced');
  } finally {
    cleanup();
  }
});

test('an already-committed edit is confirmed without another write after reauthentication', async () => {
  const project = fixtureProject();
  try {
    await expire(project, { afterCommit: true });
    const client = {
      ...account,
      getProject: async () => structuredClone(project),
      putProject: () => assert.fail('Recovering must not duplicate the acknowledged write.'),
    };
    assert.equal(await resumeSharedProject(client), true);
    assert.equal(sharedWorkspace.status, 'synced');
    assert.equal(sharedWorkspace.dirty, false);
    assert.equal(D().tasks[0].title, draftTitle);
  } finally {
    cleanup();
  }
});

test('a competing edit stays a conflict after reauthentication and is not overwritten', async () => {
  const project = fixtureProject();
  try {
    await expire(project);
    project.version++;
    project.snapshot.tasks[0].title = 'Teammate revision';
    const client = {
      ...account,
      getProject: async () => structuredClone(project),
      putProject: () => assert.fail('Recovery must not overwrite a competing edit.'),
    };
    assert.equal(await resumeSharedProject(client), true);
    assert.equal(sharedWorkspace.status, 'conflict');
    assert.equal(sharedWorkspace.conflict?.kind, 'overlap');
    assert.equal(sharedWorkspace.conflict?.overlaps[0].local.title, draftTitle);
    assert.equal(sharedWorkspace.conflict?.overlaps[0].remote.title, 'Teammate revision');
    assert.equal(await retrySharedProject(), false);
    assert.equal(project.snapshot.tasks[0].title, 'Teammate revision');
  } finally {
    cleanup();
  }
});

for (const changed of [{ base: 'https://other-fictional.test' }, { user: { id: 'bob' } }]) {
  test('a different ' + Object.keys(changed)[0] + ' never opens a detached draft', async () => {
    const project = fixtureProject();
    try {
      const personal = await expire(project);
      const client = { ...account, ...changed, getProject: () => assert.fail('Mismatched recovery should not make a request.') };
      assert.equal(await resumeSharedProject(client), false);
      assert.equal(keepSharedRecoveryFor(client), false);
      assert.equal(sharedWorkspace.recoveryPending, false);
      assert.equal(D(), personal);
      assert.equal(unsavedSharedText(), '');
    } finally {
      cleanup();
    }
  });
}

for (const denial of [403, 404, 'viewer', 'wrong project']) {
  test('a recheck returning ' + denial + ' does not recover the draft', async () => {
    const project = fixtureProject();
    try {
      const personal = await expire(project);
      const client = {
        ...account,
        getProject: async () => {
          if (typeof denial === 'number') throw issue(denial);
          const reply = structuredClone(project);
          if (denial === 'viewer') {
            reply.role = 'viewer';
            reply.members[0].role = 'viewer';
          } else reply.id = 'other-remote';
          return reply;
        },
        putProject: () => assert.fail('No replay after loss of access.'),
      };
      assert.equal(await resumeSharedProject(client), false);
      assert.equal(sharedWorkspace.recoveryPending, false);
      assert.equal(D(), personal);
      assert.equal(unsavedSharedText(), '');
    } finally {
      cleanup();
    }
  });
}

test('a transient access-check failure keeps the draft locked and retryable', async () => {
  const project = fixtureProject();
  try {
    const personal = await expire(project);
    const client = {
      ...account,
      getProject: async () => {
        throw Error('Fixture service unavailable.');
      },
    };
    assert.equal(await resumeSharedProject(client), false);
    assert.equal(sharedWorkspace.recoveryPending, true);
    assert.equal(D(), personal);
    assert.equal(unsavedSharedText(), '');
    client.getProject = async () => structuredClone(project);
    assert.equal(await resumeSharedProject(client), true);
    assert.match(unsavedSharedText(), /Unconfirmed after/);
  } finally {
    cleanup();
  }
});

test('in-session permission loss discards unconfirmed edits instead of retaining a detached draft', async () => {
  try {
    await expire(fixtureProject(), { status: 403 });
    assert.equal(sharedWorkspace.status, 'forbidden');
  } finally {
    cleanup();
  }
});
