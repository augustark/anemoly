import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextOccurrence, nextAnniversary, addMonths, daysUntil, isClose, dueValue, planDone, planUndo,
  dueItems, dueStatement, doneStatement, comparisonStatement, budgetStatement,
} from '../app/due.js';
import { TRACKERS, formatAmount } from '../app/trackers.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

const tracker = (id) => TRACKERS.find((candidate) => candidate.id === id);
const AT = '2026-12-26T10:00:00.000Z';
const TODAY = '2026-12-26';
const record = (trackerId, date, value, id = 'r') => ({ id, trackerId, date, value, editedAt: AT });
const money = formatAmount;

test('next occurrence for every repeat, counted from the due date for bills and the done day otherwise', () => {
  const next = (id, repeat) => nextOccurrence(record(id, '2026-12-10', { name: 'x', repeat }), tracker(id), TODAY).date;
  const expected = {
    week: ['2026-12-17', '2027-01-02'],
    '2 weeks': ['2026-12-24', '2027-01-09'],
    month: ['2027-01-10', '2027-01-26'],
    '3 months': ['2027-03-10', '2027-03-26'],
    '6 months': ['2027-06-10', '2027-06-26'],
    year: ['2027-12-10', '2027-12-26'],
  };
  for (const [repeat, [bill, chore]] of Object.entries(expected)) {
    assert.equal(next('bills', repeat), bill, repeat);
    assert.equal(next('cleaning', repeat), chore, repeat);
  }
});

