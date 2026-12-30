import { localDate, dayLabel, dateLabel, shiftDay } from './trackers.js';
import { dayAndMonth, fullDate } from './due.js';
import {
  EXERCISE, WORKOUT, PLAN, PROGRAM, KINDS, EXERCISE_NAME_LIMIT, exercisesOf, pastExercises, unfinishedWorkout, lastSets,
  prefill, setText, nextWorkout, weekText, workoutMinutes, historyByDate, historyDays, weekdaysText, plansOf,
  runningProgram, bestSet, sessionsByDay, planAddExercise, planRemoveExercise, planReopen, planRemoveWorkout,
} from './workout.js';
import {
  USUAL_LENGTH_WORKOUTS, readingsOf, usualWeekdays, daysPerWeek, usualWorkoutMinutes, setsByExercise, weeklyDays,
  sleepDays, usualValue, USUAL_WINDOW_DAYS,
} from './facts.js';
import { usualRange } from './daily.js';
import { el, button, field, say, replaceHash, isRepeatTap, twoStep, note, withUnits } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { UNITS, inShownUnit, weightUnit } from './units.js';
import { change, openSession, sessionLink, startWorkout, STILL_UNFINISHED, TRAINING_HASH } from './workoutactions.js';
import { programView } from './programpage.js';
import { clockTime, lengthText } from './sleep.js';
import { openSheet } from './sheet.js';
import {
  icon, section, small, latestReading, mainButton, entryRows, historyByWeek, fourWeeks, weeklyCycle, weekdayName,
  findingLink, findingsSection, comparedWithSleep, dotPlot, dayStrip, foldRow, whole, wholeCardPlot,
} from './trackerparts.js';
import { switchOf } from './measurementspage.js';

const TRAINING_ID = 'training';
const EXERCISES_PATH = 'exercises';
const EXERCISES_HASH = `${TRAINING_HASH}/${EXERCISES_PATH}`;
const PROGRAM_PATH = 'program';
const NAME_TAKEN = 'That name is already in the list.';
const EXERCISE_RANGES = [{ days: 91, name: '3 months' }, { days: 182, name: '6 months' }];

const load = async () =>
  inShownUnit(await entriesOfTrackers(
    [WORKOUT.id, EXERCISE.id, PLAN.id, PROGRAM.id, TRAINING_ID, UNITS.id, 'sleep', 'sleep-times']));

const trainingReadings = (records) => readingsOf(records, TRAINING_ID, localDate());

const trainedDates = (records) =>
  new Set(historyDays(records, [...trainingReadings(records).keys()]).map(({ date }) => date));

const counted = (count, noun) => `${count} ${count === 1 ? noun : `${noun}s`}`;

const exerciseLink = (id, name) => el('a', { href: `${EXERCISES_HASH}/${encodeURIComponent(id)}` }, name);

const amountOfSet = (set, kind, unit) => (set.weight === undefined
  ? `${setText(set, kind)}${kind === 'time' ? '' : ' reps'}`
  : `${set.weight} ${unit} × ${set[KINDS[kind].field]}`);

// Weight once, then each count: "70 kg × 8, 8, 7".
function setsInShort(sets, kind, unit) {
  const { field: countField } = KINDS[kind];
  const counts = sets.map((set) => `${set[countField]}${kind === 'time' ? ' s' : ''}`);
  const [first] = sets;
  if (first.weight !== undefined && sets.every((set) => set.weight === first.weight)) {
    return `${first.weight} ${unit} × ${counts.join(', ')}`;
  }
  return sets.map((set) => setText(set, kind, unit)).join(', ');
}

function withRunningLine(view) {
  const running = el('div', {});
  return {
    element: el('div', {}, running, view.element),
    show(records) {
      const workout = unfinishedWorkout(records);
      const day = workout && workout.date !== localDate() ? `${dayLabel(workout.date, localDate())}, ` : '';
      running.replaceChildren(...(workout
        ? [sessionLink(`Workout running since ${day}${clockTime(workout.value.startedAt)}`)]
        : []));
      view.show(records);
    },
  };
}

// What a plan asks of one exercise, with the weight and reps last used.
function plannedRow(records, { exerciseId, name, kind, sets, target }) {
  const previous = lastSets(records, exerciseId);
  const unit = weightUnit(records);
  const { field: countField } = KINDS[kind];
  const weight = prefill(previous, [], target, countField)?.weight;
  const each = target === undefined ? counted(sets, 'set') : `${sets} × ${target}${kind === 'time' ? ' s' : ''}`;
  return {
    key: exerciseId,
    name: exerciseLink(exerciseId, name),
    detail: previous.length ? `Last time: ${previous.map((set) => set[countField]).join(', ')}` : undefined,
    value: weight === undefined ? each : `${each}, ${weight} ${unit}`,
  };
}

