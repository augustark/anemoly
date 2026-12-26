import { shiftDay } from './trackers.js';
import { REPEATS, addMonths, daysUntil, fullDate } from './due.js';
import { clockText } from './sleep.js';

export const EVENT = { id: 'event', label: 'Event', type: 'event', multiple: true };
export const EVENT_NAME_LIMIT = 80;
export const EARLIEST_EVENT_DATE = '1900-01-01';

// A date input accepts years of more than four digits, which a backup could not restore.
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// The shortest and longest a month can put between two occurrences.
const SHORTEST_MONTH = 28;
const LONGEST_MONTH = 31;

const lengthInDays = (date, { endDate }) => (endDate ? daysUntil(endDate, date) + 1 : 1);

export function eventValue({ name, endDate, time, repeat, until, people }, date) {
  return {
    name: name.trim(),
    ...(endDate && endDate !== date && { endDate }),
    ...(time && { time }),
    ...(repeat && { repeat }),
    ...(repeat && until && { until }),
    ...(people?.length && { people }),
  };
}

export function eventProblem({ name, endDate, time, repeat, until }, date) {
  if (!name) return 'Enter a name.';
  if (name.length > EVENT_NAME_LIMIT) return `Use at most ${EVENT_NAME_LIMIT} characters.`;
  if (!(ISO_DAY.test(date) && date >= EARLIEST_EVENT_DATE)) return 'Choose a date.';
  if (endDate !== undefined && !ISO_DAY.test(endDate)) return 'Choose a last day.';
  if (endDate !== undefined && endDate <= date) return "The last day can't be before the date.";
  if (time !== undefined && !TIME.test(time)) return 'Choose a time.';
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
  const { repeat, until } = value;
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
    if (end >= from) found.push({ start, end });
  }
  return found;
}

const timeText = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return clockText(hours * 60 + minutes);
};

// What the row of one day says about the occurrence that began on `start`.
export function eventDetail({ date, value }, start, day) {
  const { time, repeat, until } = value;
  const length = lengthInDays(date, value);
  return [
    time && timeText(time),
    length > 1 && `${fullDate(start)} to ${fullDate(shiftDay(start, length - 1))}, day ${daysUntil(day, start) + 1} of ${length}`,
    repeat && `every ${repeat}${until ? ` until ${fullDate(until)}` : ''}`,
  ].filter(Boolean).join(', ');
}
