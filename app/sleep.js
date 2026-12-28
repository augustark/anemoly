import { numberError, localDate, shiftDay } from './trackers.js';

export const SLEEP_STARTED_KEY = 'anemoly.sleepStartedAt';

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const DAY_HOURS = 24;
const HOUR_MINUTES = 60;
const LONGEST_BREAK_IN_A_NIGHT = 2 * HOUR_MINUTES;
const AXIS_STEP_HOURS = [1, 2, 3, 4, 6, 8, 12];
const MOST_AXIS_INTERVALS = 3;

export const SLEEP_ALARM = { id: 'sleep-alarm', label: 'Sleep alarm', type: 'sleepAlarm', multiple: true };
export const ALARM_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const alarmOf = (records) => records.find(({ id, deleted }) => id === SLEEP_ALARM.id && !deleted)?.value;

export const alarmRecord = (value, date) => ({ id: SLEEP_ALARM.id, trackerId: SLEEP_ALARM.id, date, value });

export const SLEEP_TIMES = { id: 'sleep-times', label: 'Sleep times', type: 'sleepTimes', multiple: true };

const toHundredths = (hours) => Math.round(hours * 100) / 100;

export const sleptMinutes = ({ startedAt, wokeAt }) =>
  Math.round((Date.parse(wokeAt) - Date.parse(startedAt)) / MINUTE_MS);

export const isTooShort = (sleep) => sleptMinutes(sleep) < 1;

export const isTooLong = (sleep) => sleptMinutes(sleep) > DAY_MINUTES;

export const isSleep = (sleep) => !numberError(sleptMinutes(sleep), { min: 1, max: DAY_MINUTES });

// A night with a break in it, or a nap, adds to the hours already logged for the day.
export const hoursWith = (hours, sleep) =>
  Math.min(DAY_HOURS, toHundredths((hours ?? 0) + sleptMinutes(sleep) / 60));

export const hoursWithout = (hours, sleep) => toHundredths(Math.max(0, (hours ?? 0) - sleptMinutes(sleep) / 60)) || null;

const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export const clockTime = (timestamp) => clockFormat.format(new Date(timestamp));

export function lengthText(minutes) {
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ') || '0 min';
}

export const sleepText = (sleep) =>
  `${clockTime(sleep.startedAt)} to ${clockTime(sleep.wokeAt)}, ${lengthText(sleptMinutes(sleep))}`;

const totalMinutes = (sleeps) => sleeps.reduce((sum, sleep) => sum + sleptMinutes(sleep), 0);

const gapMinutes = (a, b) => Math.max(0,
  Date.parse(a.startedAt) - Date.parse(b.wokeAt),
  Date.parse(b.startedAt) - Date.parse(a.wokeAt)) / MINUTE_MS;

function joinedTo(first, sleeps) {
  const joined = [first];
  for (const member of joined) {
    joined.push(...sleeps.filter((sleep) => !joined.includes(sleep) && gapMinutes(member, sleep) <= LONGEST_BREAK_IN_A_NIGHT));
  }
  return sleeps.filter((sleep) => joined.includes(sleep));
}

// Stored hours are rounded to hundredths, so a day made only of timed sleeps can be out by a fraction of a minute each.
function loggedMinutes(hours, sleeps) {
  const timed = totalMinutes(sleeps);
  if (hours === null) return timed;
  const logged = Math.round(hours * HOUR_MINUTES);
  return Math.abs(logged - timed) <= sleeps.length ? timed : logged;
}

export const overlaps = (a, b) =>
  Date.parse(a.startedAt) < Date.parse(b.wokeAt) && Date.parse(b.startedAt) < Date.parse(a.wokeAt);

const twoDigits = (number) => String(number).padStart(2, '0');

export function wallClock(timestamp) {
  const moment = new Date(timestamp);
  return { date: localDate(moment), time: `${twoDigits(moment.getHours())}:${twoDigits(moment.getMinutes())}` };
}

// An untouched time keeps its original timestamp: its seconds, and which 1:30 it was when the clocks go back.
export function timestampAt(date, time, original) {
  const before = original && wallClock(original);
  return before?.date === date && before.time === time ? original : new Date(`${date}T${time}`).toISOString();
}

export function sleepFromTimes(wakeDate, asleep, awake, original) {
  const startDate = asleep > awake ? shiftDay(wakeDate, -1) : wakeDate;
  return {
    startedAt: timestampAt(startDate, asleep, original?.startedAt),
    wokeAt: timestampAt(wakeDate, awake, original?.wokeAt),
  };
}

// A sleep at least half as long as a night that was only typed in is taken for that night; a shorter one is a nap on top of it.
function isTypedNight(sleep, hours, sleeps) {
  const { night, typedMinutes } = splitDay(sleeps, hours);
  return !night && typedMinutes > 0 && sleptMinutes(sleep) * 2 >= typedMinutes;
}

