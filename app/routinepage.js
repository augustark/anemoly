import { localDate, dayLabel } from './trackers.js';
import { weekdaysText } from './workout.js';
import { HABITS, doneOn } from './habits.js';
import { tapHabit } from './habitactions.js';
import {
  ROUTINE, ROUTINE_SOURCES, ROUTINE_NAME_LIMIT, ROUTINE_CUE_LIMIT, STEP_TEXT_LIMIT, STEP_KINDS, TYPED_KINDS, READINGS, STEP_TRACKERS, routineList,
  addStep, describeStep, planRoutine, planRemoveRoutine, planTapText, planStepAnswer, answerOn, textsDone, runAddress,
  runHash,
} from './routines.js';
import { JOURNAL, JOURNAL_LIMIT, entryText } from './journal.js';
import { passageOn } from './passages.js';
import { el, button, field, say, note, lineItem, reconcile, twoStep, replaceHash, isRepeatTap, nameForm } from './ui.js';
import { changeTrackers, entriesOfTrackers, entriesOn } from './store.js';
import { UNITS } from './units.js';
import { orderedRows, dayPicker, textInput } from './planspage.js';
import { saveChange } from './fastingpage.js';

const LIST_HASH = '#/tracker/habits/routines';
const KIND_LABELS = { habit: 'Habit', tracker: 'Tracker', text: 'Text', question: 'Question', reading: 'Reading' };
const TYPED_FIELD_LABELS = { text: 'Step', question: 'Question' };
const QUESTION_IDEAS = ['What am I grateful for this morning?', 'What was in my control today?'];
const QUESTION_IDEAS_ID = 'question-ideas';

const editHash = (id) => `#/tracker/habits/edit/${id}`;

// The daily screen's controls live in app.js, which hands them over here.
let stepControl;
export const useStepControls = (build) => {
  stepControl = build;
};

// Resolves to why nothing was written, if so.
async function change(plan, trackerIds = ROUTINE_SOURCES) {
  let problem;
  await changeTrackers(trackerIds, (records) => {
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

const answerStep = (answer) => change(
  (records) => planStepAnswer(records, records, answer, localDate(), crypto.randomUUID()),
  [JOURNAL.id, ROUTINE.id]);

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
      reconcile(list, routines.map(({ id, name, cue, days }) => ({
        key: id,
        signature: JSON.stringify([name, cue, days]),
        build: () => lineItem(el('a', { href: runHash(id) }, name), cue, weekdaysText(days) || 'No days'),
      })), heading);
    },
  };
}

export function runView(item, refresh) {
  const { id, date, invalid } = runAddress(item);
  const day = el('p', {});
  const element = el('div', {});
  const updates = [];
  let built = false;

  function toggle({ id: stepId }, name, isDone, write, attributes) {
    const node = button(name, () => {
      if (!isRepeatTap(`step ${stepId}`)) saveChange(write, refresh);
    }, attributes);
    updates.push((data) => node.setAttribute('aria-pressed', String(isDone(data))));
    return runStep(node);
  }

  const runStep = (node, ...below) =>
    el('div', { className: 'tracker habit-taps run-step' }, el('div', { className: 'options' }, node), ...below);

  function writingStep(routineId, { id: stepId, question }) {
    const box = el('textarea', { rows: 3, maxLength: JOURNAL_LIMIT });
    const written = el('p', { className: 'answer' });
    const form = el('form', { className: 'due-form', noValidate: true, hidden: true },
      field(question, box), el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save')));
    const open = (shown) => {
      form.hidden = !shown;
      written.hidden = shown || !written.textContent;
      node.setAttribute('aria-expanded', String(shown));
    };
    const node = button(question, () => {
      if (isRepeatTap(`step ${stepId}`)) return;
      open(form.hidden);
      if (!form.hidden) box.focus();
    }, { 'aria-expanded': 'false' });
    let saving = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (saving || isRepeatTap(`answer ${stepId}`)) return;
      saving = true;
      const text = box.value;
      const saved = await saveChange(async () => {
        const problem = await answerStep({ routineId, stepId, date, text });
        // Marks the box as untouched, so the refresh that follows fills it with what was saved.
        if (!problem) box.defaultValue = text;
        return problem;
      }, refresh);
      saving = false;
      if (!saved) return;
      open(false);
      node.focus();
    };
    updates.push(({ journalRecords }) => {
      const answer = answerOn(journalRecords, stepId, date);
      const saved = answer ? entryText(answer.value) : '';
      // Text typed and not yet saved is left alone.
      const untouched = box.value === box.defaultValue;
      box.defaultValue = saved;
      if (untouched) box.value = saved;
      node.setAttribute('aria-pressed', String(Boolean(answer)));
      written.textContent = saved;
      written.hidden = !answer || !form.hidden;
    });
    return runStep(node, written, form);
  }

  const tickStep = (routineId, step, name, attributes) => toggle(step, name,
    ({ routineRecords }) => textsDone(routineRecords, id, date).some((done) => done.id === step.id),
    () => tapText(routineId, step.id, date), attributes);

  function readingStep(routineId, step, name) {
    const { text, source } = passageOn(date);
    const row = tickStep(routineId, step, 'Read', { 'aria-label': `Read: ${name}` });
    row.prepend(el('blockquote', {}, text), el('span', { className: 'detail' }, source));
    return row;
  }

  function stepRow(routine, step, described, shared) {
    if (step.reading !== undefined) return readingStep(routine.id, step, described.name);
    if (step.question !== undefined) return writingStep(routine.id, step);
    if (step.tracker !== undefined) return stepControl(described.tracker, date, shared);
    if (step.habit !== undefined) {
      return toggle(step, described.name, ({ records }) => doneOn(records, date).has(step.habit), () => tapHabit(step.habit, date));
    }
    return tickStep(routine.id, step, described.name);
  }

  function minimumToggle(rows) {
    const others = rows.filter(([step]) => !step.minimum);
    if (!others.length || others.length === rows.length) return [];
    const node = button('Minimum', () => {
      const only = node.getAttribute('aria-pressed') !== 'true';
      node.setAttribute('aria-pressed', String(only));
      for (const [, row] of others) row.hidden = only;
    }, { 'aria-pressed': 'false' });
    return [el('div', { className: 'actions' }, node)];
  }

  async function build(data, routine) {
    const shared = { entries: await entriesOn(date), unitRecords: await entriesOfTrackers([UNITS.id]) };
    const steps = routine.steps
      .map((step) => [step, describeStep(step, data.habits, data.settings)])
      .filter(([, described]) => !described.hidden);
    const rows = steps.map(([step, described]) => [step, el('li', {}, stepRow(routine, step, described, shared))]);
    element.replaceChildren(
      el('h2', { className: 'person-name' }, routine.name),
      ...(routine.cue ? [el('p', { className: 'detail' }, routine.cue)] : []),
      day, ...minimumToggle(rows),
      rows.length ? el('ul', {}, ...rows.map(([, row]) => row)) : note('No steps yet.'),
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
      for (const update of updates) update(data);
    },
  };
}

