import { localDate, dayLabel } from './trackers.js';
import { doneOn, skipsOn, DAY_PARTS, ANY_TIME, EVERY_DAY } from './habits.js';
import { tapHabit } from './habitactions.js';
import {
  ROUTINE, ROUTINE_SOURCES, ROUTINE_NAME_LIMIT, ROUTINE_CUE_LIMIT, STEP_TEXT_LIMIT, STEP_KINDS, TYPED_KINDS, READINGS, STEP_TRACKERS, routineList,
  addStep, describeStep, planRoutine, planRemoveRoutine, planTapText, planStepAnswer, answerOn, textsDone, runAddress,
  runHash,
} from './routines.js';
import { JOURNAL, JOURNAL_LIMIT, entryText } from './journal.js';
import { passageOn } from './passages.js';
import {
  el, button, field, say, note, replaceHash, isRepeatTap, saveChange, saveWithUndo, setPageAdd, redrawPage,
} from './ui.js';
import { routineProgress } from './daily.js';
import { changeTrackers, entriesOfTrackers, entriesOn } from './store.js';
import { UNITS } from './units.js';
import { dayPicker, textInput } from './planspage.js';
import { daysText, choiceSwitch, moreButton, inSentence } from './habitparts.js';
import { entryRows, doneToggle, titleAction } from './trackerparts.js';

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

export function progressText(routine, data, date) {
  const steps = routine.steps.filter((step) => !describeStep(step, data.habits, data.settings).hidden);
  const { done, total } = routineProgress(steps, {
    date, habitsDone: doneOn(data.records, date), dayEntries: data.dayEntries, routineRecords: data.routineRecords,
    journalRecords: data.journalRecords, routineId: routine.id,
  });
  if (!total) return 'No steps';
  if (!done) return 'Not started';
  return done === total ? 'All done' : `${done} of ${total}`;
}

// With isWhole each row says its days too, as the Routines list does.
export function routineRows(routines, data, date, { isWhole = false } = {}) {
  const open = (id) => () => { location.hash = runHash(id); };
  return entryRows(routines.map((routine) => {
    const progress = progressText(routine, data, date);
    const detail = isWhole
      ? [routine.cue, inSentence(daysText(routine.days)), /^\d/.test(progress) ? progress : progress.toLowerCase()]
      : [routine.cue];
    return { key: routine.id, name: routine.name, detail: detail.filter(Boolean).join(', '), onOpen: open(routine.id), ...(isWhole ? { onward: true } : { value: progress, isQuiet: true }) };
  }));
}

export function routinesView() {
  const element = el('div', {});
  return {
    element,
    show(data) {
      setPageAdd('Add a routine', () => { location.hash = editHash('new'); });
      const routines = routineList(data.routineRecords);
      element.replaceChildren(routines.length
        ? routineRows(routines, data, localDate(), { isWhole: true })
        : note('No routines yet. The + button adds one.'));
    },
  };
}

