import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSharedProject, projectSharedSnapshot } from '../src/core/shared-project-data.js';
import { validateSharedSnapshot } from '../src/core/shared-project-schema.js';

function fixture() {
  return {
    schoolCalendarId: 'share',
    prefs: { token: 'MY-SECRET' },
    sessions: [{ token: 'MY-SECRET' }],
    projects: [
      {
        id: 'share',
        key: 'S',
        name: 'Shared fixture',
        layoutKind: 'build',
        extraSections: [{ id: 'sec_1', name: 'Research' }],
        ownerEmail: 'MY-SECRET',
        extraLists: [{ id: 'list_x', name: 'Doing', privateMemo: 'MY-SECRET' }],
      },
      { id: 'other', name: 'MY-SECRET' },
    ],
    members: [{ id: 'local', name: 'MY-SECRET' }],
    customLabels: [
      { id: 'label_1', name: 'Roadmap', c: '#123456' },
      { id: 'label_2', name: 'MY-SECRET' },
    ],
    tasks: [
      {
        id: 'one',
        project: 'share',
        key: 'S-1',
        status: 'list_x',
        section: 'sec_1',
        assignee: 'local',
        title: 'A',
        desc: '<p>Alpha &amp; Beta</p><p>Other</p>',
        labels: ['label_1', 'design'],
        deps: ['two', 'other_task'],
        subject: 'MY-SECRET',
        recur: 'Monthly',
        attachments: [{ name: 'MY-SECRET' }],
        subtasks: [{ id: 'nested', title: 'Subtask', assignee: 'unmapped', done: true }],
      },
      { id: 'two', project: 'share', key: 'S-2', title: 'B', assignee: 'unmapped' },
      { id: 'other_task', project: 'other', title: 'MY-SECRET' },
    ],
    comments: [
      { id: 'a', task: 'one', by: 'local', text: 'Looks good', re: { ok: ['private-identity'] } },
      { id: 'b', task: 'two', by: 'unmapped', text: 'Done' },
      { id: 'c', task: 'other_task', by: 'private-identity', text: 'MY-SECRET' },
    ],
    events: [
      { id: 'meeting', project: 'share', title: 'Review', date: '2028-02-29', time: '09:00', end: '10:00' },
      { id: 'school-test', project: 'share', title: 'MY-SECRET', date: '2027-01-01', time: '09:00', teacher: 'MY-SECRET' },
    ],
    files: [{ id: 'f', project: 'share', secret: 'MY-SECRET' }],
  };
}
test('extracts only selected project data and never mutates source; dependencies/identity omissions disclose only counts', () => {
  const source = fixture(),
    before = structuredClone(source);
  const { snapshot, omitted } = extractSharedProject(source, 'share', new Map([['local', 'server-one']]));
  assert.deepEqual(source, before);
  assert.equal(snapshot.project.extraLists[0].name, 'Doing');
  assert.equal(snapshot.tasks[0].desc, 'Alpha & Beta\nOther');
  assert.equal(snapshot.tasks[0].assignee, 'server-one');
  assert.equal(snapshot.tasks[0].subtasks[0].assignee, null);
  assert.equal(snapshot.tasks[1].assignee, null);
  assert.deepEqual(snapshot.tasks[0].deps, ['two']);
  assert.deepEqual(snapshot.tasks[0].labels, ['label_1', 'design']);
  assert.deepEqual(
    snapshot.comments.map(c => c.by),
    ['server-one', null],
  );
  assert.equal(snapshot.events.length, 1);
  assert.equal(omitted.assignees, 2);
  assert.equal(omitted.commentAuthors, 1);
  assert.equal(omitted.crossProjectDependencies, 1);
  assert.equal(omitted.attachments, 1);
  assert.equal(omitted.files, 1);
  assert.equal(omitted.commentsReactions, 1);
  assert.equal(omitted.recurrence, 1);
  assert.ok(omitted.calendarFeeds > 0);
  assert.ok(!JSON.stringify({ snapshot, omitted }).includes('MY-SECRET'));
  assert.ok(!JSON.stringify({ snapshot, omitted }).includes('private-identity'));
  assert.ok(!JSON.stringify({ snapshot, omitted }).includes('other_task'));
});
test('server validation strips unrecognized fields, requires authorized member IDs and enforces valid scoped links', () => {
  const base = extractSharedProject(fixture(), 'share', { local: 'server-one' }).snapshot;
  const dirty = structuredClone(base);
  dirty.workspace = { name: 'MY-SECRET' };
  dirty.tasks[1].attachments = [{ name: 'MY-SECRET' }];
  dirty.events[0].teacher = 'MY-SECRET';
  assert.deepEqual(validateSharedSnapshot(dirty, ['server-one']), base);
  assert.throws(() => validateSharedSnapshot(base, []), /assignee/);
  const wrong = structuredClone(base);
  wrong.tasks[1].deps = ['outside'];
  assert.throws(() => validateSharedSnapshot(wrong, ['server-one']), /dependency target/);
  wrong.tasks[1].deps = [];
  wrong.comments[1].by = 'outside';
  assert.throws(() => validateSharedSnapshot(wrong, ['server-one']), /comment author/);
  wrong.comments[1].by = null;
  wrong.events[0].date = '2027-02-29';
  assert.throws(() => validateSharedSnapshot(wrong, ['server-one']), /event date/);
});
test('projection is isolated and accepted server text is treated as text, not markup', () => {
  const base = extractSharedProject(fixture(), 'share', { local: 'server-one' }).snapshot;
  base.tasks[0].desc = '2 < 3 & 5 > 4';
  const members = [{ id: 'server-one', name: 'Owner', role: 'owner', email: 'MY-SECRET' }];
  const data = projectSharedSnapshot(null, base, members, 'server-one');
  assert.equal(data.tasks[0].desc, '<p>2 &lt; 3 &amp; 5 &gt; 4</p>');
  assert.equal(data.projects.length, 1);
  assert.equal(data.me, 'server-one');
  assert.equal(data.projects[0].lead, 'server-one');
  assert.deepEqual(data.files, []);
  assert.deepEqual(data.comments[1].re, {});
  assert.equal(data.comments[1].by, null);
  assert.ok(!JSON.stringify(data).includes('MY-SECRET'));
  assert.equal(extractSharedProject(data, 'share', { 'server-one': 'server-one' }).snapshot.tasks[0].desc, base.tasks[0].desc);
  assert.throws(() => projectSharedSnapshot(null, base, members, 'other'), /current shared member/);
});
test('empty sharing works; local export omits unused labels, projection updates may retain them', () => {
  const source = { projects: [{ id: 'new', key: 'NEW', name: 'Fresh project' }], customLabels: [{ id: 'create', name: 'Created label' }], tasks: [] };
  const { snapshot } = extractSharedProject(source, 'new');
  assert.deepEqual(snapshot.tasks, []);
  assert.deepEqual(snapshot.labels, []);
  assert.equal(extractSharedProject(source, 'new', {}, { includeUnusedLabels: true }).snapshot.labels[0].name, 'Created label');
});
