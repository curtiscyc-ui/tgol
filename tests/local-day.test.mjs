import assert from 'node:assert/strict';
import { env } from 'node:process';
import { test } from 'node:test';

test('refreshes once on local midnight and after a multi-day resume', async () => {
  env.TZ = 'America/New_York';
  globalThis.document = { querySelectorAll: () => [] };
  const { watchLocalDay, iso, relDate, dOff } = await import('../src/core/utils.js');
  let now = new Date(2027, 2, 13, 23, 59, 59, 900);
  let seq = 0;
  const pending = new Map();
  const changes = [];
  const watch = watchLocalDay((a, b) => changes.push([iso(a), iso(b)]), {
    now: () => now,
    arm: (fn, delay) => (pending.set(++seq, { fn, delay }), seq),
    disarm: i => pending.delete(i),
  });
  changes.length = 0;
  assert.equal([...pending.values()][0].delay, 100);
  now = new Date(2027, 2, 14, 0);
  [...pending.values()][0].fn();
  assert.deepEqual(changes, [['2027-03-13', '2027-03-14']]);
  assert.equal([...pending.values()][0].delay, 23 * 60 * 60 * 1000);
  assert.equal(relDate('2027-03-14'), 'Today');
  now = new Date(2027, 2, 14, 19);
  watch.check();
  assert.equal(changes.length, 1);
  assert.equal(pending.size, 1);
  now = new Date(2027, 2, 17, 8);
  watch.check();
  assert.deepEqual(changes.at(-1), ['2027-03-14', '2027-03-17']);
  assert.equal(dOff(1), '2027-03-18');
  assert.equal(relDate('2027-03-16'), 'Yesterday');
  watch.stop();
  assert.equal(pending.size, 0);
});
