import { el, say, saveThenRefresh, replaceHash, isRepeatTap } from './ui.js';
import { changeTracker, entriesOfTrackers } from './store.js';
import { WORKOUT, PLAN, PROGRAM, planStart, turnFor } from './workout.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your workout. Close the app and open it again.";
export const STILL_UNFINISHED = 'Finish or discard your current workout first.';
export const WORKOUT_HASH = '#/workout';
export const TRAINING_HASH = '#/tracker/training';

// Resolves to the records written, or to nothing when saving failed.
export async function change(tracker, plan, refresh, alsoRead = []) {
  let written;
  const saved = await saveThenRefresh(async () => {
    const others = await entriesOfTrackers(alsoRead.map(({ id }) => id));
    written = await changeTracker(tracker.id, (records) => plan(records, others));
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  return saved ? written : undefined;
}

// Replaced, not added: Finish and Discard then leave no second Training entry behind for Back.
export const openSession = () => replaceHash(WORKOUT_HASH);

export const sessionLink = (text) => el('a', {
  className: 'workout-link',
  href: WORKOUT_HASH,
  onclick: (event) => {
    event.preventDefault();
    openSession();
  },
}, text);

export async function startWorkout(refresh, plan) {
  if (isRepeatTap('start')) return;
  const written = await change(WORKOUT, (records, others) => {
    const turn = plan && turnFor([...records, ...others], plan.id);
    return planStart(records, crypto.randomUUID(), new Date(), plan?.value, turn);
  }, refresh, [PLAN, PROGRAM]);
  if (!written) return;
  if (!written.length) return say(STILL_UNFINISHED);
  openSession();
}
