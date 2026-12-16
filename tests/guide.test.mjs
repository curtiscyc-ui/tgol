import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guideStep } from '../src/features/guide.js';

const board = { id: 'p1' };
const study = { id: 'p2' };
const task = { id: 't1', project: 'p1', status: 'todo' };

test('guide uses real tasks and follows the focused task into the right project', () => {
  const projects = [board, study];
  assert.deepEqual(guideStep(projects, [], []), { step: 1, action: 'newTask', project: board });
  const tasks = [task, { ...task, project: 'p2', id: 't2' }];
  assert.deepEqual(guideStep(projects, tasks, []), { step: 2, action: 'pickFocus' });
  assert.deepEqual(guideStep(projects, tasks, ['t2']), { step: 3, action: 'board', project: study });
  assert.equal(guideStep(projects, tasks, ['removed']).step, 2);
});

test('guide avoids unavailable projects, closed tasks and stale focus entries', () => {
  assert.equal(guideStep([], [], []).action, 'newProject');
  for (const patch of [{ archived: true }, { status: 'done' }, { project: 'missing' }])
    assert.equal(guideStep([board], [{ ...task, ...patch }], ['t1']).action, 'newTask');
});
