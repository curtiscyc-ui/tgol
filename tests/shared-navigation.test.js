import test from 'node:test';
import assert from 'node:assert/strict';
import { bindSharedNavigation, goShared, renderShared } from '../src/core/shared-navigation.js';

test('shared navigation delegates to the boot-injected shell callbacks', () => {
  const calls = [];
  assert.throws(() => goShared('shared'), /not configured/);
  assert.throws(() => bindSharedNavigation({ go() {} }), /go and render/);
  bindSharedNavigation({
    go(...args) {
      calls.push(['go', ...args]);
      return 'routed';
    },
    render(...args) {
      calls.push(['render', ...args]);
      return 'rendered';
    },
  });
  assert.equal(goShared('project', { id: 'test', tab: 'board' }), 'routed');
  assert.equal(renderShared(), 'rendered');
  assert.deepEqual(calls, [['go', 'project', { id: 'test', tab: 'board' }], ['render']]);
});