test('monthly repeat from the 31st does not drift', () => {
  let current = record('bills', '2027-01-31', dueValue({ name: 'Rent', repeat: 'month' }, '2027-01-31'));
  const dates = [];
  for (let index = 0; index < 4; index += 1) {
    const next = nextOccurrence(current, tracker('bills'), TODAY);
    dates.push(next.date);
    current = { ...current, date: next.date, value: { ...current.value, repeatDay: next.repeatDay } };
  }
  assert.deepEqual(dates, ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
});

test('leap day and year end', () => {
  assert.equal(addMonths('2028-02-29', 12), '2029-02-28');
  assert.equal(addMonths('2027-02-28', 12, 29), '2028-02-29');
  assert.equal(addMonths('2027-11-30', 3), '2028-02-29');
  assert.equal(addMonths('2027-01-01', -1), '2026-12-01');
});

test('next important date', () => {
  assert.equal(nextAnniversary('1990-12-26', TODAY), TODAY);
  assert.equal(nextAnniversary('1990-12-25', TODAY), '2027-12-25');
  assert.equal(nextAnniversary('1990-01-05', TODAY), '2027-01-05');
  assert.equal(nextAnniversary('2028-06-01', TODAY), '2028-06-01');
  assert.equal(nextAnniversary('2000-02-29', TODAY), '2027-02-28');
  assert.equal(nextAnniversary('2000-02-29', '2027-03-01'), '2028-02-29');
});

test('closeness at the lead boundary', () => {
  assert.equal(daysUntil('2027-01-02', TODAY), 7);
  assert.equal(isClose(7, 7), true);
  assert.equal(isClose(8, 7), false);
  const bills = [record('bills', '2027-01-02', { name: 'in' }, 'a'), record('bills', '2027-01-03', { name: 'out' }, 'b')];
  assert.deepEqual(dueItems(bills, [tracker('bills')], TODAY).map(({ record: { id } }) => id), ['a']);
});

test('statements', () => {
  const say = (id, name, date, amount) => dueStatement(tracker(id), { name, amount }, date, TODAY);
  const rent = `Rent, ${money(5000)},`;
  assert.equal(say('bills', 'Rent', TODAY, 5000), `${rent} is due today`);
  assert.equal(say('bills', 'Rent', '2026-12-27', 5000), `${rent} is due tomorrow`);
  assert.equal(say('bills', 'Rent', '2026-12-29', 5000), `${rent} is due in 3 days`);
  assert.equal(say('bills', 'Rent', '2026-12-25', 5000), `${rent} was due yesterday`);
  assert.equal(say('bills', 'Rent', '2026-12-23'), 'Rent was due 3 days ago');
  for (const id of ['checkups', 'cleaning', 'home-maintenance']) {
    assert.equal(say(id, 'Dentist', TODAY), 'Dentist is due today');
    assert.equal(say(id, 'Dentist', '2026-12-27'), 'Dentist is due tomorrow');
    assert.equal(say(id, 'Dentist', '2026-12-29'), 'Dentist is due in 3 days');
    assert.equal(say(id, 'Dentist', '2026-12-01'), 'Dentist is due');
  }
  assert.equal(say('catch-ups', 'Ana', TODAY), 'Catch up with Ana today');
  assert.equal(say('catch-ups', 'Ana', '2026-12-27'), 'Catch up with Ana tomorrow');
  assert.equal(say('catch-ups', 'Ana', '2026-12-29'), 'Catch up with Ana in 3 days');
  assert.equal(say('catch-ups', 'Ana', '2026-12-01'), 'Catch up with Ana');
  assert.equal(say('expirations', 'Passport', TODAY), 'Passport expires today');
  assert.equal(say('expirations', 'Passport', '2026-12-27'), 'Passport expires tomorrow');
  assert.equal(say('expirations', 'Passport', '2026-12-29'), 'Passport expires in 3 days');
  assert.equal(say('expirations', 'Passport', '2026-12-20'), 'Passport expired on 20 Dec');
  assert.equal(say('important-dates', "Ana's birthday", TODAY), "Ana's birthday is today");
  assert.equal(say('important-dates', "Ana's birthday", '2026-12-27'), "Ana's birthday is tomorrow");
  assert.equal(say('important-dates', "Ana's birthday", '2026-12-29'), "Ana's birthday is in 3 days");
  assert.equal(doneStatement(tracker('bills'), { name: 'Rent', amount: 5000 }), `${rent} paid`);
  assert.equal(doneStatement(tracker('checkups'), { name: 'Dentist' }), 'Dentist, done');
});

test('done creates one next occurrence, and undo removes it', () => {
  const open = record('bills', '2026-12-28', { name: 'Rent', repeat: 'month', repeatDay: 28, amount: 5000 });
  const [done, next] = planDone(open, tracker('bills'), TODAY, 'n');
  assert.deepEqual(done.value, { ...open.value, doneOn: TODAY, nextId: 'n' });
  assert.equal(next.date, '2027-01-28');
  assert.deepEqual(planDone(done, tracker('bills'), TODAY, 'again'), []);
  const [reopened, removed] = planUndo(done, next, TODAY);
  assert.deepEqual(reopened.value, open.value);
  assert.equal(removed.deleted, true);
  assert.deepEqual(planUndo(done, next, '2026-12-27'), []);
  assert.deepEqual(planUndo(done, { ...next, value: { ...next.value, doneOn: TODAY } }, TODAY), []);
  assert.equal(dueItems([done, next], [tracker('bills')], TODAY)[0].undoable, true);
});

test('edit keeps repeatDay until the date changes', () => {
  const previous = record('bills', '2027-02-28', { name: 'Rent', repeat: 'month', repeatDay: 31 });
  assert.equal(dueValue({ name: 'Rent', repeat: 'month' }, '2027-02-28', previous).repeatDay, 31);
  assert.equal(dueValue({ name: 'Rent', repeat: 'month' }, '2027-02-27', previous).repeatDay, 27);
  assert.deepEqual(dueValue({ name: 'x', repeat: 'week' }, TODAY), { name: 'x', repeat: 'week' });
});

const monthly = (trackerId, date, value) => record(trackerId, date, value, `${date}/${trackerId}`);
const spent = (date, amount) => record('spending', date, { amount, category: 'Food' }, `${date}${amount}`);

test('comparison with the previous month, across the year end', () => {
  const debt = (previous, current) =>
    comparisonStatement([monthly('debt', '2026-12-01', previous), monthly('debt', '2027-01-01', current)], '2027-01-01');
  assert.equal(debt(8000, 3000), `${money(5000)} lower than last month`);
  assert.equal(debt(0.1, 0.3), `${money(0.2)} higher than last month`);
  assert.equal(debt(5, 5), 'Same as last month');
  assert.equal(comparisonStatement([monthly('debt', '2026-11-01', 1), monthly('debt', '2027-01-01', 2)], '2027-01-01'), '');
});

test('budget left, over, carried, and bills counted by the month they were paid', () => {
  const limits = [monthly('budget', '2026-11-01', 20000)];
  const bills = [
    record('bills', '2026-11-28', { name: 'Rent', amount: 100, doneOn: '2026-12-02' }, 'a'),
    record('bills', '2026-12-05', { name: 'Net', amount: 40, doneOn: '2026-11-30' }, 'b'),
    record('bills', '2026-12-06', { name: 'Open', amount: 9 }, 'c'),
  ];
  const left = (spending, month, own = limits) => budgetStatement({ limits: own, spending, bills }, month).text;
  assert.equal(left([spent('2026-12-03', 0.1), spent('2026-12-04', 0.2)], '2026-12-01', [monthly('budget', '2026-12-01', 200)]), `${money(99.7)} left`);
  assert.equal(left([spent('2026-12-03', 200)], '2026-12-01', [monthly('budget', '2026-12-01', 200)]), `${money(100)} over the limit`);
  assert.equal(left([spent('2026-12-03', 100)], '2026-12-01', [monthly('budget', '2026-12-01', 200)]), `${money(0)} left`);
  assert.equal(left([], '2026-12-01'), `${money(19900)} left of ${money(20000)}, the limit from November 2026`);
  assert.deepEqual(budgetStatement({ limits, spending: [], bills: [] }, '2026-10-01'), { carried: null, text: '' });
});

test('due and monthly records survive a backup, and bad ones are rejected', () => {
  const entries = [
    record('bills', TODAY, { name: 'Rent', repeat: 'month', repeatDay: 26, amount: 5000, doneOn: TODAY, nextId: 'n' }, 'a'),
    record('important-dates', '1990-02-28', { name: 'Ana' }, 'b'),
    monthly('budget', '2026-12-01', 20000),
    monthly('savings', '2026-12-01', 0),
  ];
  const parse = (list) => parseBackup(JSON.stringify(buildBackup({ entries: list, settings: [] })));
  assert.deepEqual(parse(entries).entries, entries);
  assert.deepEqual(parse([record('bills', TODAY, { name: 'x', extra: 1 })]).entries[0].value, { name: 'x' });
  const bad = [
    { name: '' }, { name: 'x'.repeat(81) }, { name: 'x', repeat: 'day' }, { name: 'x', repeat: 'toString' },
    { name: 'x', repeatDay: 32 }, { name: 'x', repeatDay: 1.5 }, { name: 'x', amount: 0 }, { name: 'x', amount: 1.005 },
    { name: 'x', doneOn: '2026-02-30' }, { name: 'x', nextId: '' }, 'x',
  ];
  for (const value of bad) assert.deepEqual(parse([record('bills', TODAY, value)]), { error: DAMAGED }, JSON.stringify(value));
  for (const entry of [monthly('debt', '2026-12-02', 1), monthly('debt', '2026-12-01', -1), monthly('debt', '2026-12-01', 1.005)]) {
    assert.deepEqual(parse([entry]), { error: DAMAGED });
  }
});
