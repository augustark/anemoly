import {
  PLAN, WORKOUT, KINDS, PLAN_NAME_LIMIT, PLAN_EXERCISE_LIMIT, NEW_ROW_SETS, WEEKDAYS, exercisesOf, plansOf, parsePlanRow,
  planProblem, planSavePlan, planRemovePlan, planStart, isPlannedOn, weekdaysText,
} from './workout.js';
import { localDate } from './trackers.js';
import { el, button, field, say, reconcile, isRepeatTap, twoStep } from './ui.js';
import { change } from './workoutactions.js';

const textInput = (properties) => el('input', { type: 'text', autocomplete: 'off', ...properties });

function exerciseRow({ exerciseId, name, kind, sets, target }, controls) {
  const setsInput = textInput({ inputMode: 'numeric', value: sets });
  const targetInput = textInput({ inputMode: 'numeric', value: target ?? '' });
  const element = el('li', {});
  const row = {
    exercise: { exerciseId, name, kind },
    element,
    read: () => parsePlanRow(row.exercise, setsInput.value, targetInput.value),
  };
  const action = (text, run) => button(text, () => run(row), { 'aria-label': `${text}: ${name}` });
  row.remove = action('Remove', controls.remove);
  element.append(
    el('span', { className: 'item-name' }, name),
    el('div', { className: 'pair' },
      field('Sets', setsInput), field(`${KINDS[kind].inputLabel} (optional)`, targetInput)),
    el('div', { className: 'actions' }, action('Move up', controls.up), action('Move down', controls.down), row.remove));
  return row;
}

function dayPicker() {
  const isChosen = (node) => node.getAttribute('aria-pressed') === 'true';
  const buttons = WEEKDAYS.map((name) => button(name, ({ currentTarget }) =>
    currentTarget.setAttribute('aria-pressed', String(!isChosen(currentTarget))), { 'aria-pressed': 'false' }));
  return {
    element: el('fieldset', { className: 'watch-picker' }, el('legend', {}, 'Days (optional)'),
      el('div', { className: 'options weekdays' }, ...buttons)),
    read: () => buttons.flatMap((node, day) => (isChosen(node) ? [day] : [])),
    show: (days = []) => buttons.forEach((node, day) => node.setAttribute('aria-pressed', String(days.includes(day)))),
  };
}

function planForm({ plan, save, cancel }) {
  const name = textInput({ maxLength: PLAN_NAME_LIMIT, value: plan?.value.name ?? '' });
  const days = dayPicker();
  const list = el('ul', { className: 'due-items' });
  const select = el('select', { 'aria-label': 'Exercise for the plan' });
  let exercises = [];
  let rows = [];

  const offer = () => {
    const taken = new Set(rows.map(({ exercise }) => exercise.exerciseId));
    const chosen = select.value;
    select.replaceChildren(el('option', { value: '' }, 'Choose an exercise'),
      ...exercises.filter(({ id }) => !taken.has(id)).map((exercise) => el('option', { value: exercise.id }, exercise.name)));
    select.value = [...select.options].some(({ value }) => value === chosen) ? chosen : '';
  };

  const move = (step) => (row) => {
    const from = rows.indexOf(row);
    const to = from + step;
    if (to < 0 || to >= rows.length) return;
    const focused = document.activeElement;
    [rows[from], rows[to]] = [rows[to], rows[from]];
    list.replaceChildren(...rows.map(({ element }) => element));
    focused.focus();
  };
  const controls = {
    up: move(-1),
    down: move(1),
    remove(row) {
      const index = rows.indexOf(row);
      rows = rows.filter((other) => other !== row);
      row.element.remove();
      offer();
      (rows[Math.min(index, rows.length - 1)]?.remove ?? select).focus();
    },
  };

  const append = (planned) => {
    const row = exerciseRow(planned, controls);
    rows.push(row);
    list.append(row.element);
  };

  const include = button('Add', () => {
    const exercise = exercises.find(({ id }) => id === select.value);
    if (!exercise) return say('Choose an exercise.');
    if (rows.length >= PLAN_EXERCISE_LIMIT) return say(`A plan holds up to ${PLAN_EXERCISE_LIMIT} exercises.`);
    append({ exerciseId: exercise.id, name: exercise.name, kind: exercise.kind, sets: NEW_ROW_SETS });
    select.value = '';
    offer();
  });

  const clear = () => {
    name.value = plan?.value.name ?? '';
    days.show(plan?.value.days);
    rows = [];
    list.replaceChildren();
    plan?.value.exercises.forEach(append);
    offer();
  };

  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), days.element, list, el('div', { className: 'add-form' }, select, include),
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save'), button('Cancel', () => cancel(clear))));
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (isRepeatTap('save plan')) return;
    const parsed = rows.map((row) => row.read());
    const error = parsed.find((result) => result.error)?.error;
    if (error) return say(error);
    if (await save({ name: name.value.trim(), exercises: parsed.map(({ row }) => row), days: days.read() })) clear();
  };
  clear();

  return {
    element: form,
    update(current) {
      exercises = current;
      offer();
    },
  };
}

