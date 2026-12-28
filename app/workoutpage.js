import { dayAndMonth, fullDate } from './due.js';
import { localDate } from './trackers.js';
import {
  EXERCISE, WORKOUT, PLAN, KINDS, exercisesOf, unfinishedWorkout, lastSets, prefill, parseSet, planInclude,
  planExclude, planLogSet, planRemoveSet, planChangeSet, planWorkoutNote, planFinish, planDiscard, isExerciseDone,
  currentExercise, lastSetAt, recentRests,
} from './workout.js';
import { UNITS, inShownUnit, weightUnit, withSetUnit, nameWithUnit } from './units.js';
import { REST_CHOICES, restSeconds, countdown } from './rest.js';
import { usualRange } from './daily.js';
import { byId, el, button, field, say, enqueue, replaceHash, isRepeatTap, twoStep, saveWithUndo, withUnits, saving } from './ui.js';
import { openSheet } from './sheet.js';
import { entriesOfTrackers } from './store.js';
import { change, WORKOUT_HASH, TRAINING_HASH } from './workoutactions.js';
import { icon, mainButton, usualRuler, small } from './trackerparts.js';

const LOAD_FAILED = "Couldn't open your workout. Close the app and open it again.";
const NOTHING_LOGGED = 'Log a set first, or discard this workout.';
const CHOICE_KEY = 'anemoly.restSeconds';
const VIBRATE_MS = 400;
const RULER_SECONDS = 240;
const USUAL_RESTS = 4;
const WORKOUT_NOTE_LIMIT = 500;
// Past this a rest is not a rest any more, and the timer goes.
const LONGEST_TIMER_SECONDS = 3600;

const loadWorkouts = () => entriesOfTrackers([WORKOUT.id]);

// Storage and vibration are extras: neither may get in the way of logging.
function attempt(action) {
  try {
    return action();
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

let restChoice = restSeconds(attempt(() => localStorage.getItem(CHOICE_KEY)));
let ticker;
let buzzedFor;

const secondsSince = (at) => Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 1000));

const minutesSince = (at) => Math.floor(secondsSince(at) / 60);

function restChoiceField() {
  const select = el('select', {}, ...REST_CHOICES.map(([seconds, label]) => el('option', { value: seconds }, label)));
  select.value = restChoice;
  select.onchange = () => {
    restChoice = Number(select.value);
    attempt(() => localStorage.setItem(CHOICE_KEY, select.value));
  };
  return field('Vibrate after a rest of', select);
}

// The set's weight and count, typed. Resolves through `save`.
function setSheet({ title, kind, unit, values, save, remove }) {
  const { inputLabel, field: countField } = KINDS[kind];
  const count = el('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', defaultValue: String(values?.[countField] ?? '') });
  const weight = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', defaultValue: String(values?.weight ?? '') });
  const saveButton = mainButton('Save', async () => {
    const { set, error } = parseSet(kind, weight.value, count.value);
    if (error) return say(error);
    dialog.close();
    await save(set);
  });
  const dialog = openSheet({
    title,
    content: [el('div', { className: 'two-fields' }, field(inputLabel, count), field(nameWithUnit('Weight', unit), weight))],
    actions: [saveButton, button('Close', () => dialog.close()), ...(remove ? [button('Remove set', () => {
      dialog.close();
      remove();
    })] : [])],
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.tagName === 'INPUT') saveButton.click();
  });
  count.focus();
}

function noteSheet(value, save) {
  const text = el('textarea', { rows: 3, maxLength: WORKOUT_NOTE_LIMIT, defaultValue: value });
  const dialog = openSheet({
    title: 'Note',
    content: [field('About this workout', text)],
    actions: [mainButton('Save', async () => {
      dialog.close();
      await save(text.value);
    }), button('Close', () => dialog.close())],
  });
  text.focus();
}