const sizeOf = (exercises) =>
  `${counted(exercises.length, 'exercise')}, ${counted(exercises.reduce((total, { sets }) => total + sets, 0), 'set')}`;

const namesOf = (exercises) =>
  exercises.map(({ name }, index) => (index ? name.toLowerCase() : name)).join(', ');

const foldOf = (title, line, rows, open = false) => el('details', { className: 'next-fold', open },
  el('summary', {}, el('span', {}, el('strong', {}, title), small(line)), icon('down', 'icon muted')), rows);

function nextBlock(records, refresh) {
  const today = localDate();
  const next = nextWorkout(records, today);
  const empty = button('Empty workout', () => startWorkout(refresh));
  if (!next) {
    return [
      note('No workout is planned. Set up a plan on Program, or start an empty one.'),
      el('div', { className: 'actions' }, mainButton('Empty workout', () => startWorkout(refresh))),
    ];
  }
  const { name, exercises } = next.plan.value;
  return [
    ...latestReading(next.date === today ? 'Today' : dayLabel(next.date, today), name,
      next.program && `${next.program.value.name}, ${weekText(next.program, today).toLowerCase()}`),
    el('div', { className: 'actions' },
      mainButton('Start', () => startWorkout(refresh, next.plan), { 'aria-label': `Start next workout: ${name}` }), empty),
    foldOf(sizeOf(exercises), namesOf(exercises), entryRows(exercises.map((exercise) => plannedRow(records, exercise)))),
  ];
}