export function runView(item, refresh) {
  const { id, date, invalid } = runAddress(item);
  const day = el('p', { className: 'muted small subtitle' });
  const bar = el('div', { className: 'step-bar', 'aria-hidden': 'true' });
  const element = el('div', {});
  const updates = [];
  let built = false;

  const card = (name, control, ...below) => el('section', { className: 'card step' },
    el('div', { className: 'line-head' }, el('h3', {}, name), ...(control ? [control] : [])), ...below);

  function toggle({ id: stepId }, name, text, isDone, write) {
    const node = button(text, () => {
      if (!isRepeatTap(`step ${stepId}`)) saveChange(write, refresh);
    }, { 'aria-label': `${text}: ${name}` });
    updates.push((data) => node.setAttribute('aria-pressed', String(isDone(data))));
    return doneToggle(node);
  }

  const tickButton = (routineId, step, name, text = 'Done') => toggle(step, name, text,
    ({ routineRecords }) => textsDone(routineRecords, id, date).some((done) => done.id === step.id),
    () => tapText(routineId, step.id, date));

  function writingStep(routineId, { id: stepId, question }) {
    const box = el('textarea', { rows: 3, maxLength: JOURNAL_LIMIT, 'aria-label': question });
    const written = el('p', { className: 'answer' });
    const form = el('form', { noValidate: true, hidden: true }, box,
      el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save')));
    const open = (shown) => {
      form.hidden = !shown;
      written.hidden = shown || !written.textContent;
      node.setAttribute('aria-expanded', String(shown));
    };
    const node = button('Write', () => {
      if (isRepeatTap(`step ${stepId}`)) return;
      open(form.hidden);
      if (!form.hidden) box.focus();
    }, { 'aria-expanded': 'false', 'aria-label': `Write: ${question}` });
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
      node.textContent = answer ? 'Edit' : 'Write';
      node.setAttribute('aria-label', `${node.textContent}: ${question}`);
      written.textContent = saved;
      written.hidden = !answer || !form.hidden;
    });
    return card(question, node, written, form);
  }

  function stepCard(routine, step, described, shared) {
    if (step.reading !== undefined) {
      const { text, source } = passageOn(date);
      return card(described.name, tickButton(routine.id, step, described.name, 'Read'),
        el('blockquote', {}, text), el('p', { className: 'small-note' }, source));
    }
    if (step.question !== undefined) return writingStep(routine.id, step);
    if (step.tracker !== undefined) return el('div', { className: 'step-tracker' }, stepControl(described.tracker, date, shared));
    if (step.habit !== undefined) {
      const reason = el('p', { className: 'small-note' });
      updates.push(({ records }) => {
        const why = skipsOn(records, date).get(step.habit);
        reason.hidden = why === undefined;
        reason.textContent = why ? `Not today: ${why}` : 'Not today';
      });
      return card(described.name, toggle(step, described.name, 'Done',
        ({ records }) => doneOn(records, date).has(step.habit), () => tapHabit(step.habit, date)), reason);
    }
    return card(described.name, tickButton(routine.id, step, described.name));
  }

  function minimumToggle(rows) {
    const others = rows.filter(([step]) => !step.minimum);
    if (!others.length || others.length === rows.length) return [];
    const node = button('Minimum only', () => {
      const only = node.getAttribute('aria-pressed') !== 'true';
      node.setAttribute('aria-pressed', String(only));
      for (const [, row] of others) row.hidden = only;
    }, { 'aria-pressed': 'false' });
    return [el('div', { className: 'actions' }, node)];
  }

  async function build(data, routine) {
    const shared = { entries: await entriesOn(date), unitRecords: await entriesOfTrackers([UNITS.id]) };
    const rows = routine.steps
      .map((step) => [step, describeStep(step, data.habits, data.settings)])
      .filter(([, described]) => !described.hidden)
      .map(([step, described]) => [step, stepCard(routine, step, described, shared)]);
    element.replaceChildren(
      day, bar, ...minimumToggle(rows),
      ...(rows.length ? rows.map(([, row]) => row) : [note(`${routine.name} has no steps yet.`)]));
  }

  return {
    element,
    async show(data) {
      const routine = routineList(data.routineRecords).find((candidate) => candidate.id === id);
      if (!routine) return replaceHash(LIST_HASH);
      if (invalid) return replaceHash(runHash(id));
      document.getElementById('tracker-title').textContent = routine.name;
      // Built once, so a half-typed answer survives the other steps' saves.
      if (!built) {
        built = true;
        await build(data, routine);
        titleAction(moreButton('this routine', () => [
          [{ name: 'Edit', run: () => { location.hash = editHash(id); } }],
          [{
            name: 'Remove',
            isDanger: true,
            run: async () => {
              const load = () => entriesOfTrackers(ROUTINE_SOURCES);
              await saveWithUndo('Removed. Its past days stay.', () => removeRoutine(id), load, redrawPage);
            },
          }],
        ]));
      }
      day.textContent = [routine.cue, date !== localDate() && dayLabel(date, localDate()), progressText(routine, { ...data, dayEntries: await entriesOn(date) }, date)]
        .filter(Boolean).join(', ');
      const steps = routine.steps.filter((step) => !describeStep(step, data.habits, data.settings).hidden);
      const dayEntries = await entriesOn(date);
      bar.replaceChildren(...steps.map((step) => el('i', {
        className: routineProgress([step], {
          date, habitsDone: doneOn(data.records, date), dayEntries, routineRecords: data.routineRecords,
          journalRecords: data.journalRecords, routineId: id,
        }).done ? 'yes' : '',
      })));
      for (const update of updates) update(data);
    },
  };
}

