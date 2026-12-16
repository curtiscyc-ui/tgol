import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';

const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve('eslint/package.json'))('espree');
const JS = /\.(?:m?js)$/;
const portable = path => path.split(sep).join('/');
const sorted = xs => [...xs].sort();

function files(directory) {
  return readdirSync(directory, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap(entry => {
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? files(path) : entry.isFile() && JS.test(entry.name) ? [path] : [];
    });
}

export function scanModules(root) {
  const absolute = files(root);
  const available = new Set(absolute);
  const graph = new Map();
  for (const path of absolute) {
    const from = portable(relative(root, path));
    const edges = new Set();
    const ast = parse(readFileSync(path, 'utf8'), { sourceType: 'module', ecmaVersion: 'latest' });
    for (const node of ast.body) {
      if (!['ImportDeclaration', 'ExportAllDeclaration', 'ExportNamedDeclaration'].includes(node.type)) continue;
      const specifier = node.source?.value;
      if (typeof specifier !== 'string' || !/^\.{1,2}\//.test(specifier)) continue;
      const target = resolve(dirname(path), specifier);
      const internal = [target, target + '.js', target + '.mjs', resolve(target, 'index.js')].find(p => available.has(p));
      if (internal) edges.add(portable(relative(root, internal)));
      else if (JS.test(target)) throw new Error('Unresolved static local JavaScript reference: ' + from + ' -> ' + specifier);
    }
    graph.set(from, edges);
  }
  return graph;
}

// Tarjan's algorithm: a directed edge is cyclic exactly when both endpoints are in the same
// multi-module strongly connected component, or when it imports itself.
export function findCycles(graph) {
  let next = 0;
  const indices = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const components = [];
  function visit(node) {
    indices.set(node, next);
    low.set(node, next++);
    stack.push(node);
    onStack.add(node);
    for (const target of graph.get(node)) {
      if (!graph.has(target)) throw new Error('Unknown graph node: ' + target);
      if (!indices.has(target)) {
        visit(target);
        low.set(node, Math.min(low.get(node), low.get(target)));
      } else if (onStack.has(target)) low.set(node, Math.min(low.get(node), indices.get(target)));
    }
    if (low.get(node) !== indices.get(node)) return;
    const component = [];
    let popped;
    do {
      popped = stack.pop();
      onStack.delete(popped);
      component.push(popped);
    } while (popped !== node);
    if (component.length > 1 || graph.get(node).has(node)) components.push(sorted(component));
  }
  for (const node of sorted(graph.keys())) if (!indices.has(node)) visit(node);
  return components
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(modules => {
      const bucket = new Set(modules);
      const edges = modules.flatMap(from =>
        sorted(graph.get(from))
          .filter(to => bucket.has(to))
          .map(to => [from, to]),
      );
      return { modules, edges };
    });
}
