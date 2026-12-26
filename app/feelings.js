import { TRACKERS } from './trackers.js';
import { readingsOf } from './facts.js';
import { readingId } from './store.js';

export const FEELINGS = TRACKERS.filter(({ detailsId }) => detailsId);
export const FEELING_DETAILS = FEELINGS.map(({ detailsId, label }) =>
  ({ id: detailsId, label: `${label} details`, type: 'feelingDetails' }));
export const STARTING_REASONS = ['Work', 'People', 'Health', 'Sleep', 'Money'];
export const REASON_LIMIT = 40;
export const FEELING_NOTE_LIMIT = 500;

// Built from the readings, so details left without one (a restore can do that) are ignored.
export function feelingDays(records, tracker, today) {
  const details = readingsOf(records, tracker.detailsId, today);
  return new Map([...readingsOf(records, tracker.id, today)].map(([date, level]) =>
    [date, { level, reasons: details.get(date)?.reasons ?? [], note: details.get(date)?.note ?? '' }]));
}

export const sortedReasons = (reasons) => [...new Set(reasons)].sort((a, b) => a.localeCompare(b));

export const reasonChoices = (records, today) => sortedReasons([
  ...STARTING_REASONS,
  ...FEELINGS.flatMap((tracker) => [...feelingDays(records, tracker, today).values()].flatMap(({ reasons }) => reasons)),
]);

export function matchReason(choices, typed) {
  const reason = typed.trim();
  const same = (choice) => choice.trim().toLowerCase() === reason.toLowerCase();
  return reason ? [...choices].find(same) ?? reason : null;
}

export function planDetails(tracker, date, records, change) {
  const id = readingId({ id: tracker.detailsId }, date);
  const existing = records.find((record) => record.id === id && !record.deleted);
  const { reasons = [], note = '' } = change(existing?.value ?? {});
  const value = { ...(reasons.length && { reasons }), ...(note.trim() && { note: note.trim() }) };
  if (Object.keys(value).length) return [{ id, trackerId: tracker.detailsId, date, value }];
  return existing ? [{ ...existing, value: null, deleted: true }] : [];
}

export const planClearing = (tracker, date, detailsRecords) => [
  { id: readingId(tracker, date), trackerId: tracker.id, date, value: null, deleted: true },
  ...planDetails(tracker, date, detailsRecords, () => ({})),
];
