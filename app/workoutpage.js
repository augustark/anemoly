import { localDate } from './trackers.js';
import { dayAndMonth } from './due.js';
import {
  EXERCISE, WORKOUT, KINDS, EXERCISE_NAME_LIMIT, exercisesOf, unfinishedWorkout, lastSets, prefill, setText, setsText,
  parseSet, planAddExercise, planRemoveExercise, planStart, planInclude, planExclude, planLogSet, planRemoveSet,
  planFinish, planDiscard,
} from './workout.js';
import { byId, el, button, field, say, enqueue, saveThenRefresh, reconcile } from './ui.js';
import { changeTracker, entriesOfTrackers } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your workout. Close the app and open it again.";
const NOTHING_LOGGED = 'Log a set first, or discard this workout.';
const NAME_TAKEN = 'That name is already in the list.';
const REPEAT_TAP_MS = 500;

const lastTaps = new Map();

// A double tap can outlast the save, and would then land on the refreshed screen as a new action.
function isRepeatTap(action) {
  const now = performance.now();
  const repeated = now - (lastTaps.get(action) ?? -Infinity) < REPEAT_TAP_MS;
  lastTaps.set(action, now);
  return repeated;
}

// Resolves to the records written, or to nothing when saving failed.
async function change(tracker, plan, refresh) {
  let written;
  const saved = await saveThenRefresh(async () => {
    written = await changeTracker(tracker.id, plan);
  }, refresh, SAVE_FAILED, LOAD_FAILED);
  return saved ? written : undefined;
}

const numberInput = (inputMode) => el('input', { type: 'text', inputMode, autocomplete: 'off' });

function exerciseBlock(workoutId, { exerciseId, name, kind }, previous, refresh) {
  const { inputLabel, field: countField } = KINDS[kind];
  const weight = numberInput('decimal');
  const count = numberInput('numeric');
  const log = el('button', { type: 'submit', 'aria-label': `Log set: ${name}` }, 'Log set');
  const form = el('form', { className: 'set-form', noValidate: true },
    field('Weight', weight), field(inputLabel, count), log);
  const list = el('ul', { className: 'entries' });
  const exclude = button('Remove exercise', () => {
    if (isRepeatTap('exclude')) return;
    change(WORKOUT, (records) => planExclude(records, workoutId, exerciseId), refresh);
  }, { className: 'remove', 'aria-label': `Remove exercise: ${name}` });
  const element = el('section', { className: 'exercise' },
    el('h2', {}, name),
    ...(previous.length ? [el('p', { className: 'detail' }, `Last time: ${setsText(previous, kind)}`)] : []),
    list, form, exclude);
  let setCount;

  form.onsubmit = (event) => {
    event.preventDefault();
    const { set, error } = parseSet(kind, weight.value, count.value);
    if (error) return say(error);
    if (isRepeatTap(`log ${exerciseId}`)) return;
    const seen = setCount;
    change(WORKOUT, (records) => planLogSet(records, workoutId, exerciseId, set, seen), refresh);
  };

  function show({ sets }) {
    reconcile(list, sets.map((set, index) => ({
      key: String(index),
      signature: `${sets.length} ${setText(set, kind)}`,
      build: () => el('li', {},
        el('span', {}, setText(set, kind)),
        button('Remove', () => {
          if (isRepeatTap(`remove set ${exerciseId}`)) return;
          change(WORKOUT, (records) => planRemoveSet(records, workoutId, exerciseId, index, sets.length), refresh);
        }, { className: 'remove', 'aria-label': `Remove set ${index + 1}: ${name}` })),
    })), log);
    exclude.hidden = sets.length > 0;
    if (sets.length === setCount) return;
    setCount = sets.length;
    const next = prefill(previous, sets);
    weight.value = next?.weight ?? '';
    count.value = next?.[countField] ?? '';
  }
  return { element, show };
}

function discardControl(workoutId, refresh) {
  const host = el('div', { className: 'actions' });
  const ask = button('Discard workout', () => {
    if (isRepeatTap('discard')) return;
    const keep = button('Keep', () => {
      host.replaceChildren(ask);
      ask.focus();
    });
    host.replaceChildren(
      el('p', {}, 'Discard this workout and its sets?'),
      button('Discard', () => {
        if (isRepeatTap('discard')) return;
        change(WORKOUT, (records) => planDiscard(records, workoutId), refresh);
      }),
      keep);
    keep.focus();
  });
  host.append(ask);
  return host;
}

