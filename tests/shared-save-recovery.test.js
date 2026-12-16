import { setImmediate } from 'node:timers';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { activeElement: null, querySelectorAll: () => [] };
const { D, save } = await import('../src/core/store.js');
const { bindSharedNavigation } = await import('../src/core/shared-navigation.js');
const { attachSharedProject, sharedWorkspace, leaveSharedProject, retrySharedProject, unsavedSharedText } = await import('../src/core/shared-workspace.js');
bindSharedNavigation({ go() {}, render() {} });

const delay = () => new Promise(resolve => setImmediate(resolve));
function model() {
  return {
    role: 'owner',
    members: [{ id: 'alice', name: 'Alice', role: 'owner' }],
    version: 1,
    snapshot: {
      project: { id: 'project', name: 'Project', key: 'P', color: 'indigo', status: 'active' },
      tasks: [{ id: 'task', key: 'P-1', title: 'Alpha', status: 'todo', priority: 'none' }],
    },
  };
}
function rename(title) {
  D().tasks[0].title = title;
  save();
}
for (const last of ['Alpha', 'Gamma']) {
  test('a queued rename to ' + last + ' is committed after a delayed earlier write', async () => {
    let remote = model();
    const sends = [];
    const api = {
      getProject: async () => structuredClone(remote),
      putProject: (_id, pending) =>
        new Promise(resolve => {
          sends.push({
            pending,
            commit() {
              assert.equal(pending.version, remote.version);
              remote = { ...remote, version: remote.version + 1, snapshot: pending.snapshot };
              resolve(structuredClone(remote));
            },
          });
        }),
    };
    try {
      assert.equal(await attachSharedProject(api, 'project', 'alice'), true);
      rename('Beta');
      rename(last);
      assert.equal(sends.length, 1);
      sends[0].commit();
      await delay();
      assert.equal(sharedWorkspace.dirty, true);
      assert.equal(sends.length, 2);
      sends[1].commit();
      await delay();
      assert.equal(remote.snapshot.tasks[0].title, last);
      assert.equal(D().tasks[0].title, last);
      assert.equal(sharedWorkspace.status, 'synced');
      assert.equal(sharedWorkspace.dirty, false);
    } finally {
      leaveSharedProject({ discard: true });
    }
  });
}

test('a timed-out accepted write is reconciled without sending it again', async () => {
  let remote = model(),
    writes = 0;
  const api = {
    getProject: async () => structuredClone(remote),
    putProject: async (_id, pending) => {
      writes++;
      remote = { ...remote, version: remote.version + 1, snapshot: pending.snapshot };
      throw Error('Fixture response timed out after commit');
    },
  };
  try {
    assert.equal(await attachSharedProject(api, 'project', 'alice'), true);
    rename('Accepted on server');
    await delay();
    assert.equal(sharedWorkspace.status, 'offline');
    assert.match(unsavedSharedText(), /Accepted on server/);
    assert.equal(await retrySharedProject(), true);
    assert.equal(writes, 1);
    assert.equal(sharedWorkspace.status, 'synced');
    assert.equal(sharedWorkspace.dirty, false);
  } finally {
    leaveSharedProject({ discard: true });
  }
});

test('an ordinary rejected edit can be copied and corrected without losing the project', async () => {
  let remote = model(),
    writes = 0;
  const api = {
    getProject: async () => structuredClone(remote),
    putProject: async (_id, pending) => {
      if (++writes === 1) throw Object.assign(Error('Fixture validation rejected this edit'), { status: 400 });
      remote = { ...remote, version: remote.version + 1, snapshot: pending.snapshot };
      return structuredClone(remote);
    },
  };
  try {
    assert.equal(await attachSharedProject(api, 'project', 'alice'), true);
    rename('Rejected title');
    await delay();
    assert.equal(sharedWorkspace.status, 'error');
    assert.match(unsavedSharedText(), /Rejected title/);
    assert.equal(leaveSharedProject(), false);
    rename('Corrected title');
    await delay();
    assert.equal(remote.snapshot.tasks[0].title, 'Corrected title');
    assert.equal(sharedWorkspace.status, 'synced');
    assert.equal(unsavedSharedText(), '');
  } finally {
    leaveSharedProject({ discard: true });
  }
});

test('an older unchanged poll cannot turn a later failed edit into Synced', async () => {
  const remote = { ...model(), rosterTag: 'fixture-roster' };
  let settle;
  const api = {
    getProject: async (_id, known) =>
      known
        ? new Promise(resolve => {
            settle = resolve;
          })
        : structuredClone(remote),
    putProject: async () => {
      throw Error('Fixture transport unavailable');
    },
  };
  try {
    assert.equal(await attachSharedProject(api, 'project', 'alice'), true);
    for (let tries = 0; !settle && tries < 100; tries++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(typeof settle, 'function');
    rename('Unsent after poll began');
    await delay();
    assert.equal(sharedWorkspace.status, 'offline');
    settle(null);
    await delay();
    assert.equal(sharedWorkspace.status, 'offline');
    assert.equal(sharedWorkspace.dirty, true);
  } finally {
    leaveSharedProject({ discard: true });
  }
});
