import {
  PROGRAM, PROGRAM_NAME_LIMIT, PROGRAM_PLAN_LIMIT, PROGRAM_WEEKS_RULES, plansOf, programsOf, runningProgram,
  nextInProgram, weekText, weekdaysText, programProblem, planSaveProgram, planStartProgram, planStopProgram,
  planRemoveProgram,
} from './workout.js';
import { localDate, parseNumber } from './trackers.js';
import { el, button, field, say, reconcile, isRepeatTap, twoStep, note } from './ui.js';
import { change } from './workoutactions.js';
import { plansSection, orderedRows, dayPicker, textInput } from './planspage.js';

const REMOVED_PLAN = 'Removed plan';

const planName = (plans, planId) => plans.find(({ id }) => id === planId)?.value.name ?? REMOVED_PLAN;

function programForm({ program, plans = [], save, cancel }) {
  const name = textInput({ maxLength: PROGRAM_NAME_LIMIT });
  const weeks = textInput({ inputMode: 'numeric' });
  const days = dayPicker('Training days');
  const list = el('ol', { className: 'due-items' });
  const select = el('select', { 'aria-label': 'Plan for the program' });
  const rows = orderedRows(list, select);
  let available = plans;

  const offer = () => {
    const chosen = select.value;
    select.replaceChildren(el('option', { value: '' }, 'Choose a plan'),
      ...available.map(({ id, value }) => el('option', { value: id }, value.name)));
    select.value = available.some(({ id }) => id === chosen) ? chosen : '';
  };

  const append = (planId) => {
    const label = planName(available, planId);
    const row = { planId, element: el('li', {}) };
    row.element.append(el('span', { className: 'item-name' }, label), rows.actions(row, label));
    rows.append(row);
  };

  const include = button('Add', () => {
    if (!select.value) return say('Choose a plan.');
    if (rows.all().length >= PROGRAM_PLAN_LIMIT) return say(`A program holds up to ${PROGRAM_PLAN_LIMIT} plans.`);
    append(select.value);
    select.value = '';
  });

  const clear = () => {
    name.value = program?.value.name ?? '';
    weeks.value = program?.value.weeks ?? '';
    days.show(program?.value.days);
    rows.clear();
    program?.value.planIds.forEach(append);
    offer();
  };

  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), list, el('div', { className: 'add-form' }, select, include), days.element, field('Weeks', weeks),
    el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save'), button('Cancel', () => cancel(clear))));
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (isRepeatTap('save program')) return;
    const length = parseNumber(weeks.value, PROGRAM_WEEKS_RULES);
    if (length.error) return say(`Weeks: ${length.error}`);
    const fields = {
      name: name.value.trim(), planIds: rows.all().map(({ planId }) => planId), days: days.read(), weeks: length.value,
    };
    if (await save(fields)) clear();
  };
  clear();

  return {
    element: form,
    update(current) {
      available = current;
      offer();
    },
  };
}

