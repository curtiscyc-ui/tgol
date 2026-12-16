import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { querySelectorAll: () => [] };
globalThis.window = {};
const { classTitle, receiveSchool, calendarEvents } = await import('../src/core/school.js');
const { D } = await import('../src/core/store.js');

test('class feed labels use generic codes, without needing a school-specific roster', () => {
  assert.equal(classTitle('09MA042'), 'Maths');
  assert.equal(classTitle('08ws'), 'Registration');
  assert.equal(classTitle('09XX042'), '09XX042');
  assert.equal(classTitle('Physics'), 'Physics');
  assert.equal(classTitle('Year 9 Workshop'), 'Year 9 Workshop');
});

test('timetable rows still render subjects, local aliases and unknown codes', () => {
  Object.assign(D(), { events: [], schoolCalendarId: 'fixture-study', subjectAliases: { Maths: 'Algebra' } });
  assert.equal(receiveSchool([['2030-05-10', '09:00', '09:45', '09MA042'], ['2030-05-10', '10:00', '10:45', '09XX042']]), true);
  assert.deepEqual(calendarEvents('fixture-study').map(x => x.title), ['Algebra', '09XX042']);
  assert.equal(receiveSchool([['wrong date', '09:00', '', '09MA042']]), false);
  assert.equal(calendarEvents('fixture-study').length, 2);
});
