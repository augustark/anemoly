import { numberError } from './trackers.js';

export const SLEEP_STARTED_KEY = 'anemoly.sleepStartedAt';

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const DAY_HOURS = 24;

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

function lengthText(minutes) {
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
}

export const sleepText = (sleep) =>
  `${clockTime(sleep.startedAt)} to ${clockTime(sleep.wokeAt)}, ${lengthText(sleptMinutes(sleep))}`;
