import { el, saveThenRefresh } from './ui.js';
import { changeTracker } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your workout. Close the app and open it again.";

// Resolves to the records written, or to nothing when saving failed.
export async function change(tracker, plan, refresh) {
  let written;
  const saved = await saveThenRefresh(async () => {
    written = await changeTracker(tracker.id, plan);
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  return saved ? written : undefined;
}

export const historyLink = () => el('a', { className: 'workout-link', href: '#/history' }, 'Workout history');
