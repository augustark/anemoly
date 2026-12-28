import {
  PROGRAM, PROGRAM_NAME_LIMIT, PROGRAM_PLAN_LIMIT, PROGRAM_WEEKS_RULES, plansOf, programsOf, runningProgram,
  nextInProgram, weekText, weekdaysText, programProblem, planSaveProgram, planStartProgram, planStopProgram,
  planRemoveProgram, comingWorkouts, weekdayOf, WEEKDAYS, KINDS, prefill, lastSets,
} from './workout.js';
import { localDate, parseNumber, shiftDay, dayLabel } from './trackers.js';
import { entryRows, small, icon } from './trackerparts.js';
import { weightUnit } from './units.js';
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

const NEXT_SHOWN = 3;
const NEXT_DAYS = 28;

const sizeOf = ({ exercises }) => {
  const sets = exercises.reduce((total, exercise) => total + exercise.sets, 0);
  return `${exercises.length} ${exercises.length === 1 ? 'exercise' : 'exercises'}, ${sets} ${sets === 1 ? 'set' : 'sets'}`;
};

// What a plan asks of one exercise, with the weight last used.
function targetRow(records, { exerciseId, name, kind, sets, target }) {
  const { field: countField } = KINDS[kind];
  const weight = prefill(lastSets(records, exerciseId), [], target, countField)?.weight;
  const asked = target === undefined ? `${sets} sets` : `${sets} × ${target}${kind === 'time' ? ' s' : ''}`;
  return { key: exerciseId, name, value: weight === undefined ? asked : `${asked}, ${weight} ${weightUnit(records)}` };
}

// The running program: what comes next, then its workouts.
function running(records) {
  const program = runningProgram(records);
  if (!program) return [];
  const today = localDate();
  const plans = new Map(plansOf(records).map((plan) => [plan.id, plan]));
  const [week, of] = [weekText(program, today), program.value.startedAt];
  const coming = comingWorkouts(records, today, shiftDay(today, NEXT_DAYS))
    .flatMap(({ date, plans: own }) => own.filter(({ id }) => program.value.planIds.includes(id)).map((plan) => ({ date, plan })))
    .slice(0, NEXT_SHOWN);
  const own = program.value.planIds.flatMap((id) => (plans.has(id) ? [plans.get(id)] : []));
  return [
    el('p', { className: 'reading' }, program.value.name),
    el('p', { className: 'muted' }, week),
    el('p', { className: 'muted' }, `Since ${dayLabel(localDate(new Date(of)), today)}`),
    el('div', { className: 'headed' }, el('h2', {}, 'Next'),
      el('span', { className: 'muted small' }, weekdaysText(program.value.days))),
    el('ul', { className: 'dated' }, ...coming.map(({ date, plan }, index) => el('li', {},
      el('span', { className: index ? 'tile' : 'tile next' },
        el('strong', {}, String(Number(date.slice(8)))), WEEKDAYS[weekdayOf(date)]),
      el('span', {}, el('strong', {}, plan.value.name), small(sizeOf(plan.value)))))),
    el('div', { className: 'headed' }, el('h2', {}, 'The program'),
      el('span', { className: 'muted small' }, `${own.length} ${own.length === 1 ? 'workout' : 'workouts'}, in turn`)),
    ...own.map(({ value }, index) => el('details', { className: 'next-fold', open: !index },
      el('summary', {}, el('span', {}, el('strong', {}, value.name), small(sizeOf(value))), icon('down', 'icon muted')),
      entryRows(value.exercises.map((exercise) => targetRow(records, exercise))))),
  ];
}

export function programView(refresh) {
  const program = programSection(refresh);
  const plans = plansSection(refresh);
  const current = el('div', {});
  const manage = el('div', { hidden: true }, program.element, plans.element);
  const open = () => {
    manage.hidden = false;
    edit.setAttribute('aria-expanded', 'true');
  };
  const edit = button('Edit program', () => {
    if (!manage.hidden) {
      manage.hidden = true;
      return edit.setAttribute('aria-expanded', 'false');
    }
    open();
    manage.querySelector('h2').focus();
  }, { 'aria-expanded': 'false' });
  const create = button('New program', () => {
    open();
    const fold = program.element.querySelector(':scope > details');
    fold.open = true;
    (fold.hidden ? plans.element.querySelector('summary') : fold.querySelector('input')).focus();
  });
  const buttons = el('div', { className: 'actions' }, edit, create);
  return {
    element: el('div', {}, current, buttons, manage),
    show(records) {
      program.show(records);
      plans.show(records);
      const nodes = running(records);
      current.replaceChildren(...nodes);
      // Without a running program there is nothing to show above, so the editing is the page.
      buttons.hidden = !nodes.length;
      if (!nodes.length) manage.hidden = false;
    },
  };
}