export function plansSection(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'Plans');
  const list = el('ul', { className: 'due-items' });
  let records = [];

  // Resolves to true once saved; the form stays as typed otherwise.
  async function save(id, value) {
    const problem = planProblem(records, id, value);
    if (problem) {
      say(problem);
      return false;
    }
    const written = await change(PLAN, (current) => planSavePlan(current, id, value, localDate()), refresh);
    return Boolean(written?.length);
  }

  function planRow(plan, isToday) {
    const { id, value } = plan;
    const row = el('li', {});

    const showSummary = () => {
      const start = button('Start', () => {
        if (isRepeatTap('start')) return;
        change(WORKOUT, (current) => planStart(current, crypto.randomUUID(), new Date(), value), refresh);
      }, { 'aria-label': `Start: ${value.name}` });
      const edit = button('Edit', showForm, { 'aria-label': `Edit: ${value.name}` });
      const remove = twoStep({
        action: `remove plan ${id}`, trigger: 'Remove', question: 'Remove this plan?', confirm: 'Remove',
        className: 'remove', 'aria-label': `Remove: ${value.name}`,
        run: () => change(PLAN, (current) => planRemovePlan(current, id), refresh),
      });
      row.replaceChildren(
        el('span', { className: 'item-name' }, value.name),
        ...(value.days ? [el('span', { className: 'detail' }, `${isToday ? 'Today. ' : ''}${weekdaysText(value.days)}`)] : []),
        el('span', { className: 'detail' }, value.exercises.map((exercise) => exercise.name).join(', ')),
        el('div', { className: 'actions' }, start, edit, remove));
      return edit;
    };

    function showForm() {
      const back = () => showSummary().focus();
      const form = planForm({ plan, save: (fields) => save(id, fields), cancel: back });
      form.update(exercisesOf(records));
      row.replaceChildren(form.element);
      form.element.querySelector('input').focus();
    }

    showSummary();
    return row;
  }

  const summary = el('summary', {}, 'Add a plan');
  const details = el('details', {}, summary);
  const newId = () => crypto.randomUUID();
  let id = newId();
  const add = planForm({
    async save(fields) {
      const saved = await save(id, fields);
      if (saved) id = newId();
      return saved;
    },
    cancel(clear) {
      clear();
      details.open = false;
      summary.focus();
    },
  });
  details.append(add.element);

  return {
    element: el('section', {}, heading, list, details),
    show(current) {
      records = current;
      add.update(exercisesOf(records));
      const today = localDate();
      const plans = plansOf(records).map((plan) => ({ plan, isToday: isPlannedOn(plan, today) }))
        .sort((a, b) => b.isToday - a.isToday);
      reconcile(list, plans.map(({ plan, isToday }) => ({
        key: plan.id,
        signature: `${plan.editedAt} ${isToday}`,
        build: () => planRow(plan, isToday),
      })), heading);
    },
  };
}
