import {
  FASTING, FAST_TIMES, FASTING_STARTED_KEY, isTooShort, isTooLong, startText,
  planSaveFast, planRemoveFast, planRemoveDay, planTapDay,
} from './fasting.js';
import { changeTrackers } from './store.js';
import { timer } from './timer.js';

// Resolves to why nothing was written, if so.
async function change(plan) {
  let problem;
  await changeTrackers([FAST_TIMES.id, FASTING.id], (records) => {
    const planned = plan(records);
    problem = planned.problem;
    return planned.writes;
  });
  return problem;
}

export const saveFast = (fast, entry) =>
  change((records) => planSaveFast(records, fast, { id: entry?.id, newId: crypto.randomUUID() }));

export const removeFast = (entry) => change((records) => planRemoveFast(records, entry.id));

export const removeFastDay = (date) => change((records) => planRemoveDay(records, date));

export const tapFastDay = (date) => change((records) => planTapDay(records, date));

export async function finishFast() {
  const startedAt = localStorage.getItem(FASTING_STARTED_KEY);
  if (!startedAt) return;
  const fast = { startedAt, endedAt: new Date().toISOString() };
  // The timer can pass the limit while End fast is still on screen; the refresh then explains it.
  if (isTooLong(fast)) return;
  if (!isTooShort(fast)) {
    const problem = await saveFast(fast);
    if (problem) return problem;
  }
  localStorage.removeItem(FASTING_STARTED_KEY);
}

export const fastTimer = (save) => timer({
  action: 'fast-timer',
  startKey: FASTING_STARTED_KEY,
  startLabel: 'Start fast',
  cancel: { action: 'cancel-fast', question: 'Stop without saving this fast?', label: 'Cancel fast' },
  sinceText: startText,
  isOver: (startedAt, now) => isTooLong({ startedAt, endedAt: now }),
  overNote: 'The fast timer has run for over 30 days. Cancel it and enter the times yourself.',
  done: { text: 'End fast' },
  finish: finishFast,
}, save);