function addExerciseSheet(available, include) {
  const select = el('select', {}, el('option', { value: '' }, 'Choose an exercise'),
    ...available.map(({ id, name }) => el('option', { value: id }, name)));
  const dialog = openSheet({
    title: 'Add an exercise',
    content: [field('Exercise', select)],
    actions: [mainButton('Add', () => {
      const exercise = available.find(({ id }) => id === select.value);
      if (!exercise) return say('Choose an exercise.');
      dialog.close();
      include(exercise);
    }), button('Close', () => dialog.close())],
  });
}

function activeView(refresh) {
  const element = el('div', { className: 'full-page' });
  let chosenId;
  // Reps and weight changed ahead of logging, by exercise.
  const changed = new Map();

  const finishButton = byId('workout-finish');

  function show(records, workout) {
    const { id, value } = workout;
    const unit = weightUnit(records);
    const exercises = value.exercises;
    const setCount = exercises.reduce((total, { sets }) => total + sets.length, 0);
    const exercise = currentExercise(exercises, chosenId);
    const allDone = exercises.length > 0 && exercises.every(isExerciseDone) && isExerciseDone(exercise);
    byId('workout-title').textContent = value.planName ?? 'Workout';

    const write = (message, plan) => saveWithUndo(message, saving(WORKOUT.id, plan), loadWorkouts, refresh);
    const finish = async () => {
      if (isRepeatTap('finish')) return;
      const written = await change(WORKOUT, (current) => planFinish(current, id), refresh);
      if (!written) return;
      if (!written.length) return say(NOTHING_LOGGED);
      const day = workout.date === localDate() ? 'today' : dayAndMonth(workout.date);
      say(`Workout saved. Training is marked for ${day}.`);
    };
    finishButton.onclick = finish;

    const include = (added) => {
      chosenId = added.id;
      change(WORKOUT, (current) => planInclude(current, id, added), refresh);
    };
    const ids = new Set(exercises.map(({ exerciseId }) => exerciseId));
    const available = exercisesOf(records).filter((candidate) => !ids.has(candidate.id));
    const addExercise = (className) => (available.length
      ? [button('Add exercise', () => addExerciseSheet(available, include), { className })] : []);

    const noteButton = button(value.note ? 'Edit note' : 'Add a note',
      () => noteSheet(value.note ?? '', (text) => write('Note saved.', (current) => planWorkoutNote(current, id, text))));
    const discard = twoStep({
      action: 'discard', trigger: 'Discard workout', confirm: 'Discard',
      question: `Discard the workout from ${fullDate(workout.date)} and all its sets?`,
      run: () => change(WORKOUT, (current) => planDiscard(current, id), refresh),
    });
    const doneText = () => `${minutesSince(value.startedAt)} min, ${setCount} ${setCount === 1 ? 'set' : 'sets'} done`;
    const summary = el('p', { className: 'muted workout-summary' }, doneText());
    const noteLine = value.note
      ? [el('p', { className: 'workout-note' }, icon('note'), el('span', {}, value.note))] : [];

    clearInterval(ticker);
    if (!exercise) {
      element.replaceChildren(summary, el('p', {}, 'Add an exercise to start.'), ...noteLine,
        el('div', { className: 'push' },
          el('div', { className: 'actions' }, ...addExercise('main')),
          el('div', { className: 'actions' }, noteButton), discard));
      return;
    }

    const { exerciseId, name, kind, sets, planned } = exercise;
    const { field: countField } = KINDS[kind];
    const previous = lastSets(records, exerciseId, workout);
    const next = changed.get(exerciseId) ?? prefill(previous, sets, planned?.target, countField);
    const number = sets.length + 1;
    const described = (set) => set?.[countField] !== undefined;
    const countWords = (set) => `${set[countField]} ${kind === 'time' ? 's' : 'reps'}`;
    const inWords = (set) => `${countWords(set)}${set.weight === undefined ? '' : ` at ${set.weight} ${unit}`}`;
    // A cell shows the count, and the weight only when it differs from last time.
    const cell = (set, before) => {
      if (!described(set)) return [];
      const count = kind === 'time' ? `${set[countField]} s` : String(set[countField]);
      const heavier = before !== undefined && set.weight !== undefined && set.weight !== before.weight;
      return withUnits(heavier ? `${count} × ${set.weight} ${unit}` : count);
    };
    const againstLast = (set, before) => {
      if (!before) return '';
      if (set.weight === before.weight && set[countField] === before[countField]) return ' The same as last time.';
      return ` Last time: ${set.weight === before.weight ? countWords(before) : inWords(before)}.`;
    };

    const logSet = async () => {
      if (isRepeatTap(`log ${exerciseId}`)) return;
      if (next?.[countField] === undefined) return changeNext();
      const set = { ...withSetUnit({ weight: next.weight, [countField]: next[countField] }, unit), at: new Date().toISOString() };
      if (set.weight === undefined) delete set.weight;
      changed.delete(exerciseId);
      chosenId = undefined;
      if (planned ? number < planned.sets : true) chosenId = exerciseId;
      await write('Set logged.', (current) => planLogSet(current, id, exerciseId, set, sets.length));
      element.querySelector('.push .main')?.focus({ preventScroll: true });
    };
    function changeNext() {
      setSheet({
        title: `${name}, set ${number}`, kind, unit, values: next,
        save: (set) => {
          changed.set(exerciseId, set);
          show(records, workout);
        },
      });
    }
    const changeLogged = (index) => setSheet({
      title: `${name}, set ${index + 1}`, kind, unit, values: sets[index],
      save: (set) => write('Set changed.', (current) => planChangeSet(current, id, exerciseId, index,
        { weight: undefined, ...withSetUnit(set, unit) }, sets.length)),
      remove: () => write('Set removed.', (current) => planRemoveSet(current, id, exerciseId, index, sets.length)),
    });

    const rows = Array.from({ length: Math.max(planned?.sets ?? 0, sets.length + (allDone ? 0 : 1)) }, (_, index) => {
      const logged = sets[index];
      const isNext = !allDone && index === sets.length;
      const assumed = [...sets, ...Array(Math.max(0, index - sets.length)).fill(next)];
      const upcoming = isNext ? next : prefill(previous, assumed, planned?.target, countField);
      const today = cell(logged ?? upcoming, previous[index]);
      return el('tr', { className: isNext ? 'next-set' : '' },
        el('td', {}, logged
          ? button(String(index + 1), () => changeLogged(index), { className: 'set-number', 'aria-label': `Change set ${index + 1}: ${name}` })
          : String(index + 1)),
        el('td', {}, ...cell(previous[index])),
        el('td', {}, ...today, ...(logged ? [el('span', { className: 'logged', role: 'img', 'aria-label': 'Done' }, icon('check'))] : [])));
    });

    const steps = el('div', { className: 'steps', role: 'img', 'aria-label': `Exercise ${exercises.indexOf(exercise) + 1} of ${exercises.length}` },
      ...exercises.map((one) => el('span', {}, el('i', {
        style: `width: ${Math.min(1, one.sets.length / (one.planned?.sets ?? Math.max(1, one.sets.length))) * 100}%`,
      }))));

    const picker = el('select', {}, ...exercises.map((one) => el('option', { value: one.exerciseId }, one.name)));
    picker.value = exerciseId;
    picker.onchange = () => {
      chosenId = picker.value;
      show(records, workout);
    };

    const lastAt = lastSetAt(workout);
    const rested = () => (lastAt ? secondsSince(lastAt) : null);
    const isResting = !allDone && lastAt && rested() < LONGEST_TIMER_SECONDS;
    const timer = el('p', { className: 'timer', role: 'timer' });
    const rests = recentRests(records);
    const range = usualRange(rests, USUAL_RESTS);
    const rulerHost = el('div', {});
    const drawRuler = () => rulerHost.replaceChildren(usualRuler({
      to: RULER_SECONDS, ...(range ?? {}), now: Math.min(rested(), RULER_SECONDS),
      ticks: [[0, '0'], [60, '1'], [120, '2'], [180, '3'], [RULER_SECONDS, '4 min']], past: rests,
      pastName: `Small marks: your last ${rests.length} rests.${restChoice ? ` The phone vibrates at ${countdown(restChoice)}.` : ''}`,
    }));

    const head = allDone
      ? [el('p', { className: 'reading' }, 'All sets done'), el('p', { className: 'muted' }, 'Finish when you are ready.')]
      : [
        el('p', { className: 'running-label' }, isResting ? `Rest, ${name}` : name),
        ...(isResting ? [timer] : []),
        el('p', { className: 'muted' }, described(next)
          ? `Next: set ${number}, ${inWords(next)}.${againstLast(next, previous[sets.length])}`
          : `Next: set ${number}.`),
      ];

    const excludeButton = sets.length ? [] : [button('Remove exercise', () => {
      chosenId = undefined;
      change(WORKOUT, (current) => planExclude(current, id, exerciseId), refresh);
    }, { 'aria-label': `Remove exercise: ${name}` })];

    const focused = [...element.querySelectorAll('button, select')].indexOf(document.activeElement);
    element.replaceChildren(
      summary, steps, ...head,
      ...(exercises.length > 1 ? [field('Exercise', picker)] : []),
      el('table', { className: 'set-table' },
        el('thead', {}, el('tr', {}, ...['Set', 'Last time', 'Today'].map((title) => el('th', { scope: 'col' }, title)))),
        el('tbody', {}, ...rows)),
      ...noteLine,
      el('div', { className: 'push' },
        ...(isResting ? [rulerHost] : []),
        el('div', { className: 'actions' }, allDone
          ? mainButton('Finish workout', finish)
          : mainButton(`Log set ${number}`, logSet)),
        el('div', { className: 'actions' },
          allDone ? button(`Log another ${name} set`, () => {
            chosenId = exerciseId;
            setSheet({
              title: `${name}, set ${number}`, kind, unit, values: next,
              save: (set) => write('Set logged.', (current) => planLogSet(current, id, exerciseId,
                { ...withSetUnit(set, unit), at: new Date().toISOString() }, sets.length)),
            });
          }) : button('Change this set', changeNext),
          noteButton),
        el('div', { className: 'actions' }, ...addExercise(''), ...excludeButton),
        restChoiceField(),
        discard));
    element.querySelectorAll('button, select')[focused]?.focus({ preventScroll: true });

    const tick = () => {
      if (location.hash !== WORKOUT_HASH) return clearInterval(ticker);
      summary.textContent = doneText();
      if (!isResting) return;
      const seconds = rested();
      timer.textContent = countdown(seconds);
      drawRuler();
      if (restChoice && seconds >= restChoice && seconds < restChoice + 3 && buzzedFor !== lastAt) {
        buzzedFor = lastAt;
        attempt(() => navigator.vibrate?.(VIBRATE_MS));
      }
    };
    ticker = setInterval(tick, 1000);
    tick();
  }
  return { element, show };
}

export function showWorkoutPage() {
  return enqueue(async () => {
    const host = byId('workout-content');
    host.replaceChildren();
    let view;
    let shown;
    const refresh = async () => {
      const records = inShownUnit(await entriesOfTrackers([WORKOUT.id, EXERCISE.id, PLAN.id, UNITS.id]));
      const workout = unfinishedWorkout(records);
      if (!workout) {
        clearInterval(ticker);
        if (location.hash === WORKOUT_HASH) replaceHash(TRAINING_HASH);
        return;
      }
      if (!view || workout.id !== shown) {
        view = activeView(refresh);
        shown = workout.id;
        host.replaceChildren(view.element);
      }
      view.show(records, workout);
    };
    await refresh();
  }, LOAD_FAILED);
}
