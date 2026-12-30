import { shiftDay, formatAmount } from './trackers.js';
import { addMonths, nextAnniversary, nextOccurrence, openItems, doneStatement } from './due.js';
import { WORKOUT, comingWorkouts } from './workout.js';
import { DECISION, openDecisions } from './decisions.js';
import { EVENT, occurrences, lengthInDays, clockOf } from './events.js';
import { NOTE, shortened } from './notes.js';
import { PEOPLE_DETAILS, personList, namesOf } from './people.js';
import { readingsByDate } from './conditions.js';
import { withWeightUnit } from './units.js';

export const VIEWS = ['day', 'week', 'month', 'list'];
export const SORTS = { earliest: 'Earliest first', latest: 'Latest first', tracker: 'By tracker' };
const DEFAULT_OPTIONS = { view: 'month', sort: 'earliest', history: false };

export function calendarOptions(saved) {
  try {
    const { view, sort, history } = JSON.parse(saved);
    return {
      view: VIEWS.includes(view) ? view : DEFAULT_OPTIONS.view,
      sort: Object.hasOwn(SORTS, sort) ? sort : DEFAULT_OPTIONS.sort,
      history: history === true,
    };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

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

// The past readings of the shown days. A habit's kind is the tracker that switches it.
function historyItems({ trackers, records }, from, until, today) {
  const last = until < today ? until : today;
  const inMonth = records.filter(({ date, deleted }) => !deleted && date >= from && date <= last);
  return trackers.flatMap((tracker) => {
    const entries = inMonth.filter(({ trackerId }) => trackerId === tracker.id);
    return readingsByDate(withWeightUnit(tracker, records), entries).map(({ date, text }, index) => ({
      date,
      item: {
        key: `history ${tracker.id} ${index}`, kind: tracker.switchId ?? tracker.id, reading: true,
        text: `${tracker.label}: ${shortened(text)}`,
      },
    }));
  });
}

const USUAL_FROM = 5;

// The middle start time of the last few workouts, so one odd day does not move it.
export function usualTime(records) {
  const started = records
    .filter(({ trackerId, deleted, value }) => trackerId === WORKOUT.id && !deleted && value.startedAt)
    .map(({ value }) => new Date(value.startedAt))
    .sort((a, b) => b - a)
    .slice(0, USUAL_FROM)
    .map((at) => at.getHours() * 60 + at.getMinutes())
    .sort((a, b) => a - b);
  if (!started.length) return undefined;
  const minutes = started[Math.floor((started.length - 1) / 2)];
  const two = (number) => String(number).padStart(2, '0');
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

export const DUE_NAMES = {
  checkups: 'Checkup', 'catch-ups': 'Catch-up', 'important-dates': 'Important date',
  'home-maintenance': 'Home maintenance', bills: 'Bill', cleaning: 'Cleaning', expirations: 'Expiration',
};

const timeRange = (time, endTime) => [time, endTime].filter(Boolean).map(clockOf).join(' to ');

function describeDue({ record, tracker }, done) {
  const { name, amount, time, skipped, people } = record.value;
  const type = DUE_NAMES[tracker.id] ?? tracker.label;
  const state = done && (skipped ? 'skipped' : tracker.doneLabel?.toLowerCase() === 'paid' ? 'paid' : 'done');
  return {
    mark: 'due', time, people,
    name: amount != null ? `${name}, ${formatAmount(amount)}` : name,
    detail: state ? `${type}, ${state}` : [time && clockOf(time), type].filter(Boolean).join(', '),
  };
}

const WEEK_DAYS = 7;

// The rows of one week of a wide month: an item of several days keeps one row across its days.
// dates are the week's 7 days. Each day has room for `rows`; hiddenOn counts what is left out by day.
export function monthWeek(dates, byDate, rows) {
  const spans = new Map();
  dates.forEach((date, day) => (byDate.get(date) ?? []).forEach((item, index) => {
    const { start, end } = describeItem(item);
    const isLong = end > start;
    const key = isLong ? `${item.event.record.id} ${start}` : `${date} ${index}`;
    if (!spans.has(key)) spans.set(key, { item, date, from: day, to: day, isLong });
    spans.get(key).to = day;
  }));
  const taken = dates.map(() => []);
  const daysOf = ({ from, to }) => taken.slice(from, to + 1);
  const placed = [...spans.values()].sort((a, b) => b.isLong - a.isLong || a.from - b.from).map((span) => {
    let row = 0;
    while (daysOf(span).some((day) => day[row])) row += 1;
    for (const day of daysOf(span)) day[row] = true;
    return { ...span, row };
  });
  // A day with too much gives its last row to the count.
  const roomOn = taken.map((day) => (day.length > rows ? rows - 1 : rows));
  const isShown = ({ from, to, row }) => roomOn.slice(from, to + 1).every((room) => row < room);
  const hiddenOn = Array.from({ length: WEEK_DAYS }, (_, day) =>
    placed.filter((span) => day >= span.from && day <= span.to && !isShown(span)).length);
  return { placed: placed.filter(isShown), hiddenOn };
}

// One item of one day in the words and mark every view shares.
export function describeItem(item) {
  if (item.event) {
    const { record: { date, value }, start } = item.event;
    const end = shiftDay(start, lengthInDays(date, value) - 1);
    const { name, time, endTime, repeat, place, people } = value;
    return {
      mark: 'event', name, time, endTime, people, start, end,
      detail: [time ? timeRange(time, endTime) : 'All day', repeat && `every ${repeat}`, place].filter(Boolean).join(', '),
    };
  }
  if (item.open) return describeDue(item.open, false);
  if (item.record) {
    const { value } = item.record;
    if (item.key.startsWith('done ')) return describeDue(item, true);
    if (item.key.startsWith('repeat ')) return describeDue(item, false);
    return { mark: 'due', name: value.name, detail: DUE_NAMES[item.tracker.id], people: value.people };
  }
  if (item.kind === NOTE.id) {
    const done = item.text.startsWith('Done: ');
    return { mark: 'plan', name: item.text.replace(/^Done: /, ''), detail: done ? 'To-do, done' : 'To-do', todo: true, done };
  }
  if (item.kind === 'training' && !item.reading) {
    return {
      mark: 'plan', name: item.names, time: item.time, usual: Boolean(item.time),
      detail: item.time ? `Workout, usually ${clockOf(item.time)}` : 'Workout',
    };
  }
  if (item.kind === DECISION.id) return { mark: 'plan', name: item.text.replace(/^Revisit: /, ''), detail: 'Decision to revisit' };
  if (item.reading) return { mark: 'past', name: item.text, detail: 'Past reading' };
  return { mark: 'plan', name: item.text, detail: '' };
}

export const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// 24:00 is not a time an input accepts.
export const timeOf = (minutes) => [Math.floor(Math.min(minutes, 1439) / 60), Math.min(minutes, 1439) % 60]
  .map((part) => String(part).padStart(2, '0')).join(':');

// ponytail: one lane count per day, so a quiet hour is as narrow as the busiest one; group by overlap if that bothers.
export function layoutLanes(blocks) {
  const ends = [];
  const placed = [...blocks].sort((a, b) => a.from - b.from || b.long - a.long).map((block) => {
    const free = ends.findIndex((end) => end <= block.from);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = block.from + block.long;
    return { ...block, lane };
  });
  return { placed, count: Math.max(1, ends.length) };
}

// What is on each day of one month, or of the days from `from` to `to`, by date. Open due items come first on every day.
// With `only`, everything of that kind shows, past readings included, whatever is hidden.
export function calendarItems(records, { trackers, month, today, hidden = new Set(), only = '', history, from = month, to }) {
  const until = to ?? shiftDay(addMonths(month, 1), -1);
  const byDate = new Map();
  const add = (date, item) => {
    if (date < from || date > until || (only ? item.kind !== only : hidden.has(item.kind))) return;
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
    for (const { start, end } of occurrences(record, from, until)) {
      for (let date = start < from ? from : start; date <= end && date <= until; date = shiftDay(date, 1)) {
        add(date, { key: `event ${record.id}`, id: record.id, kind: EVENT.id, event: { record, start } });
      }
    }
  }
  for (const tracker of due) {
    for (const record of of(tracker.id)) {
      const { id, date, value } = record;
      const text = (key, line) => ({ key: `${key} ${id}`, id, kind: tracker.id, text: line, record, tracker });
      if (value.doneOn) {
        add(value.doneOn, text('done', doneStatement(tracker, value)));
      } else if (tracker.yearly) {
        for (let year = Number(from.slice(0, 4)); year <= Number(until.slice(0, 4)); year++) {
          const years = year - Number(date.slice(0, 4));
          const anniversary = years >= 0 && addMonths(date, years * 12);
          if (anniversary && anniversary !== nextAnniversary(date, today)) add(anniversary, text('year', value.name));
        }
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
      add(date, { key: 'training', kind: 'training', text: `Planned workout: ${names}`, names, time: usualTime(records) });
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
  if (history) for (const { date, item } of historyItems(history, from, until, today)) add(date, item);
  return byDate;
}

// The month as one list, in groups of one day or, sorted by tracker, of one kind in the order of `kinds`.
export function calendarList(byDate, { month, sort, kinds }) {
  const dates = [...byDate.keys()].sort();
  // An event of several days is listed once, on the first of them in this month.
  const isRepeated = ({ event }, date) => event && date !== (event.start < month ? month : event.start);
  const rows = dates.flatMap((date) => byDate.get(date)
    .filter((item) => !isRepeated(item, date)).map((item) => ({ date, item })));
  if (sort === 'tracker') {
    return kinds.map(({ kind, label }) => ({ label, rows: rows.filter(({ item }) => item.kind === kind) }))
      .filter((group) => group.rows.length);
  }
  const groups = [...Map.groupBy(rows, ({ date }) => date)].map(([date, onDay]) => ({ date, rows: onDay }));
  return sort === 'latest' ? groups.reverse() : groups;
}
