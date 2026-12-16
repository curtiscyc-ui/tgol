import console from 'node:console';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';
import { findCycles, scanModules } from './module-cycle-lib.mjs';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const graph = scanModules(root);
const components = findCycles(graph);
if (process.argv[2] === '--snapshot') {
  console.log(JSON.stringify({ version: 1, components }, null, 2));
} else if (process.argv.length > 2) {
  throw new Error('Usage: node scripts/module-cycles.mjs [--snapshot]');
} else {
  const baseline = JSON.parse(readFileSync(new URL('./module-cycle-baseline.json', import.meta.url), 'utf8'));
  if (baseline.version !== 1 || !Array.isArray(baseline.components)) throw new Error('Invalid cycle baseline.');
  const keys = input => new Set(input.flatMap(c => c.edges.map(([from, to]) => from + ' -> ' + to)));
  const expected = keys(baseline.components);
  const actual = keys(components);
  console.log('Static ESM module graph: ' + graph.size + ' modules, ' + components.length + ' cyclic component(s), ' + actual.size + ' cyclic edge(s).');
  for (const c of components) console.log(c.modules.length + ' module(s), ' + c.edges.length + ' edge(s): ' + c.modules.join(', '));
  const added = [...actual].filter(edge => !expected.has(edge));
  const removed = [...expected].filter(edge => !actual.has(edge));
  if (added.length) console.error('New cyclic edge(s):\n' + added.join('\n'));
  if (removed.length) console.error('Remove resolved edge(s) from the reviewed baseline:\n' + removed.join('\n'));
  if (added.length || removed.length) process.exitCode = 1;
}
