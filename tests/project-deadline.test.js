import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Use a disposable workspace and stub only the browser and Vite surfaces.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'virtual:icons') return { url: 'data:text/javascript,export const ICONS = {}', shortCircuit: true };
    return next(specifier, context);
  },
});
globalThis.window = {};
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };

const { createProject, IN } = await import('../src/actions/actions.js');
const { S } = await import('../src/core/store.js');
const { dOff } = await import('../src/core/utils.js');
hooks.deregister();

test('new project preserves a cleared target date and defaults only for omitted dates', () => {
  const form = { name: 'Sample project', projectType: 'blank', lead: S.data.me };
  S.ui.pform = { ...form, due: dOff(30) };
  IN.pform({ dataset: { f: 'due' }, value: '' });
  assert.equal(createProject(S.ui.pform).due, '');
  assert.equal(createProject({ ...form, due: null }).due, null);
  assert.equal(createProject({ ...form, due: '2030-04-15' }).due, '2030-04-15');
  assert.equal(createProject(form).due, dOff(30));
});
