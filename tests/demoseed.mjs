// About 12 weeks of made-up readings up to today, for checking the pages in a browser. Never loaded by the app.
// Run `node tests/demoseed.mjs <new file>`, then restore that file on Settings > Backup at localhost.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { localDate, shiftDay, TRACKERS } from '../app/trackers.js';
import { monthStart } from '../app/due.js';
import { buildBackup } from '../app/backup.js';
import { habitDoneId } from '../app/habits.js';
import { routineDayId } from '../app/routines.js';
import { dayDetailsId } from '../app/daydetails.js';
import { measurementId } from '../app/measurements.js';
import { weekdayOf } from '../app/workout.js';

export const DEMO_DAYS = 12 * 7;

// mulberry32, so every run produces the same file.
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDemoSeed({ today = localDate(), now = new Date() } = {}) {
  const random = randomFrom(4);
  const pick = (options) => options[Math.floor(random() * options.length)];
  const chance = (share) => random() < share;
  const between = (low, high) => Math.floor(low + random() * (high - low + 1));
  const daysAgo = (days) => shiftDay(today, -days);
  const stamp = (date) => new Date(`${date}T12:00:00`).toISOString();
  const moment = (date, minutes) => {
    const [year, month, day] = date.split('-').map(Number);
    return new Date(year, month - 1, day, 0, minutes).toISOString();
  };
  const hasPassed = (timestamp) => Date.parse(timestamp) <= now.getTime();

  const entries = [];
  const put = (trackerId, date, value, extra = {}) => {
    entries.push({ id: `${date}/${trackerId}`, trackerId, date, value, editedAt: stamp(date), ...extra });
  };
  const many = (trackerId, id, date, value, extra = {}) => put(trackerId, date, value, { id, ...extra });

  const dates = Array.from({ length: DEMO_DAYS }, (_, index) => daysAgo(DEMO_DAYS - 1 - index));
  const age = (date) => dates.length - 1 - dates.indexOf(date);

  many('units', 'units', dates[0], { weight: 'kg', unlabelledWeight: 'kg', length: 'cm', currency: 'PHP' });

  // Plans, a program that runs them in turn on Monday, Wednesday and Friday, and the workouts done.
  const row = (slug, name, sets, target, kind = 'reps') => ({ exerciseId: `starter-${slug}`, name, kind, sets, target });
  const PLANS = [
    { id: 'demo-upper', name: 'Upper body', exercises: [row('bench-press', 'Bench press', 3, 8), row('row', 'Row', 3, 10), row('overhead-press', 'Overhead press', 3, 10)] },
    { id: 'demo-lower', name: 'Lower body', exercises: [row('squat', 'Squat', 3, 6), row('deadlift', 'Deadlift', 3, 5), row('plank', 'Plank', 3, 45, 'time')] },
  ];
  for (const { id, ...value } of PLANS) many('plan', id, dates[0], value);
  many('program', 'demo-program', daysAgo(34), {
    name: 'Base block', planIds: PLANS.map(({ id }) => id), days: [0, 2, 4], weeks: 8, startedAt: moment(daysAgo(34), 7 * 60),
  });
  many('exercise', 'demo-curl', dates[0], { name: 'Hammer curl', kind: 'reps' });
  const TOP = { 'starter-bench-press': 70, 'starter-row': 50, 'starter-overhead-press': 32.5, 'starter-squat': 95, 'starter-deadlift': 110 };
  let turn = 0;
  const trained = new Set();
  for (const date of dates.filter((day) => [0, 2, 4].includes(weekdayOf(day)) && day < today)) {
    if (chance(0.12)) continue;
    const plan = PLANS[turn % PLANS.length];
    const start = 18 * 60 + between(0, 4) * 5;
    const inProgram = age(date) <= 34;
    const exercises = plan.exercises.map(({ exerciseId, name, kind, sets, target }) => ({
      exerciseId, name, kind,
      planned: { sets, target },
      sets: Array.from({ length: sets }, (_, index) => {
        const at = moment(date, start + 4 + plan.exercises.findIndex((other) => other.exerciseId === exerciseId) * 12 + index * 3);
        const count = Math.max(1, target - (index === sets - 1 && chance(0.4) ? 1 : 0));
        if (kind === 'time') return { seconds: count, at };
        return { weight: TOP[exerciseId] - Math.floor(age(date) / 24) * 2.5, reps: count, unit: 'kg', at };
      }),
    }));
    many('workout', `demo-workout-${date}`, date, {
      startedAt: moment(date, start), finishedAt: moment(date, start + between(46, 58)), planName: plan.name,
      ...(inProgram && { program: { id: 'demo-program', turn: turn % PLANS.length } }),
      ...(age(date) > 2 && age(date) <= 9 && !entries.some(({ value }) => value?.note) && { note: 'Shoulder felt tight on the last bench set.' }),
      exercises,
    });
    put('training', date, true);
    trained.add(date);
    turn += 1;
  }

  // Sleeps with times, a nap now and then, and one corrected night.
  const awake = new Map();
  for (const date of dates) {
    if (chance(0.05) || (date !== today && age(date) % 29 === 11)) continue;
    const asleepFor = between(395, 450) + (trained.has(shiftDay(date, -1)) ? 35 : 0) + ([5, 6].includes(weekdayOf(date)) ? 25 : 0);
    const wake = 6 * 60 + between(0, 9) * 5;
    const sleep = { startedAt: moment(date, wake - asleepFor), wokeAt: moment(date, wake) };
    if (!hasPassed(sleep.wokeAt)) continue;
    many('sleep-times', `demo-sleep-${date}`, date, sleep, age(date) === 5 ? { was: { startedAt: moment(date, wake - asleepFor + 24), wokeAt: sleep.wokeAt } } : {});
    let minutes = asleepFor;
    if (age(date) % 13 === 4) {
      const length = between(4, 9) * 5;
      many('sleep-times', `demo-nap-${date}`, date, { startedAt: moment(date, 14 * 60), wokeAt: moment(date, 14 * 60 + length) });
      minutes += length;
    }
    awake.set(date, asleepFor);
    put('sleep', date, Math.round((minutes / 60) * 100) / 100);
  }

  // Fasts from the evening to the next day, one of them corrected.
  for (const date of dates.slice(1)) {
    if (!chance(0.45)) continue;
    const startMinutes = 20 * 60 + between(-4, 4) * 5 - 24 * 60;
    const endMinutes = 12 * 60 + between(-6, 8) * 5;
    const fast = { startedAt: moment(date, startMinutes), endedAt: moment(date, endMinutes) };
    if (!hasPassed(fast.endedAt)) continue;
    many('fast-times', `demo-fast-${date}`, date, fast,
      age(date) < 8 && !entries.some(({ trackerId, was }) => trackerId === 'fast-times' && was) ? { was: { startedAt: moment(date, startMinutes + 40), endedAt: fast.endedAt } } : {});
    put('fasting', date, true);
  }

  // Weights on most days, a note and a correction among them, and two tape readings.
  for (const date of dates) {
    if (date !== today && chance(0.2)) continue;
    const weight = Math.round((73.6 - (DEMO_DAYS - age(date)) * 0.02 + random() * 0.6 - 0.3) * 10) / 10;
    put('weight', date, { amount: weight, unit: 'kg' }, {
      time: `0${between(6, 7)}:${between(1, 5)}0`,
      ...(age(date) === 2 && { note: 'After a long walk the day before.' }),
      ...(age(date) === 6 && { was: { amount: weight + 1.9, unit: 'kg' } }),
    });
  }
  const TAPE = [['waist', 83, 82], ['hips', 97, 97], ['chest', 100, 101], ['shoulders', 118, 118], ['neck', 38, 38]];
  many('measured-parts', 'measured-parts', dates[0], { parts: TAPE.map(([part]) => part) });
  for (const [part, before, after] of TAPE) {
    for (const [days, length] of [[56, before], [28, after]]) {
      many('measurement', measurementId(daysAgo(days), part), daysAgo(days), { part, length, unit: 'cm' });
    }
  }

  // Habits, a routine, and what was done.
  const HABIT_LIST = [['h-stretch', 'Stretch', 0.8], ['h-read', 'Read 10 pages', 0.6], ['h-walk', 'Walk after lunch', 0.45]];
  for (const [id, name] of HABIT_LIST) many('habit', id, dates[0], { name });
  many('routine', 'r-morning', dates[0], {
    name: 'Morning', cue: 'After coffee', days: [0, 1, 2, 3, 4, 5, 6],
    steps: [{ id: 's1', habit: 'h-stretch' }, { id: 's2', tracker: 'weight' }, { id: 's3', text: 'Make the bed' }],
  });
  for (const date of dates) {
    for (const [id, , share] of HABIT_LIST) {
      if (date < today && chance(share)) many('habit-done', habitDoneId(date, id), date, { habit: id });
    }
    if (date < today && chance(0.5)) {
      many('routine-day', routineDayId(date, 'r-morning'), date, { routine: 'r-morning', done: [{ id: 's3', text: 'Make the bed' }] });
    }
  }

  // Feelings with reasons, a day tag now and then.
  const REASONS = ['Work', 'People', 'Health', 'Sleep', 'Money'];
  for (const date of dates) {
    if (chance(0.12)) continue;
    const rested = (awake.get(date) ?? 400) > 430;
    put('mood', date, pick(rested ? ['Good', 'Good', 'Great', 'Okay'] : ['Flat', 'Okay', 'Okay', 'Good', 'Low']));
    put('energy', date, pick(rested ? ['High', 'Okay'] : ['Low', 'Okay', 'Okay']));
    if (chance(0.7)) put('stress', date, pick(['Low', 'Okay', 'High']));
    if (chance(0.35)) put('mood-details', date, { reasons: [pick(REASONS)], ...(chance(0.3) && { note: 'Long meeting in the afternoon.' }) });
    if (chance(0.08)) put('day-tag', date, pick(['Travel', 'Sick', 'Deadline', 'Event']));
  }

  // One-page trackers.
  for (const date of dates.slice(0, -1)) {
    if (chance(0.5)) {
      put('meditation', date, true);
      if (chance(0.5)) many('day-details', dayDetailsId(date, 'meditation'), date, { of: 'meditation', minutes: between(5, 20) });
    }
    if (chance(0.8)) put('water', date, between(4, 9));
    if (![5, 6].includes(weekdayOf(date)) && chance(0.9)) put('work', date, between(6, 9));
    if (chance(0.15)) many('journal', `demo-journal-${date}`, date, 'A quiet day. Cooked, then an early night.');
  }

  // People.
  const PEOPLE = [['p-ana', 'Ana'], ['p-marco', 'Marco'], ['p-mum', 'Mum']];
  for (const [id, name] of PEOPLE) many('person', id, dates[0], { name });
  for (const date of dates) {
    if (!chance(0.4)) continue;
    put('people', date, [pick(['Family', 'Friends', 'Partner', 'Community'])]);
    put('people-details', date, { people: [pick(PEOPLE)[0]] });
  }
  many('catch-ups', 'demo-catch-marco', today, { name: 'Call Marco', people: ['p-marco'] });
  many('important-dates', 'demo-date-mum', shiftDay(today, 5), { name: 'Mum’s birthday', people: ['p-mum'], repeat: 'year' });

  // Money.
  const months = [...new Set(dates.map(monthStart))];
  months.forEach((month, index) => {
    put('budget', month, 20000);
    put('debt', month, 9000 - index * 1000);
    put('savings', month, 30000 + index * 2500);
    many('income', `demo-income-${month}`, month < dates[0] ? dates[0] : month, 45000);
  });
  for (const date of dates) {
    for (let count = between(0, 2); count > 0; count -= 1) {
      many('spending', `demo-spending-${date}-${count}`, date,
        { amount: between(6, 90) * 10, category: pick(['Food', 'Food', 'Transport', 'Fun', 'Home']) });
    }
  }
  many('bills', 'demo-bill-gym', shiftDay(today, 2), { name: 'Gym', amount: 1500, repeat: 'month' });
  many('checkups', 'demo-dentist', shiftDay(today, 1), { name: 'Dentist', repeat: '6 months' });

  // Projects with sessions, under Hobbies and Learning.
  const PROJECTS = [['demo-guitar', 'Guitar', 'hobbies'], ['demo-spanish', 'Spanish', 'learning'], ['demo-garden', 'Garden', 'hobbies']];
  for (const [id, name, tracker] of PROJECTS) {
    many('project', id, dates[0], { name, tracker, ...(id === 'demo-garden' && { away: true }) });
  }
  const sessions = new Map();
  for (const date of dates.slice(0, -1)) {
    for (const [project, , tracker] of PROJECTS.slice(0, 2)) {
      if (!chance(tracker === 'hobbies' ? 0.35 : 0.3)) continue;
      const start = (tracker === 'hobbies' ? 19 : 21) * 60 + between(0, 5) * 5;
      const length = between(4, 14) * 5;
      many('session', `demo-session-${date}-${tracker}`, date, {
        tracker, startedAt: moment(date, start), endedAt: moment(date, start + length), project,
        ...(chance(0.15) && { note: 'Slow, but it went well.' }),
      });
      sessions.set(`${date}/${tracker}`, length);
    }
  }
  for (const [key, length] of sessions) {
    const [date, tracker] = key.split('/');
    put(tracker, date, tracker === 'hobbies' ? true : length);
  }

  // Events, notes and decisions.
  const event = (id, days, value) => many('event', id, shiftDay(today, days), value);
  event('demo-climbing', 0, { name: 'Climbing', time: '10:00', repeat: 'week' });
  event('demo-dinner', 3, { name: 'Dinner with Ana', time: '19:00', people: ['p-ana'] });
  event('demo-trip', 9, { name: 'Trip to Baguio', endDate: shiftDay(today, 11) });
  const note = (id, days, value) => many('note', id, daysAgo(days), { ...value, createdAt: stamp(daysAgo(days)) });
  note('demo-thought', 1, { kind: 'inbox', text: 'Try the bakery near the station.' });
  note('demo-todo-train', 3, { kind: 'todo', text: 'Book the train', due: today });
  note('demo-todo-tap', 2, { kind: 'todo', text: 'Fix the kitchen tap', due: shiftDay(today, 5), priority: 'high' });
  note('demo-note', 6, { kind: 'note', text: 'Packing list\nCharger, towel, shoes.', notebook: 'Trips' });
  note('demo-wish', 20, { kind: 'wish', text: 'See the northern lights' });
  note('demo-note-weight', 8, { kind: 'note', text: 'Weigh before breakfast only.', about: ['weight'] });
  const decide = (id, days, decision, trackers) => many('decision', id, daysAgo(days), {
    decision, regret: 'Fewer late evenings with friends', revisit: shiftDay(daysAgo(days), 42), trackers,
  });
  decide('demo-screens', 56, 'No screens after 10 PM', ['sleep', 'mood']);
  decide('demo-block', 34, 'Start Base block', ['training', 'weight', 'sleep']);

  const TRACKED = ['mood', 'energy', 'stress', 'meditation', 'custom-habit', 'journal', 'sleep', 'weight', 'training', 'water',
    'fasting', 'checkups', 'people', 'catch-ups', 'important-dates', 'work', 'spending', 'income', 'budget', 'bills', 'debt',
    'savings', 'hobbies', 'learning'];
  const settings = TRACKERS.map(({ id }) => ({ id, on: TRACKED.includes(id), editedAt: stamp(today) }));
  return buildBackup({ entries, settings }, now);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  if (!output) {
    console.error('Usage: node tests/demoseed.mjs <output file>');
    process.exit(1);
  }
  // 'wx' never overwrites, so a real backup cannot be replaced by test data.
  writeFileSync(output, JSON.stringify(buildDemoSeed()), { flag: 'wx' });
  console.log(`Wrote test data to ${output}`);
}
