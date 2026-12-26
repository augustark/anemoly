import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PEOPLE_TRACKERS, planPerson, planRemovePerson, planNames, planClearingGroups, peopleDays, lastSeen, comingFor, pastFor,
  nextDate, namesOf, personList, withText,
} from '../app/people.js';
import { planDone, planUndo, dueValue } from '../app/due.js';
import { eventValue } from '../app/events.js';
import { usualWeekdays, readingsOf } from '../app/facts.js';
import { TRACKERS, shiftDay } from '../app/trackers.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const TODAY = '2026-12-26';
const AT = '2026-12-26T10:00:00.000Z';
const [time, catchUps] = PEOPLE_TRACKERS;
const bills = TRACKERS.find(({ id }) => id === 'bills');

const record = (trackerId, date, value, id = `${date}/${trackerId}`) => ({ id, trackerId, date, value, editedAt: AT });
const person = (id, name) => record('person', TODAY, { name }, id);
const restored = (...entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));

test('names are trimmed, limited and unique ignoring case; a rename keeps the day added', () => {
  const ana = record('person', '2026-01-01', { name: 'Ana' }, 'a');
  const plan = (change) => planPerson([ana], change, TODAY, 'new');
  assert.equal(plan({ name: ' ' }).error, 'Enter a name.');
  assert.equal(plan({ name: 'x'.repeat(41) }).error, 'Use at most 40 characters.');
  assert.equal(plan({ name: ' ANA ' }).error, 'There is already a person called Ana.');
  assert.deepEqual(plan({ name: ' Sam ' }).writes, [{ id: 'new', trackerId: 'person', date: TODAY, value: { name: 'Sam' } }]);
  assert.deepEqual(plan({ id: 'a', name: 'ana' }).writes, [{ id: 'a', trackerId: 'person', date: '2026-01-01', value: { name: 'ana' } }]);
  const [removed] = planRemovePerson([ana], 'a');
  assert.equal(planPerson([removed], { name: 'Ana' }, TODAY, 'new').error, undefined);
});

test('names without a group are ignored, stay with one group left, and go with the last', () => {
  const named = record('people-details', TODAY, { people: ['a'] });
  assert.equal(peopleDays([named], TODAY).size, 0);
  const two = record('people', TODAY, ['Family', 'Friends']);
  assert.deepEqual(peopleDays([two, named], TODAY).get(TODAY).ids, ['a']);
  assert.deepEqual(peopleDays([{ ...two, value: ['Family'] }, named], TODAY).get(TODAY).ids, ['a']);
  assert.deepEqual(planClearingGroups(time, TODAY, [named]).map(({ trackerId, deleted }) => [trackerId, deleted]),
    [['people', true], ['people-details', true]]);
  assert.equal(planNames(TODAY, [named], () => [])[0].deleted, true);
  assert.deepEqual(planNames(TODAY, [], () => []), []);
});

test('last seen is the later of a named day and a done catch-up, up to today', () => {
  const day = (date) => [record('people', date, ['Family']), record('people-details', date, { people: ['a'] })];
  const done = (doneOn, id) => record('catch-ups', doneOn, { name: 'x', people: ['a'], doneOn }, id);
  const event = record('event', '2026-12-25', { name: 'Party', people: ['a'] }, 'e');
  assert.equal(lastSeen([event], 'a', TODAY), null);
  assert.equal(lastSeen([...day('2026-12-03'), done('2026-12-01', 'c')], 'a', TODAY), '2026-12-03');
  assert.equal(lastSeen([...day('2026-12-03'), done('2026-12-10', 'c'), ...day('2026-12-30'), done('2026-12-31', 'd')], 'a', TODAY),
    '2026-12-10');
  const gone = { ...done('2026-12-20', 'g'), deleted: true };
  assert.equal(lastSeen([gone, ...day('2026-12-03')], 'a', TODAY), '2026-12-03');
});

test('a removed person is not shown, and the id is kept through an edit', () => {
  const people = personList([person('a', 'Ana'), { ...person('b', 'Bo'), value: null, deleted: true }]);
  assert.deepEqual(namesOf(['b', 'a', 'unknown'], people), ['Ana']);
  assert.equal(withText(['b'], people), '');
  const previous = record('catch-ups', TODAY, { name: 'x', people: ['b'] }, 'c');
  assert.deepEqual(dueValue({ name: 'y', people: ['b'] }, TODAY, previous), { name: 'y', people: ['b'] });
  assert.deepEqual(eventValue({ name: 'y', people: ['b'] }, TODAY), { name: 'y', people: ['b'] });
  assert.deepEqual(eventValue({ name: 'y', people: [] }, TODAY), { name: 'y' });
});

