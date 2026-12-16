import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import test from 'node:test';

globalThis.window = {};
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { activeElement: null, querySelectorAll: () => [] };
const { D, S, save } = await import('../src/core/store.js');
const { bindSharedNavigation } = await import('../src/core/shared-navigation.js');
const { attachSharedProject, sharedWorkspace, leaveSharedProject } = await import('../src/core/shared-workspace.js');

for (const queued of [false, true]) {
  test('a save refreshes the assignable roster without resetting ' + (queued ? 'a queued edit' : 'an open editor'), async () => {
    let remote = {
      version: 1,
      role: 'owner',
      rosterTag: 'first',
      members: [{ id: 'owner', name: 'Synthetic owner', role: 'owner' }],
      snapshot: {
        project: { id: 'project', name: 'Synthetic project', key: 'P', color: 'indigo', status: 'active' },
        tasks: [{ id: 'task', key: 'P-1', title: 'Original title', status: 'todo', priority: 'none' }],
      },
    };
    const writes = [];
    const api = {
      getProject: async (_id, known) => (known?.version === remote.version && known.roster === remote.rosterTag ? null : structuredClone(remote)),
      putProject: async (_id, body) =>
        new Promise(resolve => {
          writes.push(() => {
            assert.equal(body.version, remote.version);
            remote = { ...remote, version: remote.version + 1, snapshot: body.snapshot };
            resolve(structuredClone(remote));
          });
        }),
    };
    let redraws = 0;
    bindSharedNavigation({
      go() {},
      render() {
        redraws++;
      },
    });
    try {
      assert.equal(await attachSharedProject(api, 'project', 'owner'), true);
      S.ui.pop = 'assignee';
      const beforeEdit = redraws;
      D().tasks[0].title = 'First saved title';
      save();
      if (queued) {
        D().tasks[0].title = 'Second saved title';
        save();
      }
      assert.equal(writes.length, 1);
      remote = {
        ...remote,
        rosterTag: 'joined',
        members: [...remote.members, { id: 'teammate', name: 'Synthetic teammate', role: 'editor' }],
      };
      writes[0]();
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(
        D().members.map(m => m.id),
        ['owner', 'teammate'],
      );
      assert.deepEqual(D().projects[0].members, ['owner', 'teammate']);
      assert.equal(redraws, beforeEdit);
      assert.equal(S.ui.pop, 'assignee');
      if (queued) {
        assert.equal(D().tasks[0].title, 'Second saved title');
        assert.equal(writes.length, 2);
        writes[1]();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(remote.snapshot.tasks[0].title, 'Second saved title');
      }
      assert.equal(sharedWorkspace.status, 'synced');
      assert.equal(sharedWorkspace.dirty, false);
    } finally {
      if (sharedWorkspace.status === 'saving') {
        writes.at(-1)?.();
        await new Promise(resolve => setImmediate(resolve));
      }
      leaveSharedProject({ discard: true });
    }
  });
}