function overview(refresh) {
  const next = el('section', {});
  const weeks = el('div', {});
  return {
    element: el('div', {}, next, weeks, findingLink([TRAINING_ID], `${TRAINING_HASH}/patterns`)),
    show(records) {
      const today = localDate();
      next.replaceChildren(...nextBlock(records, refresh));
      const trained = trainedDates(records);
      const [last] = historyByDate(records);
      weeks.replaceChildren(fourWeeks(today, (date) => trained.has(date), {
        label: 'Days you trained', caption: 'Filled: a day you trained.',
        side: last ? `Last: ${dayLabel(last.date, today)}, ${workoutMinutes(last)} min` : '',
      }));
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

function exerciseRow(records, { id, name }) {
  const today = localDate();
  const sessions = sessionsByDay(records, id);
  const last = sessions.at(-1);
  if (!last) return { key: id, name: exerciseLink(id, name), value: '' };
  const unit = weightUnit(records);
  const every = sessions.flatMap(({ sets }) => sets);
  return {
    key: id,
    name: exerciseLink(id, name),
    detail: `${setsInShort(last.sets, last.kind, unit)}, ${dayLabel(last.date, today)}`,
    value: amountOfSet(bestSet(every, last.kind), last.kind, unit),
  };
}

// Grouped by the running program's workouts, or by the plans when none is running.
function exerciseGroups(records) {
  const program = runningProgram(records);
  const plans = plansOf(records);
  const shown = program ? program.value.planIds.flatMap((id) => plans.filter((plan) => plan.id === id)) : plans;
  const known = new Map([...exercisesOf(records), ...pastExercises(records)].map((exercise) => [exercise.id, exercise]));
  const placed = new Set();
  const groups = shown.map(({ value }) => ({
    name: value.name,
    exercises: value.exercises.flatMap(({ exerciseId }) => {
      const exercise = known.get(exerciseId);
      if (!exercise || placed.has(exerciseId)) return [];
      placed.add(exerciseId);
      return [exercise];
    }),
  }));
  const rest = [...known.values()].filter(({ id }) => !placed.has(id));
  return [...groups, { name: groups.length ? 'Not in this program' : 'Exercises', exercises: rest }]
    .filter(({ exercises }) => exercises.length);
}

function exercisesView(refresh) {
  const list = el('div', {});
  return {
    element: el('div', {}, list, el('details', {}, el('summary', {}, 'Add an exercise'), exerciseForm(refresh))),
    show(records) {
      list.replaceChildren(...exerciseGroups(records).map(({ name, exercises }) => el('section', {},
        el('div', { className: 'headed' }, el('h2', {}, name), el('span', { className: 'muted small' }, 'Best set')),
        entryRows(exercises.map((exercise) => exerciseRow(records, exercise))))));
    },
  };
}

function progressOf(sessions, days, unit, size) {
  const { kind } = sessions.at(-1);
  const { field: countField } = KINDS[kind];
  const weighted = sessions.some(({ sets }) => sets.some(({ weight }) => weight !== undefined));
  const today = localDate();
  const from = shiftDay(today, 1 - days);
  const points = sessions.filter(({ date }) => date >= from).flatMap(({ date, sets }) => {
    const best = bestSet(sets, kind);
    const value = weighted ? best.weight : best[countField];
    return value === undefined ? [] : [{ date, value }];
  });
  if (!points.length) return [note('No sessions in this range.')];
  const measure = weighted ? unit : (kind === 'time' ? 's' : 'reps');
  const [first] = points;
  const change = Math.round((points.at(-1).value - first.value) * 10) / 10;
  const changed = change
    ? `${Math.abs(change)} ${measure} ${change > 0 ? 'more' : 'less'} than on ${dayAndMonth(first.date)}`
    : `Same as on ${dayAndMonth(first.date)}`;
  return [
    el('p', { className: 'muted' }, changed),
    dotPlot({
      label: `Best set in each session, in ${measure}, from ${first.value} to ${points.at(-1).value}`,
      points, from: first.date, to: today, integer: !weighted, size,
    }),
    small(`One dot for each session: its ${weighted ? 'heaviest' : (kind === 'time' ? 'longest' : 'biggest')} set, in ${measure}.`),
  ];
}

function exerciseView(itemId, refresh) {
  const element = el('div', {});
  let range = 0;
  let records = [];

  function draw() {
    const exercise = [...exercisesOf(records), ...pastExercises(records)]
      .find(({ id }) => encodeURIComponent(id) === itemId);
    if (!exercise) return replaceHash(EXERCISES_HASH);
    document.getElementById('tracker-title').textContent = exercise.name;
    const today = localDate();
    const unit = weightUnit(records);
    const sessions = sessionsByDay(records, exercise.id);
    const planned = plansOf(records).flatMap(({ value }) => value.exercises)
      .find(({ exerciseId }) => exerciseId === exercise.id);
    const target = planned
      ? `Target: ${planned.target === undefined ? counted(planned.sets, 'set') : `${planned.sets} × ${planned.target}${planned.kind === 'time' ? ' s' : ''}`}`
      : 'Not in this program';
    const removeOwn = exercise.own ? [el('div', { className: 'actions' }, button('Remove exercise', () => {
      if (isRepeatTap('remove exercise')) return;
      change(EXERCISE, (current) => planRemoveExercise(current, exercise.id), refresh);
    }, { 'aria-label': `Remove ${exercise.name}` }))] : [];

    const last = sessions.at(-1);
    if (!last) return element.replaceChildren(el('p', { className: 'muted' }, target), note('No sets logged yet.'), ...removeOwn);
    const every = sessions.flatMap(({ sets }) => sets);
    const best = bestSet(every, last.kind);
    const bestDay = sessions.find(({ sets }) => sets.includes(best)).date;
    const top = bestSet(last.sets, last.kind);
    const [value, under] = top.weight === undefined
      ? [amountOfSet(top, last.kind, unit), dayLabel(last.date, today)]
      : [`${top.weight} ${unit}`, `× ${top[KINDS[last.kind].field]}, ${dayLabel(last.date, today)}`];
    const row = (name, text, date) => ({ name, value: text, detail: dateLabel(date, today) });

    element.replaceChildren(
      el('p', { className: 'reading' }, ...withUnits(value)),
      el('p', { className: 'muted' }, under),
      el('p', { className: 'muted' }, target),
      switchOf('Range', EXERCISE_RANGES.map(({ name }) => name), range, (chosen) => {
        range = chosen;
        draw();
        element.querySelectorAll('.switch button')[chosen].focus();
      }),
      ...progressOf(sessions, EXERCISE_RANGES[range].days, unit),
      section('Sets', entryRows([
        row('Last', setsInShort(last.sets, last.kind, unit), last.date),
        row('Best', amountOfSet(best, last.kind, unit), bestDay),
        row('At the start', amountOfSet(bestSet(sessions[0].sets, sessions[0].kind), sessions[0].kind, unit), sessions[0].date),
      ])),
      el('details', {}, el('summary', {}, `All ${counted(sessions.length, 'session')}`),
        entryRows([...sessions].reverse().map(({ date, sets, kind }) =>
          ({ key: date, name: fullDate(date), detail: setsInShort(sets, kind, unit), value: '' })))),
      ...removeOwn);
  }

  return {
    element,
    show(saved) {
      records = saved;
      draw();
    },
  };
}

function workoutSheet({ id, date, value }, unit, refresh) {
  const name = `${value.planName ?? 'Workout'}, ${fullDate(date)}`;
  const reopen = button('Reopen', async () => {
    if (isRepeatTap('reopen')) return;
    dialog.close();
    const written = await change(WORKOUT, (records) => planReopen(records, id), refresh);
    if (!written) return;
    if (!written.length) return say(STILL_UNFINISHED);
    openSession();
  }, { 'aria-label': `Reopen: ${name}` });
  const remove = twoStep({
    action: `remove workout ${id}`, trigger: 'Remove', question: 'Remove this workout?', confirm: 'Remove',
    className: 'remove', 'aria-label': `Remove: ${name}`,
    async run() {
      dialog.close();
      await change(WORKOUT, (records) => planRemoveWorkout(records, id), refresh);
    },
  });
  const dialog = openSheet({
    title: name,
    content: [
      entryRows(value.exercises.map(({ exerciseId, name: exercise, sets, kind }) =>
        ({ key: exerciseId, name: exercise, detail: setsInShort(sets, kind, unit), value: '' }))),
      ...(value.note ? [small(value.note)] : []),
    ],
    actions: [button('Close', () => dialog.close()), reopen, remove],
  });
}

const setCount = (workouts) => workouts.reduce((total, { value }) =>
  total + value.exercises.reduce((sum, { sets }) => sum + sets.length, 0), 0);

function historyWeeks(records, refresh) {
  const today = localDate();
  const unit = weightUnit(records);
  const items = historyDays(records, [...trainingReadings(records).keys()]).map(({ date, workout }) => {
    if (!workout) return { date, key: date, name: 'Trained', detail: dayLabel(date, today), value: '' };
    const { startedAt, planName, note: remark } = workout.value;
    return {
      date, workout, key: workout.id, name: planName ?? 'Workout', value: `${workoutMinutes(workout)} min`,
      detail: `${dayLabel(date, today)}, ${clockTime(startedAt)}, ${counted(setCount([workout]), 'set')}`,
      note: remark,
      label: `Open the workout of ${fullDate(date)}`,
      onOpen: () => workoutSheet(workout, unit, refresh),
    };
  });
  return items.length
    ? historyByWeek(items, (week) => {
      const workouts = week.flatMap(({ workout }) => (workout ? [workout] : []));
      return workouts.length
        ? `${counted(workouts.length, 'workout')}, ${counted(setCount(workouts), 'set')}`
        : counted(week.length, 'day');
    }, today)
    : [note('No workouts yet.')];
}

function historyView(refresh) {
  const element = el('div', {});
  return { element, show: (records) => element.replaceChildren(...historyWeeks(records, refresh)) };
}

function usualRows(records, today) {
  const readings = trainingReadings(records);
  const weekdays = usualWeekdays(readings, today);
  const perWeek = daysPerWeek(readings, today);
  const length = usualWorkoutMinutes(records, today);
  const earliest = shiftDay(today, -USUAL_WINDOW_DAYS);
  const lengths = historyByDate(records).filter(({ date }) => date >= earliest).map(workoutMinutes);
  const range = usualRange(lengths, USUAL_LENGTH_WORKOUTS);
  const afterWeeks = 'Appears after 4 weeks';
  return [
    { name: 'Days', value: weekdays === null ? 'Not yet' : weekdaysText(weekdays) || 'No usual days', detail: weekdays === null ? afterWeeks : undefined },
    { name: 'Workouts', value: perWeek === null ? 'Not yet' : `${Number(perWeek.toFixed(1))} a week`, detail: perWeek === null ? afterWeeks : undefined },
    {
      name: 'Length',
      value: length === null ? 'Not yet' : lengthText(Math.round(length)),
      detail: length === null
        ? `Needs ${USUAL_LENGTH_WORKOUTS} finished workouts in 8 weeks`
        : range && `Mostly ${Math.round(range.low)} to ${Math.round(range.high)} min`,
    },
  ];
}

export function trainingCycle(records, today) {
  const days = weeklyDays(trainingReadings(records), today);
  if (!days) return [note('Appears after 4 weeks of training days.')];
  const statement = days.peak === null
    ? 'No weekday stands out.'
    : `You trained most on ${weekdayName(days.peak)}s, ${days.seen} of the last 8 weeks.`;
  return weeklyCycle({
    statement, values: days.values, words: (value) => `${value} of 8`, peak: days.peak,
    caption: 'Each column: days you trained on that weekday, over the last 8 weeks.',
  });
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
  const findings = findingsSection([TRAINING_ID], 'Training');
  return {
    element,
    show(records) {
      const today = localDate();
      const nights = sleepDays(records, today);
      element.replaceChildren(
        section('What is usual', entryRows(usualRows(records, today))),
        section('Weekly cycle', ...trainingCycle(records, today)),
        findings,
        section('Sets by exercise', setsTable(records)),
        ...(nights.size ? [section('Compare with Sleep', ...comparedWithSleep(records, today,
          [{ name: 'Training', marked: trainedDates(records), what: 'a workout' }],
          usualValue(readingsOf(records, 'sleep', today), today) * 60 || null))] : []));
    },
  };
}

// The heaviest set of each session of one exercise, chosen from those with sets.
function progressCard() {
  const element = el('div', {});
  let range = 0;
  let exerciseId;
  let records = [];

  function draw() {
    const trained = [...exercisesOf(records), ...pastExercises(records)]
      .filter(({ id }, index, all) => all.findIndex((other) => other.id === id) === index && sessionsByDay(records, id).length);
    if (!trained.length) return element.replaceChildren(note('No sets logged yet.'));
    const exercise = trained.find(({ id }) => id === exerciseId) ?? trained[0];
    const select = el('select', { 'aria-label': 'Exercise' }, ...trained.map(({ id, name }) => el('option', { value: id }, name)));
    select.value = exercise.id;
    select.dataset.key = 'exercise';
    select.onchange = () => {
      exerciseId = select.value;
      draw();
      element.querySelector('select').focus();
    };
    return element.replaceChildren(
      el('div', { className: 'chart-choices' }, select,
        switchOf('Range', EXERCISE_RANGES.map(({ name }) => name), range, (chosen) => {
          range = chosen;
          draw();
          element.querySelectorAll('.switch button')[chosen].focus();
        }), exerciseLink(exercise.id, 'All its sets')),
      ...progressOf(sessionsByDay(records, exercise.id), EXERCISE_RANGES[range].days, weightUnit(records), wholeCardPlot()));
  }
  return {
    element,
    show(saved) {
      records = saved;
      draw();
    },
  };
}

function widePage(refresh) {
  const findings = findingsSection([TRAINING_ID], 'Training', 'Finding');
  const program = programView(refresh);
  const progress = progressCard();
  const exercises = exercisesView(refresh);
  const next = withRunningLine({ element: el('div', {}), show() {} });
  const programCard = whole(el('section', {}, program.element));
  const progressSection = whole(section('Progress', progress.element, foldRow('All exercises', exercises.element)));
  return (records) => {
    const today = localDate();
    const trained = trainedDates(records);
    const [last] = historyByDate(records);
    for (const part of [next, program, progress, exercises]) part.show(records);
    return {
      main: [
        section('Next workout', next.element, ...nextBlock(records, refresh),
          el('h3', {}, 'Last 4 weeks'),
          dayStrip(today, (date) => trained.has(date), 'Days you trained'),
          small(last ? `Last: ${dayLabel(last.date, today)}, ${workoutMinutes(last)} min` : 'Filled: a day you trained.')),
        findings,
        programCard,
        progressSection,
        section('What is usual', entryRows(usualRows(records, today))),
        section('Weekly cycle', ...trainingCycle(records, today)),
        section('Sets by exercise', setsTable(records)),
      ],
      side: [section('History', ...historyWeeks(records, refresh))],
    };
  };
}

export const TRAINING_PAGES = {
  load,
  wide: widePage,
  pages: [
    { path: '', label: 'Overview', view: (refresh) => withRunningLine(overview(refresh)) },
    { path: PROGRAM_PATH, label: 'Program', view: (refresh) => withRunningLine(programView(refresh)) },
    {
      path: EXERCISES_PATH,
      label: 'Exercises',
      view: (refresh) => withRunningLine(exercisesView(refresh)),
      itemView: (itemId, refresh) => withRunningLine(exerciseView(itemId, refresh)),
    },
    { path: 'history', label: 'History', view: (refresh) => withRunningLine(historyView(refresh)) },
    { path: 'patterns', label: 'Patterns', view: () => withRunningLine(patternsView()) },
  ],
};
