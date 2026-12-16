import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeComparisons, gradePercent } from '../src/core/grade-comparisons.js';

const result = (date, extra = {}) => ({ date, subject: 'Maths', name: 'Quiz', score: 8, total: 10, ...extra });

test('does not infer improvement from a matching title or unrelated same-subject grades', () => {
  const previous = result('2026-12-12', { topic: 'Areas' });
  const recent = result('2026-12-14', { topic: 'Graphs' });
  assert.equal(gradeComparisons([recent, previous]).has(recent), false);
});

test('same-topic history gives context without reporting a point change', () => {
  const previous = result('2026-12-10', { topic: ' Graphs ', name: 'Short Quiz' });
  const other = result('2026-12-11', { topic: 'Rates' });
  const recent = result('2026-12-12', { topic: 'graphs', comparisonGroup: 'Paper A', name: 'Long test' });
  assert.deepEqual(gradeComparisons([recent, previous, other]).get(recent), { type: 'topic', previous });
});

test('only explicitly grouped same-subject results produce a percentage-point comparison', () => {
  const previous = result('2026-12-10', { comparisonGroup: ' Paper   A ', topic: 'Rates' });
  const otherSubject = result('2026-12-11', { subject: 'Physics', comparisonGroup: 'Paper A', score: 10 });
  const recent = result('2026-12-12', { comparisonGroup: 'paper a', score: 17, total: 20 });
  assert.deepEqual(gradeComparisons([recent, previous, otherSubject]).get(recent), { type: 'group', previous, delta: 5 });
});

test('same-day ties and invalid results do not manufacture a trend', () => {
  const first = result('2026-12-12', { topic: 'Rates' });
  const second = result('2026-12-12', { topic: 'Rates', score: 9 });
  const next = result('2026-12-13', { topic: 'Rates' });
  assert.equal(gradeComparisons([first, second, next]).size, 0);
  assert.equal(gradePercent({ score: '', total: 5 }), null);
  assert.equal(gradePercent({ score: 6, total: 5 }), null);
  assert.equal(gradePercent({ score: 0, total: 5 }), 0);
  assert.equal(gradePercent({ score: 7, total: 12 }), 58.3);
});