// Hours the user corrected by hand keep their difference from the timed sleeps.
export function hoursAfterSaving(hours, sleeps, sleep, replaced) {
  const untimed = isTypedNight(sleep, hours, sleeps) ? 0 : loggedMinutes(hours, sleeps) - totalMinutes(sleeps);
  const timed = totalMinutes(sleeps.filter((other) => other !== replaced)) + sleptMinutes(sleep);
  const minutes = timed + untimed;
  return Math.min(DAY_HOURS, toHundredths((minutes > 0 ? minutes : timed) / HOUR_MINUTES));
}

export function splitDay(sleeps, hours = null) {
  const ordered = [...sleeps].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const logged = loggedMinutes(hours, ordered);
  const longest = ordered.reduce((best, sleep) => (!best || sleptMinutes(sleep) > sleptMinutes(best) ? sleep : best), null);
  const untimed = logged - totalMinutes(ordered);
  if (!longest || untimed > sleptMinutes(longest)) {
    return { night: null, typedMinutes: longest || hours !== null ? untimed : null, naps: ordered };
  }
  const nightSleeps = joinedTo(longest, ordered);
  const naps = ordered.filter((sleep) => !nightSleeps.includes(sleep));
  const rest = logged - totalMinutes(naps);
  const wokeLast = nightSleeps.reduce((latest, sleep) => (Date.parse(sleep.wokeAt) > Date.parse(latest.wokeAt) ? sleep : latest));
  const night = {
    startedAt: nightSleeps[0].startedAt,
    wokeAt: wokeLast.wokeAt,
    minutes: rest > 0 ? rest : totalMinutes(nightSleeps),
    sleeps: nightSleeps,
  };
  return { night, typedMinutes: null, naps };
}

const aroundClock = (minutes) => ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

export const clockMinutes = (timestamp) => {
  const moment = new Date(timestamp);
  return moment.getHours() * HOUR_MINUTES + moment.getMinutes();
};

export const clockText = (minutes) => clockTime(new Date(2000, 0, 15, 0, minutes));

// Wall-clock difference, so a bar ends under the time it is labelled with on a DST night.
export const wallMinutesBetween = (from, to) => Math.round(
  (Date.parse(to) - Date.parse(from)) / MINUTE_MS
  - new Date(to).getTimezoneOffset() + new Date(from).getTimezoneOffset());

// Clock times are unwrapped from just after their widest empty stretch, so 23:50 and 00:10 are 20 minutes apart.
export function clockQuantiles(times, fractions) {
  const sorted = [...times].sort((a, b) => a - b);
  const gapBefore = (index) => aroundClock(sorted[index] - sorted.at(index - 1));
  const origin = sorted.reduce((best, time, index) => (gapBefore(index) > gapBefore(best) ? index : best), 0);
  const unwrapped = sorted.map((time) => aroundClock(time - sorted[origin])).sort((a, b) => a - b);
  return fractions.map((fraction) => {
    const position = (unwrapped.length - 1) * fraction;
    const below = unwrapped[Math.floor(position)];
    const value = below + (unwrapped[Math.ceil(position)] - below) * (position % 1);
    return aroundClock(Math.round(sorted[origin] + value));
  });
}

// spans are { start: clock minutes, length: minutes }; the axis is the shortest stretch of clock that holds them all.
export function timeAxis(spans) {
  const fit = (origin) => {
    const offsets = spans.map(({ start }) => aroundClock(start - origin));
    const from = Math.floor(Math.min(...offsets) / HOUR_MINUTES) * HOUR_MINUTES;
    const to = Math.ceil(Math.max(...offsets.map((offset, index) => offset + spans[index].length)) / HOUR_MINUTES) * HOUR_MINUTES;
    return { origin, from, to };
  };
  const { origin, from, to } = Array.from({ length: DAY_HOURS }, (_, hour) => fit(hour * HOUR_MINUTES))
    .reduce((best, next) => (next.to - next.from < best.to - best.from ? next : best));
  const length = Math.max(HOUR_MINUTES, to - from);
  const step = HOUR_MINUTES * (AXIS_STEP_HOURS.find((hours) => length <= hours * HOUR_MINUTES * MOST_AXIS_INTERVALS)
    ?? AXIS_STEP_HOURS.at(-1));
  const fraction = (position) => (position - from) / length;
  const ticks = [];
  for (let position = from; position <= from + length; position += HOUR_MINUTES) {
    const clock = aroundClock(origin + position);
    if (clock % step === 0) ticks.push({ clock, at: fraction(position) });
  }
  return {
    ticks,
    place: (start, minutes) => ({ left: fraction(aroundClock(start - origin)), width: minutes / length }),
  };
}