function programSection(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'Program');
  const none = note('No program is running.');
  const current = el('ul', { className: 'due-items' });
  const otherHeading = el('h2', {}, 'Other programs');
  const others = el('ul', { className: 'due-items' });
  const summary = el('summary', {}, 'Add a program');
  const details = el('details', {}, summary);
  const noPlans = note('Add a plan first.');
  let records = [];

  const changePrograms = (plan) => change(PROGRAM, plan, refresh);

  // Resolves to true once saved; the form stays as typed otherwise.
  async function save(id, fields) {
    const problem = programProblem(records, id, fields);
    if (problem) {
      say(problem);
      return false;
    }
    const written = await changePrograms((programs) => planSaveProgram(programs, id, fields, localDate()));
    return Boolean(written?.length);
  }

  const newId = () => crypto.randomUUID();
  let id = newId();
  const add = programForm({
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

  function runningDetails(program) {
    const plans = plansOf(records);
    const next = nextInProgram(records, program);
    const turns = program.value.planIds.map((planId, turn) =>
      `${planName(plans, planId)}${turn === next?.turn ? ' (next)' : ''}`);
    return {
      lines: [
        weekText(program, localDate()),
        `Training days: ${weekdaysText(program.value.days)}`,
        ...(next ? [] : ['This program has no plans left.']),
      ],
      turns,
    };
  }

  function idleDetails({ value }) {
    const plans = plansOf(records);
    const { weeks, days, planIds } = value;
    return {
      lines: [
        `${weeks} ${weeks === 1 ? 'week' : 'weeks'}, ${weekdaysText(days)}`,
        planIds.map((planId) => planName(plans, planId)).join(', '),
      ],
      turns: [],
    };
  }

  function actionsFor(program, isRunning, showForm) {
    const { id: programId, value } = program;
    const edit = button('Edit', showForm, { 'aria-label': `Edit: ${value.name}` });
    if (isRunning) {
      return [edit, twoStep({
        action: 'stop program', trigger: 'Stop', question: 'Stop this program?', confirm: 'Stop',
        'aria-label': `Stop: ${value.name}`,
        run: () => changePrograms(planStopProgram),
      })];
    }
    const start = () => changePrograms((programs) => planStartProgram(programs, programId));
    const startLabel = { 'aria-label': `Start: ${value.name}` };
    return [
      runningProgram(records)
        ? twoStep({
          action: `start program ${programId}`, trigger: 'Start', confirm: 'Start',
          question: 'Start this one instead of the running program?', run: start, ...startLabel,
        })
        : button('Start', () => {
          if (!isRepeatTap('start program')) start();
        }, startLabel),
      edit,
      twoStep({
        action: `remove program ${programId}`, trigger: 'Remove', question: 'Remove this program?', confirm: 'Remove',
        className: 'remove', 'aria-label': `Remove: ${value.name}`,
        run: () => changePrograms((programs) => planRemoveProgram(programs, programId)),
      }),
    ];
  }

  function programRow(program, isRunning, { lines, turns }) {
    const row = el('li', {});

    const showSummary = () => {
      const actions = actionsFor(program, isRunning, showForm);
      row.replaceChildren(
        el('span', { className: 'item-name' }, program.value.name),
        ...lines.map((line) => el('span', { className: 'detail' }, line)),
        ...(turns.length ? [el('ol', { className: 'turns' }, ...turns.map((turn) => el('li', {}, turn)))] : []),
        el('div', { className: 'actions' }, ...actions));
      return actions;
    };

    function showForm() {
      const back = () => showSummary()
        .find((action) => action.textContent === 'Edit').focus();
      const form = programForm({ program, plans: plansOf(records), save: (fields) => save(program.id, fields), cancel: back });
      row.replaceChildren(form.element);
      form.element.querySelector('input').focus();
    }

    showSummary();
    return row;
  }

  const rowsFor = (programs, isRunning) => programs.map((program) => {
    const described = isRunning ? runningDetails(program) : idleDetails(program);
    return {
      key: program.id,
      signature: JSON.stringify([program.editedAt, Boolean(runningProgram(records)), described]),
      build: () => programRow(program, isRunning, described),
    };
  });

  return {
    element: el('section', {}, heading, none, current, otherHeading, others, noPlans, details),
    show(loaded) {
      records = loaded;
      const plans = plansOf(records);
      add.update(plans);
      noPlans.hidden = plans.length > 0;
      details.hidden = !plans.length;
      const running = runningProgram(records);
      const idle = programsOf(records).filter((program) => program.id !== running?.id);
      none.hidden = Boolean(running);
      otherHeading.hidden = !idle.length;
      reconcile(current, rowsFor(running ? [running] : [], true), heading);
      reconcile(others, rowsFor(idle, false), heading);
    },
  };
}

export function programView(refresh) {
  const program = programSection(refresh);
  const plans = plansSection(refresh);
  return {
    element: el('div', {}, program.element, plans.element),
    show(records) {
      program.show(records);
      plans.show(records);
    },
  };
}