function editForm(routine, habits, settings, save) {
  const name = textInput({ maxLength: ROUTINE_NAME_LIMIT, value: routine.name });
  const cue = textInput({ maxLength: ROUTINE_CUE_LIMIT, value: routine.cue ?? '', placeholder: 'After washing dishes' });
  const days = dayPicker('Days (optional)');
  days.show(routine.days);
  const list = el('ul', { className: 'due-items' });
  const kind = el('select', {}, ...STEP_KINDS.map((key) => el('option', { value: key }, KIND_LABELS[key])));
  const choice = el('select', {});
  const text = textInput({ maxLength: STEP_TEXT_LIMIT });
  const choiceField = field(KIND_LABELS.habit, choice);
  const textField = field(TYPED_FIELD_LABELS.text, text);
  const ideas = el('datalist', { id: QUESTION_IDEAS_ID }, ...QUESTION_IDEAS.map((idea) => el('option', { value: idea })));
  const steps = () => rows.all().map(({ step }) => step);

  const offer = () => {
    const writing = Object.hasOwn(TYPED_KINDS, kind.value);
    textField.hidden = !writing;
    choiceField.hidden = writing;
    if (writing) {
      textField.firstChild.data = TYPED_FIELD_LABELS[kind.value];
      // input.list is read only as a property, so the attribute is set.
      if (kind.value === 'question') text.setAttribute('list', QUESTION_IDEAS_ID);
      else text.removeAttribute('list');
      return;
    }
    const choices = {
      habit: () => habits.filter(({ away }) => !away),
      tracker: () => STEP_TRACKERS.filter(({ id }) => describeStep({ tracker: id }, habits, settings).hidden === undefined)
        .map(({ id, label }) => ({ id, name: label })),
      reading: () => Object.entries(READINGS).map(([id, name]) => ({ id, name })),
    };
    const offered = choices[kind.value]();
    const taken = new Set(steps().map((step) => step[kind.value]));
    const chosen = choice.value;
    choiceField.firstChild.data = KIND_LABELS[kind.value];
    choice.replaceChildren(el('option', { value: '' }, `Choose a ${kind.value}`),
      ...offered.filter(({ id }) => !taken.has(id)).map((item) => el('option', { value: item.id }, item.name)));
    choice.value = [...choice.options].some(({ value }) => value === chosen) ? chosen : '';
  };
  kind.onchange = offer;

  const rows = orderedRows(list, kind, offer);
  const minimumButton = (row, label) => {
    const node = button('Minimum', () => {
      const { minimum, ...step } = row.step;
      row.step = minimum ? step : { ...step, minimum: true };
      node.setAttribute('aria-pressed', String(!minimum));
    }, { 'aria-label': `Minimum: ${label}`, 'aria-pressed': String(Boolean(row.step.minimum)) });
    return node;
  };
  const append = (step) => {
    const { name: label, hidden } = describeStep(step, habits, settings);
    const row = { step, element: el('li', {}) };
    row.element.append(el('span', { className: 'item-name' }, label),
      ...(hidden && hidden !== label ? [el('span', { className: 'detail' }, hidden)] : []),
      rows.actions(row, label));
    row.element.lastChild.prepend(minimumButton(row, label));
    rows.append(row);
  };

  const include = button('Add step', () => {
    const value = Object.hasOwn(TYPED_KINDS, kind.value) ? text.value : choice.value;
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
    field('Name', name), field('Cue (optional)', cue), days.element, list,
    field('Add a step', kind), choiceField, textField, ideas, el('div', { className: 'actions' }, include),
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save')));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving || isRepeatTap('save routine')) return;
    saving = true;
    await save({ id: routine.id, name: name.value, cue: cue.value, days: days.read(), steps: steps() });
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