// Saves as it goes. A new routine is kept once it has a name.
export function editView(item, refresh) {
  const element = el('div', {});
  let draft;
  let habits;
  let settings;

  async function persist() {
    if (!draft.name.trim()) return;
    const newId = draft.id ?? crypto.randomUUID();
    const { id, ...rest } = draft;
    if (await saveChange(() => saveRoutine({ ...rest, ...(id && { id }) }, newId), refresh)) draft.id = newId;
  }

  function build() {
    const name = textInput({ maxLength: ROUTINE_NAME_LIMIT, value: draft.name, placeholder: 'Name', 'aria-label': 'Name', className: 'boxed' });
    const cue = textInput({ maxLength: ROUTINE_CUE_LIMIT, value: draft.cue, placeholder: 'After washing dishes' });
    name.onchange = () => { draft.name = name.value; persist(); };
    cue.onchange = () => { draft.cue = cue.value; persist(); };
    const part = choiceSwitch('Time of day', DAY_PARTS, draft.part, (next) => { draft.part = next; persist(); });
    const days = dayPicker('Days', { isInitials: true });
    days.show(draft.days);
    days.element.addEventListener('click', ({ target }) => {
      if (!target.closest('button')) return;
      draft.days = days.read();
      persist();
    });

    const list = el('ul', { className: 'entry-rows' });
    const kind = el('select', {}, ...STEP_KINDS.map((key) => el('option', { value: key }, KIND_LABELS[key])));
    const choice = el('select', {});
    const text = textInput({ maxLength: STEP_TEXT_LIMIT });
    const choiceField = field(KIND_LABELS.habit, choice);
    const textField = field(TYPED_FIELD_LABELS.text, text);
    choiceField.classList.add('beside');
    const kindField = field('Kind', kind);
    kindField.classList.add('beside');
    const stepCount = el('span', { className: 'muted small' });
    const ideas = el('datalist', { id: QUESTION_IDEAS_ID }, ...QUESTION_IDEAS.map((idea) => el('option', { value: idea })));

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
        reading: () => Object.entries(READINGS).map(([id, label]) => ({ id, name: label })),
      };
      const taken = new Set(draft.steps.map((step) => step[kind.value]));
      choiceField.firstChild.data = KIND_LABELS[kind.value];
      choice.replaceChildren(el('option', { value: '' }, `Choose a ${kind.value}`),
        ...choices[kind.value]().filter(({ id }) => !taken.has(id)).map((entry) => el('option', { value: entry.id }, entry.name)));
    };
    kind.onchange = offer;

    const setSteps = (steps, focusIndex) => {
      draft.steps = steps;
      draw();
      offer();
      (list.querySelectorAll('.more')[Math.min(focusIndex, steps.length - 1)] ?? kind).focus();
      persist();
    };
    const swapped = (from, to) => draft.steps.map((step, index, all) => (index === from ? all[to] : index === to ? all[from] : step));
    function draw() {
      stepCount.textContent = draft.steps.length || '';
      list.replaceChildren(...draft.steps.map((step, index) => {
        const described = describeStep(step, habits, settings);
        const key = STEP_KINDS.find((candidate) => step[candidate] !== undefined);
        const detail = [KIND_LABELS[key], step.minimum && 'Minimum', described.hidden !== described.name && described.hidden];
        const { minimum, ...plain } = step;
        return el('li', {},
          el('div', { className: 'what' }, el('span', {}, described.name), el('span', { className: 'detail' }, detail.filter(Boolean).join(', '))),
          moreButton(described.name, () => [
            [
              { name: minimum ? 'Not in Minimum' : 'In Minimum', run: () => setSteps(draft.steps.with(index, minimum ? plain : { ...plain, minimum: true }), index) },
              ...(index ? [{ name: 'Move up', run: () => setSteps(swapped(index, index - 1), index - 1) }] : []),
              ...(index < draft.steps.length - 1 ? [{ name: 'Move down', run: () => setSteps(swapped(index, index + 1), index + 1) }] : []),
            ],
            [{ name: 'Remove', isDanger: true, run: () => setSteps(draft.steps.toSpliced(index, 1), index) }],
          ]));
      }));
      if (!draft.steps.length) list.replaceChildren(el('li', { className: 'muted' }, 'No steps yet.'));
    }

    const include = button('Add step', () => {
      const value = Object.hasOwn(TYPED_KINDS, kind.value) ? text.value : choice.value;
      const { steps, error } = addStep(draft.steps, { id: crypto.randomUUID(), [kind.value]: value });
      if (error) return say(error);
      say(draft.name.trim() ? '' : 'Name the routine to save it.');
      draft.steps = steps;
      text.value = '';
      draw();
      offer();
      persist();
    });
    text.onkeydown = (event) => {
      if (event.key === 'Enter') include.click();
    };

    draw();
    offer();
    element.replaceChildren(
      name,
      el('div', { className: 'card' }, el('h2', {}, 'Routine'), field('Cue (optional)', cue)),
      el('div', { className: 'card' }, el('h2', {}, 'Time of day'), part),
      el('div', { className: 'card' }, days.element),
      el('div', { className: 'card' }, el('div', { className: 'headed' }, el('h2', {}, 'Steps'), stepCount), list),
      el('div', { className: 'card' }, el('h2', {}, 'Add a step'), kindField, choiceField, textField, ideas,
        el('div', { className: 'actions' }, include)));
  }

  return {
    element,
    show(data) {
      ({ habits, settings } = data);
      if (draft) return;
      const found = routineList(data.routineRecords).find((candidate) => candidate.id === item);
      if (!found && item !== 'new') return replaceHash(LIST_HASH);
      draft = found
        ? { id: found.id, name: found.name, cue: found.cue ?? '', days: found.days, part: found.part ?? ANY_TIME, steps: found.steps }
        : { name: '', cue: '', days: EVERY_DAY, part: ANY_TIME, steps: [] };
      document.getElementById('tracker-title').textContent = found ? 'Edit routine' : 'Add a routine';
      build();
    },
  };
}
