import { shiftDay, formatAmount } from './trackers.js';
import { addMonths, nextAnniversary, nextOccurrence, openItems, doneStatement } from './due.js';
import { comingWorkouts } from './workout.js';
import { DECISION, openDecisions } from './decisions.js';
import { EVENT, occurrences } from './events.js';
import { NOTE, shortened } from './notes.js';
import { PEOPLE_DETAILS, personList, namesOf } from './people.js';

export function hiddenKinds(saved) {
  try {
    const kinds = JSON.parse(saved);
    return new Set(Array.isArray(kinds) ? kinds : []);
  } catch {
    return new Set();
  }
}

function repeatDates(record, tracker, today, until) {
  const dates = [];
  let current = record;
  while (current.date <= until) {
    const { date, repeatDay } = nextOccurrence(current, tracker, today);
    current = { date, value: { ...current.value, repeatDay } };
    dates.push(date);
  }
  return dates;
}

// All-day events come before timed ones.
const byTimeThenName = (a, b) =>
  (a.value.time ?? '').localeCompare(b.value.time ?? '') || a.value.name.localeCompare(b.value.name);

// What is on each day of one month, by date. Open due items come first on every day.
export function calendarItems(records, { trackers, month, today, hidden = new Set() }) {
  const until = shiftDay(addMonths(month, 1), -1);
  const byDate = new Map();
  const add = (date, item) => {
    if (date < month || date > until || hidden.has(item.kind)) return;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(item);
  };
  const of = (trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);
  const due = trackers.filter(({ type }) => type === 'due');
  const isOn = (id) => trackers.some((tracker) => tracker.id === id);

  for (const tracker of due) {
    for (const open of openItems(records, tracker, today)) {
      add(open.date, { key: open.record.id, id: open.record.id, kind: tracker.id, open });
    }
  }
  for (const record of of(EVENT.id).sort(byTimeThenName)) {
    for (const { start, end } of occurrences(record, month, until)) {
      for (let date = start < month ? month : start; date <= end && date <= until; date = shiftDay(date, 1)) {
        add(date, { key: `event ${record.id}`, id: record.id, kind: EVENT.id, event: { record, start } });
      }
    }
  }
  for (const tracker of due) {
    for (const record of of(tracker.id)) {
      const { id, date, value } = record;
      const text = (key, line) => ({ key: `${key} ${id}`, id, kind: tracker.id, text: line });
      if (value.doneOn) {
        add(value.doneOn, text('done', doneStatement(tracker, value)));
      } else if (tracker.yearly) {
        const years = Number(month.slice(0, 4)) - Number(date.slice(0, 4));
        const anniversary = years >= 0 && addMonths(date, years * 12);
        if (anniversary && anniversary !== nextAnniversary(date, today)) add(anniversary, text('year', value.name));
      } else if (tracker.fromDueDate && value.repeat) {
        const line = [value.name, value.amount != null && formatAmount(value.amount), 'repeats'].filter(Boolean).join(', ');
        for (const repeated of repeatDates(record, tracker, today, until)) add(repeated, text('repeat', line));
      }
    }
  }
  if (isOn('people')) {
    const people = personList(records);
    const namedOn = new Map(of(PEOPLE_DETAILS.id).map(({ date, value }) => [date, value.people]));
    for (const { date, value } of of('people')) {
      const names = namesOf(namedOn.get(date), people);
      const text = `With ${value.join(', ')}${names.length ? `: ${names.join(', ')}` : ''}`;
      add(date, { key: 'people', kind: 'people', text });
    }
  }
  if (isOn('training')) {
    for (const { date, plans } of comingWorkouts(records, today, until)) {
      const names = plans.map(({ value }) => value.name).join(', ');
      add(date, { key: 'training', kind: 'training', text: `Planned workout: ${names}` });
    }
  }
  for (const { id, value } of openDecisions(of(DECISION.id))) {
    add(value.revisit, { key: id, id, kind: DECISION.id, text: `Revisit: ${value.decision}` });
  }
  // Only to-dos have these days.
  for (const { id, value: { due: dueOn, doneOn, text } } of of(NOTE.id)) {
    const date = doneOn ?? dueOn;
    if (date) add(date, { key: `todo ${id}`, id, kind: NOTE.id, text: `${doneOn ? 'Done: ' : ''}${shortened(text)}` });
  }
  return byDate;
}
