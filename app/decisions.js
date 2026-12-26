import { shiftDay } from './trackers.js';

export const DECISION = { id: 'decision', label: 'Decision', type: 'decision', multiple: true };
export const TEXT_LIMIT = 200;
export const ANSWER_NOTE_LIMIT = 500;
export const WATCH_LIMIT = 3;
export const CHOICES = { keep: 'kept', change: 'changed', drop: 'dropped' };

const REVISIT_AFTER_DAYS = 6 * 7;
const EARLIEST_REVISIT = '1900-01-01';
// A date input can hand over five and six digit years, which a backup would then refuse.
const FOUR_DIGIT_DAY = /^\d{4}-\d{2}-\d{2}$/;

export const defaultRevisit = (today) => shiftDay(today, REVISIT_AFTER_DAYS);

export const answersOf = ({ value }) => value.answers ?? [];

export const isOpenDecision = (record) =>
  Boolean(record && !record.deleted && !['change', 'drop'].includes(answersOf(record).at(-1)?.choice));

export const canEdit = (record) => isOpenDecision(record) && !answersOf(record).length;

export function revisitProblem(revisit, after) {
  if (!FOUR_DIGIT_DAY.test(revisit) || revisit < EARLIEST_REVISIT) return 'Choose a revisit date.';
  if (after && revisit <= after) return 'Choose a revisit date after today.';
  return undefined;
}

export function decisionProblem({ decision, regret, revisit, trackers }, after) {
  const texts = [[decision, 'Write the decision.'], [regret, "Write the regret you're accepting."]];
  for (const [text, missing] of texts) {
    if (!text.trim()) return missing;
    if (text.trim().length > TEXT_LIMIT) return `Keep it to ${TEXT_LIMIT} characters.`;
  }
  if (trackers.length > WATCH_LIMIT) return 'Choose up to three trackers.';
  return revisitProblem(revisit, after);
}

export const decisionValue = ({ decision, regret, revisit, trackers }) =>
  ({ decision: decision.trim(), regret: regret.trim(), revisit, ...(trackers.length && { trackers }) });

// The answer count seen on screen stops a second tap, or a stale tab, from answering twice.
export function planAnswer(record, { choice, note, revisit }, answersSeen, today) {
  if (!isOpenDecision(record) || answersOf(record).length !== answersSeen) return [];
  const answer = { on: today, choice, ...(note && { note }) };
  const value = { ...record.value, ...(choice === 'keep' && { revisit }), answers: [...answersOf(record), answer] };
  return [{ ...record, value }];
}

export function planChange(record, { note, fields, newId }, answersSeen, today) {
  const [closed] = planAnswer(record, { choice: 'change', note }, answersSeen, today);
  if (!closed) return [];
  const value = { ...decisionValue(fields), previousId: record.id };
  return [closed, { id: newId, trackerId: DECISION.id, date: today, value }];
}

export function planEdit(record, fields) {
  if (!canEdit(record)) return [];
  const { previousId } = record.value;
  return [{ ...record, value: { ...decisionValue(fields), ...(previousId && { previousId }) } }];
}

export const planRemove = (record) => (record && !record.deleted ? [{ ...record, value: null, deleted: true }] : []);

export const openDecisions = (records) => records
  .filter(isOpenDecision)
  .sort((a, b) => a.value.revisit.localeCompare(b.value.revisit) || a.date.localeCompare(b.date));

const answeredOn = (record) => answersOf(record).at(-1).on;

export const closedDecisions = (records) => records
  .filter((record) => !record.deleted && !isOpenDecision(record))
  .sort((a, b) => answeredOn(b).localeCompare(answeredOn(a)) || b.editedAt.localeCompare(a.editedAt));

export const dueForRevisit = (records, today) => openDecisions(records).filter(({ value }) => value.revisit <= today);
