import test from 'node:test';
import assert from 'node:assert/strict';
import { A, BLUR, DBL, IN, KEY } from '../src/actions/dispatch-registry.js';

test('passive dispatch tables have no boot-time registrations and share references with late imports', async () => {
  const tables = [A, IN, KEY, DBL, BLUR];
  assert.equal(new Set(tables).size, 5);
  for (const table of tables) assert.deepEqual(Object.keys(table), []);
  const marker = Symbol('late registration');
  const value = () => 'fixture';
  A[marker] = value;
  const consumer = await import('../src/actions/dispatch-registry.js');
  assert.equal(consumer.A[marker], value);
  for (const table of tables.slice(1)) assert.equal(table[marker], undefined);
  delete A[marker];
});
