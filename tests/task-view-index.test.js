import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarItemsByDate, commentCounts, itemsById } from '../src/core/task-view-index.js';

test('comment counts match per-task filters, including zero and a new render after mutation', () => {
  const rows = [{ task: 'a' }, { task: 'b' }, { task: 'a' }, { task: 'x' }];
  const cached = commentCounts(rows);
  for (const id of ['a', 'b', 'x', 'none']) assert.equal(cached.get(id) || 0, rows.filter(c => c.task === id).length);
  rows.push({ task: 'a' });
  assert.equal(commentCounts(rows).get('a'), 3);
  assert.equal(cached.get('a'), 2);
});

test('task index preserves workspace-wide dependencies and first-match legacy semantics', () => {
  const other = { id: 'external', project: 'p2', title: 'Outside current view' };
  const duplicate = { id: 'external', project: 'p1', title: 'Ignored duplicate' };
  assert.equal(itemsById([other, duplicate]).get('external'), other);
  assert.equal(itemsById([other]).get('missing'), undefined);
  other.title = 'Renamed';
  assert.equal(itemsById([other]).get('external').title, 'Renamed');
  assert.equal(itemsById([]).get('external'), undefined);
});

test('calendar indexes only visible days, preserving event priority, overflow counts and task order after a move', () => {
  const dates = ['2030-04-30', '2030-05-01', '2030-05-02'];
  const events = [
    { id: 'a', date: dates[1] },
    { id: 'b', date: dates[1] },
    { id: 'c', date: '2030-06-10' },
  ];
  const tasks = [
    { id: 'one', due: dates[1] },
    { id: 'two', due: dates[1] },
    { id: 'later', due: '2030-05-20' },
    { id: 'unscheduled', due: null },
  ];
  const before = calendarItemsByDate(dates, events, tasks);
  assert.deepEqual([...before.keys()], dates);
  assert.deepEqual(before.get(dates[2]), []);
  assert.deepEqual(before.get(dates[1]), [{ ev: events[0] }, { ev: events[1] }, { t: tasks[0] }, { t: tasks[1] }]);
  tasks[0].due = dates[0];
  const after = calendarItemsByDate(dates, events, tasks);
  assert.deepEqual(after.get(dates[0]), [{ t: tasks[0] }]);
  assert.deepEqual(after.get(dates[1]), [{ ev: events[0] }, { ev: events[1] }, { t: tasks[1] }]);
  assert.equal(before.get(dates[1]).length, 4);
});

test('a six-week calendar reads each event and task date once', () => {
  const dates = Array.from({ length: 42 }, (_, i) => new Date(Date.UTC(2030, 2, i + 1)).toISOString().slice(0, 10));
  let reads = 0;
  const rows = field =>
    dates.map(date => ({
      get [field]() {
        reads++;
        return date;
      },
    }));
  const indexed = calendarItemsByDate(dates, rows('date'), rows('due'));
  assert.equal(reads, dates.length * 2);
  for (const date of dates) assert.equal(indexed.get(date).length, 2);
});