test('a catch-up no longer repeats, though one done before still undoes, and bills still repeat', () => {
  const open = record('catch-ups', TODAY, { name: 'Ana', repeat: 'month', repeatDay: 26, people: ['a'] }, 'c');
  const writes = planDone(open, catchUps, TODAY, 'n');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].value.nextId, undefined);
  assert.deepEqual(planUndo(writes[0], undefined, TODAY)[0].value, open.value);
  assert.deepEqual(dueValue({ name: 'Ana', repeat: '' }, TODAY, open), { name: 'Ana' });

  const oldDone = { ...open, value: { ...open.value, doneOn: TODAY, nextId: 'n' } };
  const next = record('catch-ups', '2027-01-26', open.value, 'n');
  const [reopened, removed] = planUndo(oldDone, next, TODAY);
  assert.deepEqual(reopened.value, open.value);
  assert.equal(removed.deleted, true);

  assert.equal(planDone(record('bills', TODAY, { name: 'Rent', repeat: 'month' }, 'b'), bills, TODAY, 'n').length, 2);
});

test('the next and past dates of a person', () => {
  const event = (id, date, value) => record('event', date, { name: id, people: ['a'], ...value }, id);
  const records = [
    event('weekly', '2026-12-07', { repeat: 'week' }),
    event('trip', '2026-12-24', { endDate: '2026-12-27' }),
    event('over', '2026-12-01'),
    event('other', '2027-01-01', { people: ['b'] }),
    record('catch-ups', '2027-01-05', { name: 'Call', people: ['a'] }, 'c'),
    record('catch-ups', '2026-12-09', { name: 'Old', people: ['a'], doneOn: '2026-12-10' }, 'd'),
    record('important-dates', '1990-01-02', { name: 'Birthday', people: ['a'] }, 'i'),
  ];
  const coming = comingFor(records, 'a', TODAY);
  assert.deepEqual(coming.events.map(({ record: { id }, date }) => [id, date]), [['trip', '2026-12-24'], ['weekly', '2026-12-28']]);
  assert.deepEqual(coming.catchUps.map(({ record: { id } }) => id), ['c']);
  assert.equal(coming.dates[0].date, '2027-01-02');
  assert.deepEqual(pastFor(records, 'a', TODAY).map(({ date }) => date),
    ['2026-12-21', '2026-12-14', '2026-12-10', '2026-12-07', '2026-12-01']);
  assert.deepEqual(nextDate([records.at(-1), records[4]], 'a', TODAY), { label: 'Birthday', date: '2027-01-02' });
  assert.equal(nextDate([], 'a', TODAY), null);
});

test('usual days for a group count from the first day of any group', () => {
  const day = (weeksAgo, groups) => record('people', shiftDay(TODAY, -7 * weeksAgo), groups);
  const readings = readingsOf([day(4, ['Friends']), day(2, ['Family']), day(1, ['Family'])], 'people', TODAY);
  const usual = (group) => usualWeekdays(readings, TODAY, (date) => Boolean(readings.get(date)?.includes(group)));
  assert.deepEqual(usual('Family'), [5]);
  assert.deepEqual(usual('Friends'), []);
});

test('people survive a backup, and an old repeating catch-up still restores', () => {
  const entries = [
    person('a', 'Ana'),
    record('people-details', TODAY, { people: ['a', 'gone'] }),
    record('catch-ups', TODAY, { name: 'x', people: ['a'] }, 'c'),
    record('important-dates', TODAY, { name: 'x', people: ['a'] }, 'i'),
    record('event', TODAY, { name: 'x', people: ['a'] }, 'e'),
    record('catch-ups', TODAY, { name: 'old', repeat: 'month', repeatDay: 26, doneOn: TODAY, nextId: 'n' }, 'o'),
  ];
  assert.deepEqual(restored(...entries).entries, entries);
});

test('damaged people records are refused', () => {
  const bad = [
    person('a', ' '), person('a', ' Ana'), person('a', 'x'.repeat(41)), person('a/b', 'Ana'),
    record('people-details', TODAY, {}), record('people-details', TODAY, { people: ['a'] }, 'x'),
    record('bills', TODAY, { name: 'x', people: ['a'] }, 'b'), record('cleaning', TODAY, { name: 'x', people: ['a'] }, 'b'),
    ...[[], ['a', 'a'], [''], [1], 'a', null].flatMap((people) => [
      record('people-details', TODAY, { people }),
      record('catch-ups', TODAY, { name: 'x', people }, 'c'),
      record('event', TODAY, { name: 'x', people }, 'e'),
    ]),
  ];
  for (const entry of bad) assert.deepEqual(restored(entry), { error: DAMAGED }, JSON.stringify(entry));
});

test('the People pages have addresses', async () => {
  // restbar.js, which the page modules reach, needs these as soon as it loads.
  const stub = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : stub()), apply: stub, construct: stub, set: () => true });
  for (const name of ['document', 'ResizeObserver', 'matchMedia', 'addEventListener']) globalThis[name] ??= stub();
  const { trackerPageFor } = await import('../app/trackerpage.js');
  for (const path of ['', '/time', '/patterns', '/person/a']) {
    assert.equal(trackerPageFor(`#/tracker/people${path}`)?.nav, 'people', path);
  }
  for (const path of ['/person', '/time/a', '/person/a/b']) assert.equal(trackerPageFor(`#/tracker/people${path}`), undefined, path);
});
