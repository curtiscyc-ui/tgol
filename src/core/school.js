import { D } from './store.js';

const subjectNames = Object.freeze({
  HI: 'History', MA: 'Maths', CY: 'Chemistry', EN: 'English', EC: 'Economics', WS: 'Registration',
});

// Class feeds may supply a plain subject name or a year/subject/group code.
// Keep unknown codes intact so custom and imported timetables still work.
export function classTitle(code) {
  const codePattern = /^(?:[0-9]{1,2})([A-Z]{2})(?:[0-9]{3})?$/i;
  const subject = codePattern.exec(code.trim())?.[1].toUpperCase();
  return subject && Object.hasOwn(subjectNames, subject) ? subjectNames[subject] : code;
}
let school = [];
export function calendarEvents(project) {
  const local = D().events.filter(e => (!project || e.project === project) && D().projects.some(p => p.id === e.project));
  return project && project === D().schoolCalendarId
    ? local.concat(school.filter(x => !D().hiddenLessons?.[x.id]).map(x => ({ ...x, project, title: D().subjectAliases?.[x.title] || x.title })))
    : local;
}
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^(?:[01]?\d|2[0-3]):[0-5]\d$/;
function validRow(row) {
  if (!Array.isArray(row)) return false;
  const [date, time, end, code] = row;
  return (
    typeof date === 'string' &&
    datePattern.test(date) &&
    typeof time === 'string' &&
    timePattern.test(time) &&
    (end == null || end === '' || (typeof end === 'string' && timePattern.test(end))) &&
    typeof code === 'string' &&
    !!code.trim()
  );
}
export function receiveSchool(rows) {
  if (!Array.isArray(rows) || !rows.every(validRow)) return false;
  school = rows.map(([date, time, end, code, room, period, teacher]) => ({
    id: 'school-' + date + '-' + time.replace(':', ''),
    date,
    time,
    end: end || '',
    code,
    room,
    period,
    teacher,
    title: classTitle(code),
  }));
  return true;
}
