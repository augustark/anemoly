import { localDate } from './trackers.js';
import { dayAndMonth, fullDate } from './due.js';
import {
  EXERCISE, WORKOUT, PLAN, KINDS, exercisesOf, unfinishedWorkout, lastSets, prefill, setText, setsText, planText,
  parseSet, planInclude, planExclude, planLogSet, planRemoveSet, planFinish, planDiscard,
} from './workout.js';
import { UNITS, inShownUnit, weightUnit, withSetUnit, nameWithUnit } from './units.js';
import { byId, el, button, field, say, enqueue, reconcile, replaceHash, isRepeatTap, twoStep } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { change, WORKOUT_HASH, TRAINING_HASH } from './workoutactions.js';
import { restChoice, startRest, stopRest } from './restbar.js';

const LOAD_FAILED = "Couldn't open your workout. Close the app and open it again.";
const NOTHING_LOGGED = 'Log a set first, or discard this workout.';

const numberInput = (inputMode) => el('input', { type: 'text', inputMode, autocomplete: 'off' });

function exerciseBlock(workoutId, { exerciseId, name, kind, planned }, previous, unit, refresh) {
  const { inputLabel, field: countField } = KINDS[kind];
  const weight = numberInput('decimal');
  const count = numberInput('numeric');
  const log = el('button', { type: 'submit', 'aria-label': `Log set: ${name}` }, 'Log set');
  const form = el('form', { className: 'set-form', noValidate: true },
    field(nameWithUnit('Weight', unit), weight), field(inputLabel, count), log);
  const list = el('ul', { className: 'entries' });
  const exclude = button('Remove exercise', () => {
    if (isRepeatTap('exclude')) return;
    change(WORKOUT, (records) => planExclude(records, workoutId, exerciseId), refresh);
  }, { className: 'remove', 'aria-label': `Remove exercise: ${name}` });
  const element = el('section', { className: 'exercise' },
    el('h2', {}, name),
    ...(planned ? [el('p', { className: 'detail' }, planText(planned, kind))] : []),
    ...(previous.length ? [el('p', { className: 'detail' }, `Last time: ${setsText(previous, kind, unit)}`)] : []),
    list, form, exclude);
  let setCount;

  form.onsubmit = async (event) => {
    event.preventDefault();
    const { set, error } = parseSet(kind, weight.value, count.value);
    if (error) return say(error);
    if (isRepeatTap(`log ${exerciseId}`)) return;
    const seen = setCount;
    const written = await change(WORKOUT, (records) => planLogSet(records, workoutId, exerciseId, withSetUnit(set, unit), seen), refresh);
    if (written?.length) startRest();
  };

  function show({ sets }) {
    reconcile(list, sets.map((set, index) => ({
      key: String(index),
      signature: `${sets.length} ${setText(set, kind, unit)}`,
      build: () => el('li', {},
        el('span', {}, setText(set, kind, unit)),
        button('Remove', () => {
          if (isRepeatTap(`remove set ${exerciseId}`)) return;
          change(WORKOUT, (records) => planRemoveSet(records, workoutId, exerciseId, index, sets.length), refresh);
        }, { className: 'remove', 'aria-label': `Remove set ${index + 1}: ${name}` })),
    })), log);
    exclude.hidden = sets.length > 0;
    if (sets.length === setCount) return;
    setCount = sets.length;
    const next = prefill(previous, sets, planned?.target, countField);
    weight.value = next?.weight ?? '';
    count.value = next?.[countField] ?? '';
  }
  return { element, show };
}

const discardControl = ({ id, date }, refresh) => twoStep({
  action: 'discard', trigger: 'Discard workout', confirm: 'Discard',
  question: `Discard the workout from ${fullDate(date)} and all its sets?`,
  run: () => change(WORKOUT, (records) => planDiscard(records, id), refresh),
});

function activeView(workout, unit, refresh) {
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

  const element = el('div', {}, restChoice(), list, addForm,
    el('div', { className: 'actions' }, finish), discardControl(workout, refresh));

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
        block = exerciseBlock(workout.id, exercise, lastSets(records, exercise.exerciseId, current), unit, refresh);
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

export function showWorkoutPage() {
  return enqueue(async () => {
    const host = byId('workout-content');
    host.replaceChildren();
    let view;
    let shown;
    let shownUnit;
    const refresh = async () => {
      const records = inShownUnit(await entriesOfTrackers([WORKOUT.id, EXERCISE.id, PLAN.id, UNITS.id]));
      const unit = weightUnit(records);
      const workout = unfinishedWorkout(records);
      if (!workout) {
        stopRest();
        if (location.hash === WORKOUT_HASH) replaceHash(TRAINING_HASH);
        return;
      }
      const switched = view && workout.id !== shown;
      if (!view || switched || unit !== shownUnit) {
        view = activeView(workout, unit, refresh);
        shown = workout.id;
        shownUnit = unit;
        host.replaceChildren(view.element);
      }
      view.show(records, workout);
      if (switched) view.focusTarget.focus();
    };
    await refresh();
  }, LOAD_FAILED);
}
