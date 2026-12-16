// Run locally with: node scripts/bench-shared-snapshot.mjs
// Synthetic data only. No browser/UI, network, database, or workspace storage.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { performance } from 'node:perf_hooks';
import { validateSharedSnapshot } from '../src/core/shared-project-schema.js';
import { extractSharedProject, projectSharedSnapshot } from '../src/core/shared-project-data.js';

const iterations = 100;
const warmUp = 20;
const members = [{ id: 'bench-owner', name: 'Synthetic Owner', role: 'owner' }];
const memberId = members[0].id;
const identities = new Map([[memberId, memberId]]);

function fixture(count) {
  const project = { id: 'bench-project', name: 'Synthetic project', key: 'QA', status: 'active', color: 'indigo', icon: 'folder' };
  const tasks = Array.from({ length: count }, (_, index) => ({
    id: 'task' + index,
    key: 'QA-' + (index + 1),
    project: project.id,
    title: 'Synthetic task ' + index,
    desc: 'd'.repeat(512),
    status: 'todo',
    priority: 'none',
    created: 1,
    updated: 1,
    order: index,
  }));
  return validateSharedSnapshot({ project, tasks, comments: [], labels: [], events: [] }, [memberId]);
}

function measure(action) {
  for (let i = 0; i < warmUp; i++) action();
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    action();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const pct = p => +times[Math.ceil(times.length * p) - 1].toFixed(3);
  return { p50ms: pct(0.5), p95ms: pct(0.95) };
}

const rows = [];
for (const tasks of [50, 500, 2000]) {
  const snapshot = fixture(tasks);
  const wire = JSON.stringify({ version: 1, role: 'owner', members, snapshot });
  const clean = projectSharedSnapshot(null, snapshot, members, memberId);
  const edited = globalThis.structuredClone(clean);
  edited.tasks[0].title += ' (edited)';
  const serialize = data => JSON.stringify(extractSharedProject(data, clean.projects[0].id, identities, { includeUnusedLabels: true }).snapshot);
  const parseAndProject = measure(() => projectSharedSnapshot(null, JSON.parse(wire).snapshot, members, memberId));
  const editCompare = measure(() => serialize(edited) === serialize(clean));
  rows.push({
    tasks,
    fullSnapshotBytes: Buffer.byteLength(wire),
    parseProjectP50ms: parseAndProject.p50ms,
    parseProjectP95ms: parseAndProject.p95ms,
    compareP50ms: editCompare.p50ms,
    compareP95ms: editCompare.p95ms,
  });
}
console.log(iterations + ' samples per operation after ' + warmUp + ' warmups. No traffic, rendering, database or pass/fail speed thresholds.');
console.table(rows);
