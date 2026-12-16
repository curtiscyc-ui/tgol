import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';

globalThis.document = { querySelectorAll: () => [] };
globalThis.window = {};

const { seed } = await import('../src/data/seed.js');
const { makePortableBackup, readPortableBackup, restoreBrowser } = await import('../src/core/portable-backup.js');
const { extractSharedProject } = await import('../src/core/shared-project-data.js');
const { STORE_KEY } = await import('../src/core/store.js');

test('a private attachment survives portable backup and is excluded from the shared snapshot and preview', () => {
  const data = seed();
  const privateBytes = Buffer.from([0x00, 0x41, 0xff, 0x0a, 0x80]);
  const attachment = {
    id: 'fixture-local-attachment',
    name: 'fixture-private-attachment.txt',
    type: 'text/plain',
    size: '5 B',
    by: data.me,
    at: 1,
    contentBase64: privateBytes.toString('base64'),
    bytes: privateBytes.length,
  };
  const task = {
    id: 'fixture-task',
    project: data.projects[0].id,
    title: 'Fixture task',
    status: 'todo',
    subtasks: [],
    deps: [],
    attachments: [attachment],
  };
  data.tasks.push(task);
  const baselineOmissions = extractSharedProject({ ...data, tasks: [{ ...task, attachments: [] }] }, task.project).omitted.attachments;
  const shared = extractSharedProject(data, task.project);
  assert.equal(shared.omitted.attachments, baselineOmissions + 1);
  assert.equal(shared.snapshot.tasks[0].title, task.title);
  assert.equal('attachments' in shared.snapshot.tasks[0], false);
  assert.equal(JSON.stringify(shared).includes(attachment.name), false);
  assert.equal(JSON.stringify(shared).includes(attachment.contentBase64), false);

  const envelope = makePortableBackup({ workspaceVersion: 1, savedAt: 1, data }, null);
  const restored = readPortableBackup(JSON.stringify(envelope));
  const imported = restored.workspace.data.tasks[0].attachments[0];
  assert.deepEqual(imported, attachment);
  assert.deepEqual(Buffer.from(imported.contentBase64, 'base64'), privateBytes);
  assert.equal(data.tasks[0].attachments[0], attachment);

  const previous = JSON.stringify({ workspaceVersion: 1, savedAt: 2, data: seed() });
  const storage = new Map([[STORE_KEY, previous]]);
  let writes = 0;
  const browser = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => {
      writes++;
      storage.set(key, value);
    },
  };
  assert.throws(() => restoreBrowser(browser, restored, () => 'fixture-restore'), /desktop app/i);
  assert.equal(writes, 0);
  assert.deepEqual([...storage], [[STORE_KEY, previous]]);
});
