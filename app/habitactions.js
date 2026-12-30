import {
  FIRST_HABIT_ID, HABIT, HABIT_DONE, HABIT_SOURCES, planHabit, planHabitAway, planRemoveHabit, planTapHabit, planSkipHabit, HABIT_SKIP,
} from './habits.js';
import { localDate } from './trackers.js';
import { changeTrackers, entriesOfTrackers, entriesWithTotals, getEntry, getSettings } from './store.js';

// A removed first habit must still be seen, or its old setting and switch would bring it back.
export const removedFirstHabit = async () => [await getEntry(FIRST_HABIT_ID)].filter((record) => record?.deleted);

export const habitRecords = async () => [...await entriesOfTrackers(HABIT_SOURCES), ...await removedFirstHabit()];

export const entriesWithHabits = async (trackerIds) =>
  [...await entriesWithTotals([...trackerIds, HABIT.id, HABIT_DONE.id, HABIT_SKIP.id]), ...await removedFirstHabit()];

// Resolves to why nothing was written, if so.
async function change(plan) {
  const settings = await getSettings();
  let problem;
  await changeTrackers(HABIT_SOURCES, (records) => {
    const planned = plan(records, settings);
    problem = planned.error;
    return planned.writes ?? [];
  });
  return problem;
}

export const saveHabit = (habit) => change((records, settings) =>
  planHabit(records, settings, habit, localDate(), crypto.randomUUID()));

export const putHabitAway = (id, away) => change((records, settings) =>
  planHabitAway(records, settings, id, away, localDate()));

export const removeHabit = (id) => change((records, settings) => planRemoveHabit(records, settings, id, localDate()));

export const tapHabit = (id, date) => change((records, settings) =>
  planTapHabit(records, settings, id, date, localDate()));

export const skipHabit = (id, date, why) => change((records, settings) =>
  planSkipHabit(records, settings, id, date, why, localDate()));
