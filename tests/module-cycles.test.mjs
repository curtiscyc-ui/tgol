import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { findCycles } from '../scripts/module-cycle-lib.mjs';

test('cycle audit reports all edges in SCCs, including self loops but not outgoing bridges', () => {
  const graph = new Map(
    Object.entries({
      a: ['b', 'd'],
      b: ['a', 'c'],
      c: ['a'],
      d: ['d', 'e'],
      e: [],
    }).map(([node, edges]) => [node, new Set(edges)]),
  );
  assert.deepEqual(findCycles(graph), [
    {
      modules: ['a', 'b', 'c'],
      edges: [
        ['a', 'b'],
        ['b', 'a'],
        ['b', 'c'],
        ['c', 'a'],
      ],
    },
    { modules: ['d'], edges: [['d', 'd']] },
  ]);
});

test('production static module cycles match the reviewed debt baseline', () => {
  const cli = fileURLToPath(new URL('../scripts/module-cycles.mjs', import.meta.url));
  execFileSync(process.execPath, [cli], { stdio: 'pipe' });
});
