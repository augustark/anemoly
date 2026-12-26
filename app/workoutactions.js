import { el, button, saveThenRefresh } from './ui.js';
import { changeTracker } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your workout. Close the app and open it again.";
const REPEAT_TAP_MS = 500;

const lastTaps = new Map();

// A double tap can outlast the save, and would then land on the refreshed screen as a new action.
export function isRepeatTap(action) {
  const now = performance.now();
  const repeated = now - (lastTaps.get(action) ?? -Infinity) < REPEAT_TAP_MS;
  lastTaps.set(action, now);
  return repeated;
}

// Resolves to the records written, or to nothing when saving failed.
export async function change(tracker, plan, refresh) {
  let written;
  const saved = await saveThenRefresh(async () => {
    written = await changeTracker(tracker.id, plan);
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  return saved ? written : undefined;
}

export function twoStep({ action, trigger, question, confirm, run, ...properties }) {
  const host = el('div', { className: 'actions' });
  const ask = button(trigger, () => {
    if (isRepeatTap(action)) return;
    const keep = button('Keep', () => {
      host.replaceChildren(ask);
      ask.focus();
    });
    host.replaceChildren(el('p', {}, question), button(confirm, () => {
      if (!isRepeatTap(action)) run();
    }), keep);
    keep.focus();
  }, properties);
  host.append(ask);
  return host;
}

export const historyLink = () => el('a', { className: 'workout-link', href: '#/history' }, 'Workout history');
