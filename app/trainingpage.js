import { localDate, dayLabel } from './trackers.js';
import { dayAndMonth, fullDate } from './due.js';
import {
  EXERCISE, WORKOUT, PLAN, PROGRAM, KINDS, EXERCISE_NAME_LIMIT, exercisesOf, pastExercises, unfinishedWorkout, lastSets,
  setsText, planText, nextWorkout, weekText, workoutMinutes, historyByDate, historyDays, historyOf, weekdaysText,
  planAddExercise, planRemoveExercise, planReopen, planRemoveWorkout,
} from './workout.js';
import {
  USUAL_LENGTH_WORKOUTS, readingsOf, usualWeekdays, daysPerWeek, weeklyWorkoutCounts, usualWorkoutMinutes,
  setsByExercise,
} from './facts.js';
import { exerciseCharts } from './charts.js';
import { figure, forgetFigures } from './chartspage.js';
import { byId, el, button, field, say, reconcile, replaceHash, isRepeatTap, twoStep, factList, note } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { UNITS, inShownUnit, weightUnit } from './units.js';
import { unitsControl } from './unitspanel.js';
import { MEASUREMENT_IDS } from './measurements.js';
import { measurementsView } from './measurementspage.js';
import { change, openSession, sessionLink, startWorkout, STILL_UNFINISHED, TRAINING_HASH } from './workoutactions.js';
import { programView } from './programpage.js';
import { stopRest } from './restbar.js';
import { clockTime } from './sleep.js';

const TRAINING_ID = 'training';
const EXERCISES_PATH = 'exercises';
const EXERCISES_HASH = `${TRAINING_HASH}/${EXERCISES_PATH}`;
const PROGRAM_PATH = 'program';
const NAME_TAKEN = 'That name is already in the list.';
const NO_WORKOUTS = 'No finished workouts yet.';

const load = async () =>
  inShownUnit(await entriesOfTrackers(
    [WORKOUT.id, EXERCISE.id, PLAN.id, PROGRAM.id, TRAINING_ID, UNITS.id, ...MEASUREMENT_IDS]));

const trainingReadings = (records) => readingsOf(records, TRAINING_ID, localDate());

