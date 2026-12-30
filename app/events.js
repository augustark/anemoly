import { shiftDay } from './trackers.js';
import { REPEATS, TIME, reminderChoices, addMonths, daysUntil, fullDate } from './due.js';
import { clockText } from './sleep.js';

export const EVENT = { id: 'event', label: 'Event', type: 'event', multiple: true };
export const EVENT_NAME_LIMIT = 80;
export const PLACE_LIMIT = 80;
export const EVENT_NOTE_LIMIT = 500;
export const EARLIEST_EVENT_DATE = '1900-01-01';

// A date input accepts years of more than four digits, which a backup could not restore.
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
// The shortest and longest a month can put between two occurrences.
const SHORTEST_MONTH = 28;
const LONGEST_MONTH = 31;

export const lengthInDays = (date, { endDate }) => (endDate ? daysUntil(endDate, date) + 1 : 1);

export function eventValue({ name, endDate, time, endTime, repeat, until, people, place, note, reminder, skipped }, date) {
  return {
    name: name.trim(),
    ...(endDate && endDate !== date && { endDate }),
    ...(time && { time }),
    ...(time && endTime && { endTime }),
    ...(repeat && { repeat }),
    ...(repeat && until && { until }),
    ...(people?.length && { people }),
    ...(place?.trim() && { place: place.trim() }),
    ...(note?.trim() && { note: note.trim() }),
    ...(reminder && { reminder }),
    ...(repeat && skipped?.length && { skipped }),
  };
}

export function eventProblem({ name, endDate, time, endTime, repeat, until, place, note, reminder, skipped }, date) {
  if (!name) return 'Enter a name.';
  if (name.length > EVENT_NAME_LIMIT) return `Use at most ${EVENT_NAME_LIMIT} characters.`;
  if (!(ISO_DAY.test(date) && date >= EARLIEST_EVENT_DATE)) return 'Choose a date.';
  if (endDate !== undefined && !ISO_DAY.test(endDate)) return 'Choose a last day.';
  if (endDate !== undefined && endDate <= date) return "The last day can't be before the date.";
  if (time !== undefined && !TIME.test(time)) return 'Choose a time.';
  if (endTime !== undefined && !(time && TIME.test(endTime))) return 'Choose an end time.';
  if (endTime !== undefined && endDate === undefined && endTime <= time) return 'The end must be after the start.';
  if (place !== undefined && place.length > PLACE_LIMIT) return `Use at most ${PLACE_LIMIT} characters for the place.`;
  if (note !== undefined && note.length > EVENT_NOTE_LIMIT) return `Use at most ${EVENT_NOTE_LIMIT} characters for the note.`;
  if (reminder !== undefined && !Object.hasOwn(reminderChoices(time), reminder)) return 'Choose a reminder.';
  if (skipped !== undefined && !(repeat && skipped.every((day) => ISO_DAY.test(day)))) return 'Choose a date to skip.';
  if (repeat !== undefined && !Object.hasOwn(REPEATS, repeat)) return 'Choose how often it repeats.';
  if (until !== undefined) {
    if (repeat === undefined) return 'Choose a repeat to use "Repeat until".';
    if (!ISO_DAY.test(until)) return 'Choose a "Repeat until" date.';
    if (until < date) return '"Repeat until" can\'t be before the date.';
  }
  if (repeat) {
    const { days, months } = REPEATS[repeat];
    if (lengthInDays(date, { endDate }) > (days ?? months * SHORTEST_MONTH)) {
      return 'This event is too long to repeat that often. Shorten it or repeat it less often.';
    }
  }
}

// The occurrences that touch the days from `from` to `to`, each counted from the original start so that
// a day 31 or a 29 February does not drift.
export function occurrences({ date, value }, from, to) {
  const extraDays = lengthInDays(date, value) - 1;
  const { repeat, until, skipped = [] } = value;
  if (!repeat) {
    const end = shiftDay(date, extraDays);
    return date <= to && end >= from ? [{ start: date, end }] : [];
  }
  const { days, months } = REPEATS[repeat];
  const startOf = (index) => (days ? shiftDay(date, days * index) : addMonths(date, months * index));
  const last = until && until < to ? until : to;
  const found = [];
  // Never past the first wanted occurrence, so old events need no walk from their start.
  let index = Math.max(0, Math.floor((daysUntil(from, date) - extraDays) / (days ?? months * LONGEST_MONTH)));
  for (let start = startOf(index); start <= last; start = startOf(++index)) {
    const end = shiftDay(start, extraDays);
    if (end >= from && !skipped.includes(start)) found.push({ start, end });
  }
  return found;
}

export const clockOf = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return clockText(hours * 60 + minutes);
};

// What the row of one day says about the occurrence that began on `start`.
export function eventDetail({ date, value }, start, day) {
  const { time, endTime, repeat, until } = value;
  const length = lengthInDays(date, value);
  return [
    time && [time, endTime].filter(Boolean).map(clockOf).join(' to '),
    length > 1 && `${fullDate(start)} to ${fullDate(shiftDay(start, length - 1))}, day ${daysUntil(day, start) + 1} of ${length}`,
    repeat && `every ${repeat}${until ? ` until ${fullDate(until)}` : ''}`,
  ].filter(Boolean).join(', ');
}

export function moveEvent(record, { days = 0, time, endTime }) {
  const shifted = (date) => shiftDay(date, days);
  const { endTime: _, ...rest } = record.value;
  const { endDate, until, skipped } = rest;
  return {
    ...record,
    date: shifted(record.date),
    value: {
      ...rest,
      time,
      ...(endTime && { endTime }),
      ...(endDate && { endDate: shifted(endDate) }),
      ...(until && { until: shifted(until) }),
      ...(skipped && { skipped: skipped.map(shifted) }),
    },
  };
}

// An event left with no date at all is removed rather than kept empty.
export function splitEvent(record, start, { later = false } = {}, newId = '') {
  const { value } = record;
  const dayBefore = shiftDay(start, -1);
  const old = later
    ? { ...record, value: { ...value, until: dayBefore } }
    : { ...record, value: { ...value, skipped: [...(value.skipped ?? []), start] } };
  const { repeat, until, skipped, endDate, ...rest } = value;
  const moved = {
    ...rest,
    ...(later && { repeat, ...(until && { until }), ...(skipped && { skipped }) }),
    ...(endDate && { endDate: shiftDay(start, lengthInDays(record.date, value) - 1) }),
  };
  const last = old.value.until;
  const isEmpty = last !== undefined && (last < record.date || !occurrences(old, record.date, last).length);
  return [
    isEmpty ? { ...record, value: null, deleted: true } : old,
    { ...record, id: newId, date: start, value: moved },
  ];
}
