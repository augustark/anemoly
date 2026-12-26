import { localDate, dayLabel } from './trackers.js';
import { weekdaysText } from './workout.js';
import { HABITS, doneOn } from './habits.js';
import { tapHabit } from './habitactions.js';
import {
  ROUTINE_SOURCES, ROUTINE_NAME_LIMIT, STEP_TEXT_LIMIT, STEP_KINDS, STEP_TRACKERS, routineList, addStep, describeStep,
  planRoutine, planRemoveRoutine, planTapText, textsDone, runAddress, runHash,
} from './routines.js';
import { el, button, field, say, note, lineItem, reconcile, twoStep, replaceHash, isRepeatTap, nameForm } from './ui.js';
import { changeTrackers, entriesOfTrackers, entriesOn } from './store.js';
import { UNITS } from './units.js';
import { orderedRows, dayPicker, textInput } from './planspage.js';
import { saveChange } from './fastingpage.js';

const LIST_HASH = '#/tracker/habits/routines';
const KIND_LABELS = { habit: 'Habit', tracker: 'Tracker', text: 'Text' };

const editHash = (id) => `#/tracker/habits/edit/${id}`;

// The daily screen's controls live in app.js, which hands them over here.
let stepControl;
export const useStepControls = (build) => {
  stepControl = build;
};

// Resolves to why nothing was written, if so.
async function change(plan) {
  let problem;
  await changeTrackers(ROUTINE_SOURCES, (records) => {
    const planned = plan(records);
    problem = planned.error;
    return planned.writes ?? [];
  });
  return problem;
}

const saveRoutine = (routine, newId) => change((records) => planRoutine(records, routine, localDate(), newId));

const removeRoutine = (id) => change((records) => planRemoveRoutine(records, id));

const tapText = (routineId, stepId, date) =>
  change((records) => planTapText(records, routineId, stepId, date, localDate()));

export function routinesView(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'Routines');
  const list = el('ul', { className: 'due-items' });
  const empty = note('No routines yet.');
  const add = nameForm({
    limit: ROUTINE_NAME_LIMIT,
    buttons: [el('button', { type: 'submit', 'aria-label': 'Add routine' }, 'Add')],
  }, async (name, form) => {
    const id = crypto.randomUUID();
    if (!await saveChange(() => saveRoutine({ name }, id), refresh)) return;
    form.reset();
    location.hash = editHash(id);
  });
  return {
    element: el('div', {}, heading, list, empty, el('details', {}, el('summary', {}, 'Add a routine'), add)),
    show({ routineRecords }) {
      const routines = routineList(routineRecords);
      empty.hidden = routines.length > 0;
      reconcile(list, routines.map(({ id, name, days }) => ({
        key: id,
        signature: JSON.stringify([name, days]),
        build: () => lineItem(el('a', { href: runHash(id) }, name), weekdaysText(days) || 'No days'),
      })), heading);
    },
  };
}

export function runView(item, refresh) {
  const { id, date, invalid } = runAddress(item);
  const day = el('p', {});
  const element = el('div', {});
  const toggles = [];
  let built = false;

  function toggle({ id: stepId }, name, isDone, write) {
    const node = button(name, () => {
      if (!isRepeatTap(`step ${stepId}`)) saveChange(write, refresh);
    });
    toggles.push({ node, isDone });
    return el('div', { className: 'tracker habit-taps run-step' }, el('div', { className: 'options' }, node));
  }

  function stepRow(routine, step, described, shared) {
    if (step.tracker !== undefined) return stepControl(described.tracker, date, shared);
    if (step.habit !== undefined) {
      return toggle(step, described.name, ({ records }) => doneOn(records, date).has(step.habit), () => tapHabit(step.habit, date));
    }
    return toggle(step, described.name,
      ({ routineRecords }) => textsDone(routineRecords, id, date).some((done) => done.id === step.id),
      () => tapText(routine.id, step.id, date));
  }

  async function build(data, routine) {
    const shared = { entries: await entriesOn(date), unitRecords: await entriesOfTrackers([UNITS.id]) };
    const steps = routine.steps
      .map((step) => [step, describeStep(step, data.habits, data.settings)])
      .filter(([, described]) => !described.hidden);
    element.replaceChildren(
      el('h2', { className: 'person-name' }, routine.name), day,
      steps.length
        ? el('ul', {}, ...steps.map(([step, described]) =>
          el('li', {}, stepRow(routine, step, described, shared))))
        : note('No steps yet.'),
      el('a', { className: 'workout-link routine-link', href: editHash(id), 'aria-label': `Edit ${routine.name}` }, 'Edit'));
  }

  return {
    element,
    async show(data) {
      const routine = routineList(data.routineRecords).find((candidate) => candidate.id === id);
      if (!routine) return replaceHash(LIST_HASH);
      if (invalid) return replaceHash(runHash(id));
      // Built once, so a half-typed number survives the other steps' saves.
      if (!built) {
        built = true;
        await build(data, routine);
      }
      day.textContent = dayLabel(date, localDate());
      for (const { node, isDone } of toggles) node.setAttribute('aria-pressed', String(isDone(data)));
    },
  };
}