const minutesText = (minutes) => `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;

const lineItem = (name, ...details) => el('li', {},
  el('span', { className: 'item-name' }, name),
  ...details.map((detail) => el('span', { className: 'detail' }, detail)));

const performedList = (exercises, unit) => el('ul', {}, ...exercises.map(({ name, sets, kind }) =>
  lineItem(name, setsText(sets, kind, unit))));

function withRunningLine(view) {
  const running = el('div', {});
  return {
    element: el('div', {}, running, view.element),
    show(records) {
      const workout = unfinishedWorkout(records);
      if (!workout) stopRest();
      const day = workout && workout.date !== localDate() ? `${dayLabel(workout.date, localDate())}, ` : '';
      running.replaceChildren(...(workout
        ? [sessionLink(`Workout running since ${day}${clockTime(workout.value.startedAt)}`)]
        : []));
      view.show(records);
    },
  };
}

function nextBlock(records, refresh) {
  const today = localDate();
  const next = nextWorkout(records, today);
  if (!next) return [];
  const { name, exercises } = next.plan.value;
  const rows = exercises.map(({ exerciseId, name: exerciseName, kind, sets, target }) => {
    const previous = lastSets(records, exerciseId);
    return lineItem(exerciseName, planText({ sets, target }, kind),
      ...(previous.length ? [`Last time: ${setsText(previous, kind, weightUnit(records))}`] : []));
  });
  return [
    el('h2', {}, 'Next workout'),
    el('p', {}, `${name}, ${next.date === today ? 'Today' : dayLabel(next.date, today)}`),
    ...(next.program ? [el('p', { className: 'detail' }, `${next.program.value.name}, ${weekText(next.program, today)}`)] : []),
    el('ul', { className: 'due-items' }, ...rows),
    el('div', { className: 'actions' },
      button('Start', () => startWorkout(refresh, next.plan), { 'aria-label': `Start next workout: ${name}` })),
  ];
}

function lastBlock(records) {
  const [last] = historyByDate(records);
  if (!last) return [note(NO_WORKOUTS)];
  const { planName, exercises } = last.value;
  const summary = [fullDate(last.date), planName, minutesText(workoutMinutes(last))].filter(Boolean).join(', ');
  return [el('p', {}, summary), performedList(exercises, weightUnit(records))];
}

const weeksBlock = (records) => factList(weeklyWorkoutCounts(records, localDate()).map(({ start, count }, index) =>
  [index ? `Week of ${dayAndMonth(start)}` : 'This week', count ? String(count) : 'none']));

function programLink() {
  const link = el('a', { href: `${TRAINING_HASH}/${PROGRAM_PATH}` }, 'Programs and plans');
  link.onclick = (event) => {
    event.preventDefault();
    replaceHash(link.getAttribute('href'));
  };
  return el('p', {}, link);
}

function overview(refresh) {
  const next = el('section', {});
  const last = el('section', {});
  const weeks = el('section', {});
  const start = button('Start empty workout', () => startWorkout(refresh));
  const units = unitsControl(refresh);
  return {
    element: el('div', {}, next, el('div', { className: 'actions' }, start), last, weeks, programLink(), units.element),
    show(records) {
      units.show(records);
      next.replaceChildren(...nextBlock(records, refresh));
      last.replaceChildren(el('h2', {}, 'Last workout'), ...lastBlock(records));
      weeks.replaceChildren(el('h2', {}, 'Past 4 weeks'), weeksBlock(records));
    },
  };
}

function exerciseForm(refresh) {
  const name = el('input', { type: 'text', maxLength: EXERCISE_NAME_LIMIT, autocomplete: 'off' });
  const kind = el('select', {}, ...Object.entries(KINDS).map(([value, { label }]) => el('option', { value }, label)));
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), field('Logged as', kind),
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Add')));
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (isRepeatTap('add exercise')) return;
    if (!name.value.trim()) return say('Enter a name.');
    const added = { name: name.value, kind: kind.value };
    const written = await change(EXERCISE, (records) =>
      planAddExercise(records, added, crypto.randomUUID(), localDate()), refresh);
    if (!written) return;
    if (!written.length) return say(NAME_TAKEN);
    form.reset();
  };
  return form;
}

const exerciseRows = (exercises, refresh) => exercises.map(({ id, name, own }) => ({
  key: id,
  signature: name,
  build: () => el('li', {},
    el('span', {}, el('a', { href: `${EXERCISES_HASH}/${encodeURIComponent(id)}` }, name)),
    ...(own ? [button('Remove', () => {
      if (isRepeatTap('remove exercise')) return;
      change(EXERCISE, (current) => planRemoveExercise(current, id), refresh);
    }, { className: 'remove', 'aria-label': `Remove ${name}` })] : [])),
}));

function exercisesView(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'Exercises');
  const list = el('ul', { className: 'due-list' });
  const pastList = el('ul', { className: 'due-list' });
  const past = el('section', {}, el('h2', {}, 'Past exercises'), pastList);
  return {
    element: el('div', {}, heading, list,
      el('details', {}, el('summary', {}, 'Add an exercise'), exerciseForm(refresh)), past),
    show(records) {
      reconcile(list, exerciseRows(exercisesOf(records), refresh), heading);
      const gone = pastExercises(records);
      past.hidden = !gone.length;
      reconcile(pastList, exerciseRows(gone, refresh), heading);
    },
  };
}

function exerciseView(itemId) {
  const element = el('div', {});
  return {
    element,
    show(records) {
      const exercise = [...exercisesOf(records), ...pastExercises(records)]
        .find(({ id }) => encodeURIComponent(id) === itemId);
      if (!exercise) return replaceHash(EXERCISES_HASH);
      forgetFigures();
      const sessions = historyOf(records, exercise.id);
      element.replaceChildren(
        el('h2', {}, exercise.name),
        ...exerciseCharts(records, exercise.id, localDate()).map(({ name, chart }) => figure(name, chart)),
        sessions.length
          ? el('ul', { className: 'due-items' }, ...sessions.map(({ date, sets, kind }) =>
            lineItem(fullDate(date), setsText(sets, kind, weightUnit(records)))))
          : note(NO_WORKOUTS));
    },
  };
}

function workoutEntry({ id, date, value }, unit, refresh) {
  const day = value.planName ? `${fullDate(date)}, ${value.planName}` : fullDate(date);
  const item = el('li', {});

  const reopen = button('Reopen', async () => {
    if (isRepeatTap('reopen')) return;
    const written = await change(WORKOUT, (records) => planReopen(records, id), refresh);
    if (!written) return;
    if (!written.length) return say(STILL_UNFINISHED);
    openSession();
  }, { 'aria-label': `Reopen: ${day}` });
  const remove = twoStep({
    action: `remove workout ${id}`, trigger: 'Remove', question: 'Remove this workout?', confirm: 'Remove',
    className: 'remove', 'aria-label': `Remove: ${day}`,
    async run() {
      const index = [...item.parentElement.children].indexOf(item);
      const list = item.parentElement;
      const written = await change(WORKOUT, (records) => planRemoveWorkout(records, id), refresh);
      if (!written?.length) return;
      const neighbour = list.children[Math.min(index, list.children.length - 1)];
      (neighbour?.querySelector('summary') ?? byId('tracker-title')).focus();
    },
  });

  item.append(el('details', {}, el('summary', {}, day),
    performedList(value.exercises, unit),
    el('div', { className: 'actions' }, reopen, remove)));
  return item;
}

function historyView(refresh) {
  const list = el('ul', { className: 'due-items' });
  const empty = note('No readings yet.');
  return {
    element: el('div', {}, empty, list),
    show(records) {
      const days = historyDays(records, [...trainingReadings(records).keys()]);
      empty.hidden = days.length > 0;
      reconcile(list, days.map(({ date, workout }) => ({
        key: workout?.id ?? date,
        signature: workout ? `${workout.editedAt} ${weightUnit(records)}` : 'trained',
        build: () => (workout ? workoutEntry(workout, weightUnit(records), refresh) : lineItem(fullDate(date), 'Trained')),
      })), empty);
    },
  };
}

function usualFactsOf(records) {
  const today = localDate();
  const readings = trainingReadings(records);
  const weekdays = usualWeekdays(readings, today);
  const perWeek = daysPerWeek(readings, today);
  const length = usualWorkoutMinutes(records, today);
  return [
    ['Workouts per week', perWeek === null
      ? 'Workouts per week appear after 4 weeks of readings.'
      : `${Number(perWeek.toFixed(1))} training days on average`],
    ['Usual days', weekdays === null
      ? 'Usual days appear after 4 weeks of readings.'
      : weekdaysText(weekdays) || 'No usual days'],
    ['Usual length', length === null
      ? `Usual length appears after ${USUAL_LENGTH_WORKOUTS} finished workouts in 8 weeks.`
      : minutesText(Math.round(length))],
  ];
}

function setsTable(records) {
  const rows = setsByExercise(records, localDate());
  if (!rows.length) return note('No sets logged this month or last.');
  const row = (cell, values) => el('tr', {}, ...values.map((value) => el(cell, {}, String(value))));
  return el('table', {},
    el('thead', {}, row('th', ['Exercise', 'This month', 'Last month'])),
    el('tbody', {}, ...rows.map(({ name, thisMonth, lastMonth }) => row('td', [name, thisMonth, lastMonth]))));
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show(records) {
      element.replaceChildren(factList(usualFactsOf(records)), el('h2', {}, 'Sets by exercise'), setsTable(records));
    },
  };
}

export const TRAINING_PAGES = {
  load,
  pages: [
    { path: '', label: 'Overview', view: (refresh) => withRunningLine(overview(refresh)) },
    { path: PROGRAM_PATH, label: 'Program', view: (refresh) => withRunningLine(programView(refresh)) },
    {
      path: EXERCISES_PATH,
      label: 'Exercises',
      view: (refresh) => withRunningLine(exercisesView(refresh)),
      itemView: (itemId) => withRunningLine(exerciseView(itemId)),
    },
    { path: 'measurements', label: 'Measurements', view: (refresh) => withRunningLine(measurementsView(refresh)) },
    { path: 'history', label: 'History', view: (refresh) => withRunningLine(historyView(refresh)) },
    { path: 'patterns', label: 'Patterns', view: () => withRunningLine(patternsView()) },
  ],
};