function activeView(workout, refresh) {
  const blocks = new Map();
  const list = el('div', {});
  const select = el('select', { 'aria-label': 'Exercise to add' });
  const add = el('button', { type: 'submit' }, 'Add exercise');
  const addForm = el('form', { className: 'add-form exercise-picker' }, select, add);
  let available = [];

  addForm.onsubmit = (event) => {
    event.preventDefault();
    const exercise = available.find(({ id }) => id === select.value);
    if (isRepeatTap('include')) return;
    if (!exercise) return say('Choose an exercise.');
    select.value = '';
    change(WORKOUT, (records) => planInclude(records, workout.id, exercise), refresh);
  };

  const finish = button('Finish workout', async () => {
    if (isRepeatTap('finish')) return;
    const written = await change(WORKOUT, (records) => planFinish(records, workout.id), refresh);
    if (!written) return;
    if (!written.length) return say(NOTHING_LOGGED);
    const day = workout.date === localDate() ? 'today' : dayAndMonth(workout.date);
    say(`Workout saved. Training is marked for ${day}.`);
  });

  const element = el('div', {}, list, addForm,
    el('div', { className: 'actions' }, finish), discardControl(workout.id, refresh));

  function show(records, current) {
    const { exercises } = current.value;
    const ids = new Set(exercises.map(({ exerciseId }) => exerciseId));
    for (const [id, block] of blocks) {
      if (ids.has(id)) continue;
      const hadFocus = block.element.contains(document.activeElement);
      block.element.remove();
      blocks.delete(id);
      if (hadFocus) select.focus({ preventScroll: true });
    }
    for (const exercise of exercises) {
      let block = blocks.get(exercise.exerciseId);
      if (!block) {
        block = exerciseBlock(workout.id, exercise, lastSets(records, exercise.exerciseId), refresh);
        blocks.set(exercise.exerciseId, block);
        list.append(block.element);
      }
      block.show(exercise);
    }
    available = exercisesOf(records).filter(({ id }) => !ids.has(id));
    const chosen = select.value;
    select.replaceChildren(el('option', { value: '' }, 'Choose an exercise'),
      ...available.map(({ id, name }) => el('option', { value: id }, name)));
    select.value = available.some(({ id }) => id === chosen) ? chosen : '';
    addForm.hidden = !available.length;
  }
  return { element, show, focusTarget: select };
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

function idleView(refresh) {
  const start = button('Start workout', () => {
    if (isRepeatTap('start')) return;
    change(WORKOUT, (records) => planStart(records, crypto.randomUUID()), refresh);
  });
  const heading = el('h2', { tabIndex: -1 }, 'Exercises');
  const list = el('ul', { className: 'due-list' });
  const element = el('div', {}, el('div', { className: 'actions' }, start), heading, list,
    el('details', {}, el('summary', {}, 'Add an exercise'), exerciseForm(refresh)));

  function show(records) {
    reconcile(list, exercisesOf(records).map(({ id, name, own }) => ({
      key: id,
      signature: name,
      build: () => el('li', {}, el('span', {}, name), ...(own ? [button('Remove', () => {
        if (isRepeatTap('remove exercise')) return;
        change(EXERCISE, (current) => planRemoveExercise(current, id), refresh);
      }, { className: 'remove', 'aria-label': `Remove ${name}` })] : [])),
    })), heading);
  }
  return { element, show, focusTarget: start };
}

export function showWorkoutPage() {
  return enqueue(async () => {
    const host = byId('workout-content');
    host.replaceChildren();
    let view;
    let shown;
    const refresh = async () => {
      const records = await entriesOfTrackers([WORKOUT.id, EXERCISE.id]);
      const workout = unfinishedWorkout(records);
      const wanted = workout?.id ?? null;
      const switched = view && wanted !== shown;
      if (!view || switched) {
        view = workout ? activeView(workout, refresh) : idleView(refresh);
        shown = wanted;
        host.replaceChildren(view.element);
      }
      view.show(records, workout);
      if (switched) view.focusTarget.focus();
    };
    await refresh();
  }, LOAD_FAILED);
}