function editForm(routine, habits, settings, save) {
  const name = textInput({ maxLength: ROUTINE_NAME_LIMIT, value: routine.name });
  const days = dayPicker('Days (optional)');
  days.show(routine.days);
  const list = el('ul', { className: 'due-items' });
  const kind = el('select', {}, ...STEP_KINDS.map((key) => el('option', { value: key }, KIND_LABELS[key])));
  const choice = el('select', {});
  const text = textInput({ maxLength: STEP_TEXT_LIMIT });
  const choiceField = field(KIND_LABELS.habit, choice);
  const textField = field('Step', text);
  const steps = () => rows.all().map(({ step }) => step);

  const offer = () => {
    const writing = kind.value === 'text';
    textField.hidden = !writing;
    choiceField.hidden = writing;
    if (writing) return;
    const offered = kind.value === 'habit'
      ? habits.filter(({ away }) => !away)
      : STEP_TRACKERS.filter(({ id }) => describeStep({ tracker: id }, habits, settings).hidden === undefined)
        .map(({ id, label }) => ({ id, name: label }));
    const taken = new Set(steps().map((step) => step[kind.value]));
    const chosen = choice.value;
    choiceField.firstChild.data = KIND_LABELS[kind.value];
    choice.replaceChildren(el('option', { value: '' }, `Choose a ${kind.value}`),
      ...offered.filter(({ id }) => !taken.has(id)).map((item) => el('option', { value: item.id }, item.name)));
    choice.value = [...choice.options].some(({ value }) => value === chosen) ? chosen : '';
  };
  kind.onchange = offer;

  const rows = orderedRows(list, kind, offer);
  const append = (step) => {
    const { name: label, hidden } = describeStep(step, habits, settings);
    const row = { step, element: el('li', {}) };
    row.element.append(el('span', { className: 'item-name' }, label),
      ...(hidden && hidden !== label ? [el('span', { className: 'detail' }, hidden)] : []),
      rows.actions(row, label));
    rows.append(row);
  };

  const include = button('Add step', () => {
    const value = kind.value === 'text' ? text.value : choice.value;
    const { steps: next, error } = addStep(steps(), { id: crypto.randomUUID(), [kind.value]: value });
    if (error) return say(error);
    say('');
    append(next.at(-1));
    text.value = '';
    choice.value = '';
    offer();
  });
  text.onkeydown = (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    include.click();
  };

  routine.steps.forEach(append);
  offer();

  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), days.element, list,
    field('Add a step', kind), choiceField, textField, el('div', { className: 'actions' }, include),
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save')));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving || isRepeatTap('save routine')) return;
    saving = true;
    await save({ id: routine.id, name: name.value, days: days.read(), steps: steps() });
    saving = false;
  };
  return form;
}

export function editView(id, refresh) {
  const element = el('div', {});
  let built = false;

  async function save(routine) {
    if (!await saveChange(() => saveRoutine(routine), refresh)) return;
    if (history.state?.fromApp) history.back();
    else replaceHash(runHash(id));
  }

  return {
    element,
    show({ routineRecords, habits, settings }) {
      const routine = routineList(routineRecords).find((candidate) => candidate.id === id);
      if (!routine) return replaceHash(LIST_HASH);
      if (built) return;
      built = true;
      element.replaceChildren(editForm(routine, habits, settings, save), twoStep({
        action: `remove routine ${id}`, trigger: 'Remove routine', confirm: 'Remove', className: 'remove',
        question: 'Remove this routine? Its past days stay.', 'aria-label': `Remove routine ${routine.name}`,
        run: () => saveChange(() => removeRoutine(id), refresh),
      }));
    },
  };
}
