import {
  TRACKERS, DAY_TAG, DAY_DETAILS, AMOUNT_RULES, localDate, shiftDay, dayHeading, parseNumber,
  sumMoney, formatAmount, stepValue, toggleOption, amountOf,
} from './trackers.js';
import {
  putEntry, entriesOn, latestValueBefore, getSettings, entriesOfTrackers, changeTracker, savedValue, saveValue,
} from './store.js';
import { UNITS, preferenceOf, shownWeight, savedWeight, weightUnit, inShownUnit } from './units.js';
import { weighNow } from './weightpage.js';
import { monthStart, monthName, comparisonStatement, budgetStatement } from './due.js';
import { BALANCE, BALANCE_AMOUNT, BALANCE_TYPES, balancesOf, totalIn, totalComparison } from './balances.js';
import { byId, el, button, say, enqueue, isOn, isRepeatTap, undoToast, withUnits } from './ui.js';
import { startSleep } from './sleeppage.js';
import { SLEEP_STARTED_KEY } from './sleep.js';
import { pickDate } from './pickers.js';
import { todayPanel } from './todaypage.js';
import { trackerName, trackerHash } from './trackerpage.js';
import { FEELINGS, planClearing, reasonChoices } from './feelings.js';
import { addDetails } from './feelingpanel.js';
import { NOTED, planDayReading, isDetailOf } from './daydetails.js';
import { addDayDetails, habitNotesFold, saveDayDetails } from './daypanel.js';
import { PERSON, PEOPLE_DETAILS, planClearingGroups } from './people.js';
import { setPeople } from './peoplepicker.js';
import { addNames } from './namespanel.js';
import { CATEGORY, categoryList, categoryName } from './categories.js';
import { SLEEP_TIMES, splitDay, sleepText } from './sleep.js';
import { sleepTimer, removeSleep } from './sleeptimer.js';
import { fastText } from './fasting.js';
import { fastTimer, tapFastDay, removeFast } from './fasttimer.js';
import { PROJECT, KIND_WORDS, projectList, projectName, sessionText } from './interests.js';
import { sessionPanel, fillProjects, removeSession, tapHobbyDay } from './sessiontimer.js';
import { HABITS, habitList, doneOn, dayHabits } from './habits.js';
import { habitRecords, tapHabit } from './habitactions.js';
import { habitTaps } from './habitpage.js';
import { ROUTINE, routineList, routinesOn, runHash } from './routines.js';
import { entryText } from './journal.js';
import { PLAN, WORKOUT, PROGRAM, unfinishedWorkout } from './workout.js';
import { WORKOUT_HASH, TRAINING_HASH } from './workoutactions.js';
import { measured } from './compare.js';
import { backupReminder } from './backuppanel.js';
import { liveCards } from './livecard.js';
import { sleepFacts, weightFacts, trainingFacts, moneyFacts, dueFacts, habitFacts, habitMarks, weekMarks } from './daily.js';

const SAVE_FAILED = "Couldn't save that reading. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const TRACKERS_HASH = '#/trackers';
const DAY_CHECK_MS = 20_000;
const DOMAIN_ORDER = ['Body', 'Self', 'People', 'Work and Money', 'Environment', 'Meaning', 'Experience'];
const CARD_IDS = ['sleep', 'weight', 'training', 'checkups', HABITS.id, 'spending'];

const state = { date: localDate(), followsToday: true, panelDay: localDate() };

let refreshSummaries = async () => {};

async function saveReading(tracker, date, value) {
  if (value === null && tracker.detailsId) {
    return changeTracker(tracker.detailsId, (records) => planClearing(tracker, date, records));
  }
  if (value === null && tracker.namesId) {
    return changeTracker(PEOPLE_DETAILS.id, (records) => planClearingGroups(tracker, date, records));
  }
  if (NOTED.includes(tracker.id)) {
    return changeTracker(DAY_DETAILS.id, (records) => planDayReading(tracker, date, value, records));
  }
  return saveValue(tracker, date, value);
}

const ownEntries = (entries, tracker) =>
  entries.filter((entry) => [tracker.id, tracker.timesId, tracker.detailsId, tracker.namesId].includes(entry.trackerId)
    || isDetailOf(entry, tracker));

// The date is bound when the control is built, so a late event can never land on another day.
function commit(control, tracker, date, write) {
  return enqueue(async () => {
    let failed = false;
    try {
      await write();
      say('');
    } catch (error) {
      console.error(error);
      say(SAVE_FAILED);
      failed = true;
    }
    control.show(ownEntries(await entriesOn(date), tracker));
    await refreshSummaries().catch((error) => {
      console.error(error);
      say(LOAD_FAILED);
    });
    return !failed;
  }, SAVE_FAILED);
}

function group(tracker, ...children) {
  return el('fieldset', { className: 'tracker' }, el('legend', {}, trackerName(tracker)), ...children);
}

function toggles(tracker, date, labels, isPressed, nextValue) {
  const control = {
    show(entries) {
      const value = entries.find(({ trackerId }) => trackerId === tracker.id)?.value;
      for (const node of buttons) node.setAttribute('aria-pressed', String(isPressed(value, node.textContent)));
    },
  };
  const buttons = labels.map((label) =>
    button(label, () => commit(control, tracker, date, async () =>
      saveReading(tracker, date, nextValue(await savedValue(tracker, date), label))), { 'aria-pressed': 'false' }));
  control.element = group(tracker, el('div', { className: 'options' }, ...buttons));
  if (tracker.type === 'done') control.element.classList.add('inline');
  return control;
}

function numberControl(tracker, date, { shown = (value) => value, saved = (value) => value } = {}) {
  const input = el('input', {
    type: 'text',
    inputMode: tracker.integer ? 'numeric' : 'decimal',
    autocomplete: 'off',
    'aria-label': tracker.unit ? `${tracker.label}, ${tracker.unit}` : tracker.label,
  });
  const control = {
    show(entries) {
      input.value = shown(entries.find(({ trackerId }) => trackerId === tracker.id)?.value) ?? '';
    },
  };
  input.onchange = () => {
    const { value, error } = parseNumber(input.value, tracker);
    if (error) return say(`${tracker.label}: ${error}`);
    commit(control, tracker, date, () => saveReading(tracker, date, value === null ? null : saved(value)));
  };
  const stepper = (sign, direction, verb) =>
    button(sign, () => commit(control, tracker, date, async () => {
      const current = await savedValue(tracker, date);
      const previous = current === null && tracker.usePrevious ? await latestValueBefore(tracker.id, date) : undefined;
      await saveReading(tracker, date, stepValue(tracker, current, direction, previous));
    }), { className: 'step', 'aria-label': `${verb} ${tracker.label.toLowerCase()}` });

  const row = el('div', { className: 'number-row' }, input);
  if (tracker.step) {
    row.prepend(stepper('−', -1, 'Less'));
    row.append(stepper('+', 1, 'More'));
  }
  if (tracker.unit) row.append(el('span', { className: 'unit' }, tracker.unit));
  control.element = group(tracker, row);
  control.element.classList.add('inline');
  return control;
}

function weightControl(tracker, date, preference) {
  return numberControl({ ...tracker, ...(preference && { unit: preference.weight }) }, date, {
    shown: (value) => shownWeight(value, preference),
    saved: (amount) => savedWeight(amount, preference),
  });
}

// The timer saves to today, so the day shown follows it there.
const timerSave = (control, tracker, date) => async (write) => {
  await commit(control, tracker, date, write);
  if (date !== localDate()) goToDay(localDate());
};

function sleepControl(tracker, date) {
  const control = numberControl(tracker, date);
  const showHours = control.show;
  const list = el('ul', { className: 'entries' });
  const save = (write) => commit(control, tracker, date, write);
  const timer = sleepTimer(tracker, timerSave(control, tracker, date));

  control.show = (entries) => {
    const hours = entries.filter(({ trackerId }) => trackerId === tracker.id);
    const times = entries.filter(({ trackerId }) => trackerId === SLEEP_TIMES.id);
    showHours(hours);
    const { naps } = splitDay(times.map(({ value }) => value), hours[0]?.value ?? null);
    list.replaceChildren(...times.map((entry) => {
      const nap = naps.includes(entry.value);
      const text = sleepText(entry.value);
      return el('li', {}, el('span', {}, nap ? `Nap, ${text}` : text),
        button('Remove', () => save(() => removeSleep(tracker, entry)), { className: 'remove', 'aria-label': `Remove ${nap ? 'nap' : 'sleep'} ${text}` }));
    }));
    if (date === localDate()) timer.render();
  };
  control.element.append(list, timer.element);
  return control;
}

// For writes that resolve to why nothing was written.
async function commitPlanned(control, tracker, date, write) {
  let problem;
  await commit(control, tracker, date, async () => {
    problem = await write();
  });
  if (problem) say(problem);
}

function fastingControl(tracker, date, { timers = true } = {}) {
  const list = el('ul', { className: 'entries' });
  const save = (write) => commitPlanned(control, tracker, date, write);
  const done = button('Done', () => save(() => tapFastDay(date)), { 'aria-pressed': 'false', 'aria-label': 'Done fasting' });
  const control = {
    element: group(tracker, el('div', { className: 'options' }, done)),
    show(entries) {
      done.setAttribute('aria-pressed', String(entries.some(({ trackerId }) => trackerId === tracker.id)));
      const times = entries.filter(({ trackerId }) => trackerId === tracker.timesId)
        .sort((a, b) => Date.parse(a.value.startedAt) - Date.parse(b.value.startedAt));
      list.replaceChildren(...times.map((entry) => {
        const text = fastText(entry.value);
        const remove = button('Remove', async () => {
          if (isRepeatTap('remove-fast')) return;
          await save(() => removeFast(entry));
          done.focus({ preventScroll: true });
        }, { className: 'remove', 'aria-label': `Remove fast ${text}` });
        return el('li', {}, el('span', {}, text), remove);
      }));
      if (timers && date === localDate()) timer.render();
    },
  };
  const timer = fastTimer(timerSave(control, tracker, date));
  control.element.classList.add('inline');
  control.element.append(list, timer.element);
  return control;
}

function hobbyDone(tracker, date) {
  const done = button('Done', () => commitPlanned(control, tracker, date, () => tapHobbyDay(date)),
    { 'aria-pressed': 'false', 'aria-label': 'Done hobbies' });
  const control = {
    element: group(tracker, el('div', { className: 'options' }, done)),
    show(entries) {
      done.setAttribute('aria-pressed', String(entries.some(({ trackerId }) => trackerId === tracker.id)));
    },
  };
  control.element.classList.add('inline');
  return control;
}

// Both trackers' panels show which one is running, so a start or end redraws them all.
const sessionPanels = new Map();

function sessionControl(tracker, date, projects) {
  const control = tracker.type === 'done' ? hobbyDone(tracker, date) : numberControl(tracker, date);
  const showReading = control.show;
  const list = el('ul', { className: 'entries' });
  const word = KIND_WORDS[tracker.id];
  const project = el('select', { 'aria-label': `Project for ${word}` });
  project.hidden = !fillProjects(project, projects, tracker.id);
  const saveTimer = timerSave(control, tracker, date);
  const panel = sessionPanel({
    startLabel: `Start ${word}`,
    startFields: [project],
    choice: () => [tracker.id, project.value],
    shows: (running) => running === tracker.id,
    projects: () => projects,
  }, async (write) => {
    await saveTimer(write);
    for (const other of sessionPanels.values()) other.render();
  });
  sessionPanels.set(tracker.id, panel);

  control.show = (entries) => {
    showReading(entries.filter(({ trackerId }) => trackerId === tracker.id));
    const sessions = entries.filter(({ trackerId, value }) => trackerId === tracker.timesId && value.tracker === tracker.id)
      .sort((a, b) => Date.parse(a.value.startedAt) - Date.parse(b.value.startedAt));
    list.replaceChildren(...sessions.map((entry) => {
      const text = sessionText(entry.value, projectName(projects, entry.value.project));
      const remove = button('Remove', async () => {
        if (isRepeatTap('remove-session')) return;
        await commitPlanned(control, tracker, date, () => removeSession(entry));
        control.element.querySelector('.options button, input').focus({ preventScroll: true });
      }, { className: 'remove', 'aria-label': `Remove ${word} session ${text}` });
      return el('li', {}, el('span', {}, text), remove);
    }));
    if (date === localDate()) panel.render();
  };
  control.element.append(list, panel.element);
  return control;
}

function habitControl(tracker, date, habits, routines) {
  let offered;
  const taps = habitTaps((id) => commit(control, tracker, date, () => tapHabit(id, date)));
  const notes = habitNotesFold(date, (of, patch) => commit(control, tracker, date, () => saveDayDetails(of, date, patch)));
  const control = {
    element: group(tracker, ...routinesOn(routines, date).map(({ id, name, cue }) => el('a', {
      className: 'workout-link routine-link', href: runHash(id, date), 'aria-label': ['Routine: ' + name, cue].filter(Boolean).join(', '),
    }, name, ...(cue ? [el('span', { className: 'detail' }, cue)] : []))), taps.element, notes.element),
    show(entries) {
      const done = doneOn(entries, date);
      // Chosen once, so a put away habit can be tapped back on without its button moving.
      offered ??= dayHabits(habits, done);
      taps.show(offered, done);
      notes.show(habits.filter(({ id }) => done.has(id)), entries);
    },
  };
  return control;
}

const timedControls = { sleep: sleepControl, fasting: fastingControl, hobbies: sessionControl, learning: sessionControl };

// A routine's tracker step: the daily control, without its timers.
export function routineControl(tracker, date, { entries, unitRecords }) {
  let control;
  if (tracker.id === 'weight') control = weightControl(tracker, date, preferenceOf(unitRecords));
  else if (tracker.id === 'fasting') control = fastingControl(tracker, date, { timers: false });
  else if (tracker.id === 'hobbies') control = hobbyDone(tracker, date);
  else control = controls[tracker.type](tracker, date);
  control.show(ownEntries(entries, tracker));
  for (const node of control.element.querySelectorAll('.options button:not([aria-label])')) {
    if (tracker.type === 'done') node.setAttribute('aria-label', `${node.textContent}: ${tracker.label}`);
  }
  return control.element;
}

function amountFields(tracker) {
  const amount = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: 'Amount', 'aria-label': `${tracker.label} amount` });
  const category = tracker.categories && el('select', { 'aria-label': `${tracker.label} category` },
    el('option', { value: '' }, 'Category'),
    ...tracker.categories.map(({ key, name }) => el('option', { value: key }, name)));
  return {
    nodes: category ? [amount, category] : [amount],
    read() {
      const { value, error } = parseNumber(amount.value, AMOUNT_RULES);
      if (error || value === null) return { error: error ?? 'Enter an amount.' };
      if (category && !category.value) return { error: 'Choose a category.' };
      return { value: category ? { amount: value, category: category.value } : value };
    },
    clear() {
      amount.value = '';
      if (category) category.value = '';
    },
  };
}

function noteFields(tracker) {
  const note = el('input', { type: 'text', maxLength: 500, autocomplete: 'off', placeholder: 'A line or two', 'aria-label': `${tracker.label} note` });
  return {
    nodes: [note],
    read: () => (note.value.trim() ? { value: note.value.trim() } : { error: 'Write something first.' }),
    clear() {
      note.value = '';
    },
  };
}

const describe = (tracker, value) => {
  if (tracker.type === 'note') return entryText(value);
  return value.category
    ? `${formatAmount(value.amount)}, ${categoryName(tracker.categories, value.category)}`
    : formatAmount(value);
};

function listControl(tracker, date) {
  const fields = tracker.type === 'note' ? noteFields(tracker) : amountFields(tracker);
  const add = el('button', { type: 'submit' }, 'Add');
  const list = el('ul', { className: 'entries' });
  const total = el('p', { className: 'total', hidden: true });
  const rows = new Map();
  let adding = false;

  const control = {
    show(entries) {
      const ids = new Set(entries.map((entry) => entry.id));
      for (const [id, row] of rows) {
        if (ids.has(id)) continue;
        const neighbour = row.nextElementSibling ?? row.previousElementSibling;
        const hadFocus = row.contains(document.activeElement);
        row.remove();
        rows.delete(id);
        if (hadFocus) (neighbour?.querySelector('button') ?? add).focus({ preventScroll: true });
      }
      for (const entry of entries.filter(({ id }) => !rows.has(id))) {
        const text = describe(tracker, entry.value);
        const remove = button('Remove', async () => {
          const removed = await commit(control, tracker, date, () => putEntry({ ...entry, value: null, deleted: true }));
          if (removed) undoToast('Removed', () => commit(control, tracker, date, () => putEntry(entry)));
        }, { className: 'remove', 'aria-label': `Remove ${text}` });
        const question = entry.value.question ? [el('span', { className: 'detail' }, entry.value.question)] : [];
        const row = el('li', {}, el('span', {}, ...question, el('span', { className: 'answer' }, text)), remove);
        rows.set(entry.id, row);
        list.append(row);
      }
      total.hidden = tracker.type !== 'amount' || !entries.length;
      if (!total.hidden) total.textContent = `Total ${formatAmount(sumMoney(entries.map(({ value }) => amountOf(value))))}`;
    },
  };

  const form = el('form', { className: 'add-form', noValidate: true }, ...fields.nodes, add);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (adding) return;
    const { value, error } = fields.read();
    if (error) return say(`${tracker.label}: ${error}`);
    adding = true;
    const saved = await commit(control, tracker, date, () =>
      putEntry({ id: crypto.randomUUID(), trackerId: tracker.id, date, value }));
    if (saved) fields.clear();
    adding = false;
  };
  control.element = group(tracker, total, form, list);
  control.element.classList.add('inline');
  return control;
}

const controls = {
  choice: (tracker, date) => toggles(tracker, date, tracker.options,
    (value, option) => value === option,
    (value, option) => (value === option ? null : option)),
  multi: (tracker, date) => toggles(tracker, date, tracker.options,
    (value, option) => Boolean(value?.includes(option)),
    (value, option) => toggleOption(value ?? [], option, tracker.options)),
  done: (tracker, date) => toggles(tracker, date, [tracker.doneLabel ?? 'Done'],
    (value) => value === true,
    (value) => (value ? null : true)),
  number: numberControl,
  amount: listControl,
  note: listControl,
};

// With several balances, one field would change only one of them.
function totalRow(tracker, control, statement) {
  const total = el('p', { className: 'total', hidden: true });
  const link = el('a', { className: 'workout-link', href: '#/tracker/money/balances', hidden: true }, 'Update balances');
  control.element.append(total, statement, link);
  return (balances, month) => {
    const several = balances.some(({ first }) => !first);
    control.element.querySelector('.number-row').hidden = several;
    total.hidden = !several;
    link.hidden = !several;
    const amount = totalIn(balances, month);
    total.textContent = amount === null ? 'No amount yet.' : `Total ${formatAmount(amount)}`;
    link.setAttribute('aria-label', `Update balances: ${tracker.label}`);
  };
}

function monthlyControl(tracker, month) {
  const control = numberControl(tracker, month);
  const statement = el('p', { className: 'statement' });
  control.element.append(statement);
  const showTotal = BALANCE_TYPES.includes(tracker.id) && totalRow(tracker, control, statement);
  if (tracker.limit) control.element.append(el('p', { className: 'hint' }, 'Spending and paid bills are counted.'));
  return {
    ...control,
    tracker,
    summarise(records) {
      const of = (id) => records.filter((record) => record.trackerId === id);
      if (showTotal) {
        const balances = balancesOf(records, tracker);
        showTotal(balances, month);
        statement.textContent = totalComparison(balances, month);
        return;
      }
      if (!tracker.limit) {
        statement.textContent = comparisonStatement(of(tracker.id), month);
        return;
      }
      const { carried, text } = budgetStatement({ limits: of(tracker.id), spending: of('spending'), bills: of('bills') }, month);
      control.element.querySelector('input').placeholder = carried ?? '';
      statement.textContent = text;
    },
  };
}

function monthlyControls(date, shown) {
  const month = monthStart(date);
  const monthly = shown.filter(({ type }) => type === 'monthly').map((tracker) => monthlyControl(tracker, month));
  const needed = monthly.map(({ tracker }) => tracker.id);
  if (monthly.some(({ tracker }) => tracker.limit)) needed.push('spending', 'bills');
  if (needed.some((id) => BALANCE_TYPES.includes(id))) needed.push(BALANCE.id, BALANCE_AMOUNT.id);

  async function refresh() {
    if (!monthly.length) return;
    const records = await entriesOfTrackers([...new Set(needed)]);
    for (const control of monthly) control.summarise(records);
  }
  return { month, monthly, refresh };
}

function foldedDayTag(date, entries) {
  const control = controls[DAY_TAG.type](DAY_TAG, date);
  const tagged = ownEntries(entries, DAY_TAG);
  control.show(tagged);
  const options = control.element.querySelector('.options');
  options.setAttribute('role', 'group');
  options.setAttribute('aria-label', DAY_TAG.label);
  return el('details', { className: 'tracker day-tag', open: tagged.length > 0 },
    el('summary', {}, 'Tag an unusual day'), options);
}

const summaryOf = (tracker, entries, preference) => {
  const own = entries.filter(({ trackerId }) => trackerId === tracker.id);
  if (!own.length) return null;
  if (tracker.type === 'amount') return formatAmount(sumMoney(own.map(({ value }) => amountOf(value))));
  if (tracker.type === 'note') return `${own.length} ${own.length === 1 ? 'entry' : 'entries'}`;
  const [{ value }] = own;
  if (tracker.id === 'weight') return `${shownWeight(value, preference)} ${preference.weight}`;
  if (tracker.type === 'number') return measured(value, tracker.unit);
  return tracker.type === 'multi' ? value.join(', ') : value;
};

// Folds opened on this visit stay open when the day is redrawn.
const opened = new Set();

function foldButton(key, panel, label, name) {
  const node = button(label, () => set(panel.hidden), { 'aria-expanded': 'false', 'aria-label': `${label}: ${name}` });
  function set(open, focus = open) {
    panel.hidden = !open;
    node.setAttribute('aria-expanded', String(open));
    opened[open ? 'add' : 'delete'](key);
    if (focus) panel.querySelector('input, button, select, a, summary')?.focus({ preventScroll: true });
  }
  set(opened.has(key), false);
  return node;
}

const nameLink = (name, href) => (href ? el('a', { href, className: 'row-name' }, name) : el('span', { className: 'row-name' }, name));

// The control's own label repeats the row's name, so it is kept for screen readers only.
function hideName(control, name) {
  const legend = control.element.querySelector(':scope > legend');
  if (!legend) return;
  legend.textContent = name;
  legend.className = 'visually-hidden';
}

function logLine(key, name, href, ...trailing) {
  const head = el('div', { className: 'line-head' }, nameLink(name, href), ...trailing);
  return el('li', { className: 'log-line', 'data-tracker': key }, head);
}

function trackerLine(tracker, control, preference) {
  hideName(control, tracker.label);
  const href = trackerHash(tracker.id);
  if (tracker.type === 'done') {
    const options = control.element.querySelector('.options');
    for (const node of options.querySelectorAll('button:not([aria-label])')) {
      node.setAttribute('aria-label', `${node.textContent}: ${tracker.label}`);
    }
    const timer = tracker.id === 'fasting' && control.element.querySelector('.sleep-timer');
    const line = logLine(tracker.id, tracker.label, href, ...(timer ? [timer] : []), options);
    line.append(control.element);
    return line;
  }
  const panel = el('div', { className: 'log-panel' }, control.element);
  const empty = tracker.type === 'amount' || tracker.type === 'note' ? 'Add' : 'Log';
  const fold = foldButton(tracker.id, panel, empty, tracker.label);
  const show = control.show;
  control.show = (entries) => {
    show(entries);
    const summary = summaryOf(tracker, entries, preference);
    fold.replaceChildren(...withUnits(summary ?? empty));
    fold.classList.toggle('value', summary !== null);
    fold.setAttribute('aria-label', `${tracker.label}: ${summary ?? empty}`);
  };
  const line = logLine(tracker.id, tracker.label, href, fold);
  line.append(panel);
  return line;
}

const CELL_WORDS = { 0: '', 1: 'on', half: 'half' };

function logCard(key, name, href) {
  const value = el('strong', { className: 'value' });
  const detail = el('p', { className: 'detail' });
  const week = el('span', { className: 'week-count' });
  const actions = el('div', { className: 'card-actions' });
  const head = el('div', { className: 'card-head' }, nameLink(name, href), value);
  const element = el('li', { className: 'card log-card', 'data-tracker': key }, head, detail,
    el('div', { className: 'card-foot' }, week, actions));
  let fold;
  return {
    element,
    actions,
    // The value itself becomes the button that opens the panel.
    foldFrom(toggle, name) {
      fold = toggle;
      fold.className = 'value';
      fold.dataset.name = name;
      value.replaceWith(fold);
    },
    show(facts, marks, noun) {
      const text = facts.value ?? (fold ? 'Log' : '');
      (fold ?? value).replaceChildren(...withUnits(text));
      fold?.setAttribute('aria-label', `${fold.dataset.name}: ${text}`);
      detail.replaceChildren(...withUnits(facts.detail ?? ''));
      detail.hidden = !facts.detail;
      if (!marks) return;
      const count = marks.filter(Boolean).length;
      week.replaceChildren(
        el('span', { className: 'small-week', 'aria-hidden': 'true' }, ...marks.map((mark) => el('i', { className: CELL_WORDS[mark] }))),
        el('span', {}, `${count} ${count === 1 ? noun : `${noun}s`} this week`));
    },
  };
}

// Each card, with what it says for the day shown.
function trackerCard(tracker, control, date, habits) {
  const isMoney = tracker.id === 'spending';
  const name = isMoney ? 'Money' : tracker.label;
  const card = logCard(tracker.id, name, trackerHash(tracker.id));
  // The same number pad as the Weight page. The redraw is not returned: the save would wait on its own queue.
  const addWeight = () => weighNow(() => {
    showDay().then(() => document.querySelector('[data-tracker="weight"] .card-actions button')?.focus({ preventScroll: true }));
  }, date);
  if (tracker.id === 'weight') {
    card.actions.append(button('Add', addWeight, { 'aria-label': 'Add: Weight' }));
  } else if (!control) {
    card.actions.append(el('a', { className: 'button', href: trackerHash(tracker.id), 'aria-label': `Open: ${name}` }, 'Open'));
    card.summarise = ({ records }) => card.show(dueFacts(records, tracker, localDate()));
    return card;
  }
  if (control) hideName(control, tracker.label);
  const panel = control && el('div', { className: 'log-panel' }, control.element);
  if (panel) card.element.append(panel);
  if (tracker.id === 'training') {
    const options = control.element.querySelector('.options');
    for (const node of options.querySelectorAll('button')) node.setAttribute('aria-label', `${node.textContent}: ${tracker.label}`);
    card.actions.append(options);
  } else if (tracker.id === 'sleep') {
    // Start sleep is the card's button; typing the hours opens from the value.
    control.element.querySelector('.sleep-timer').remove();
    card.foldFrom(foldButton(tracker.id, panel, 'Log', name), name);
    const start = button('Start sleep', startSleep, { className: 'button' });
    start.hidden = Boolean(localStorage.getItem(SLEEP_STARTED_KEY));
    card.actions.append(start);
  } else if (control) {
    const labels = { [HABITS.id]: 'Log', spending: 'Add spending' };
    card.actions.append(foldButton(tracker.id, panel, labels[tracker.id], name));
  }
  const workout = tracker.id === 'training' && el('a', { className: 'button' });
  if (workout) card.actions.append(workout);
  card.summarise = ({ records, habitData, units }) => {
    const today = localDate();
    const stateOn = (id) => {
      const days = new Set(records.filter((record) => record.trackerId === id).map((record) => record.date));
      return (day) => (days.has(day) ? 1 : 0);
    };
    if (tracker.id === 'sleep') card.show(sleepFacts(records, date), weekMarks(date, stateOn('sleep')), 'night');
    else if (tracker.id === 'weight') card.show(weightFacts(records, date, units), weekMarks(date, stateOn('weight')), 'day');
    else if (isMoney) card.show(moneyFacts(records, date, today));
    else if (tracker.id === HABITS.id) card.show(habitFacts(habits, habitData, date), habitMarks(habits, habitData, date), 'day');
    else {
      card.show(trainingFacts(records, date, today), weekMarks(date, stateOn('training')), 'day');
      const unfinished = unfinishedWorkout(records);
      workout.hidden = !unfinished && date !== today;
      workout.href = unfinished ? WORKOUT_HASH : TRAINING_HASH;
      workout.textContent = unfinished ? 'Continue' : 'Start';
      workout.setAttribute('aria-label', unfinished ? 'Continue workout' : 'Start a workout');
    }
  };
  return card;
}

function monthLine(control, month) {
  const { tracker, element } = control;
  hideName(control, tracker.label);
  const panel = el('div', { className: 'log-panel' }, el('p', { className: 'hint' }, monthName(month)), element);
  const fold = foldButton(tracker.id, panel, 'Add', tracker.label);
  const summarise = control.summarise;
  control.summarise = (records) => {
    summarise(records);
    const total = element.querySelector('.total:not([hidden])')?.textContent.replace(/^Total /, '');
    const typed = element.querySelector('input').value;
    const summary = total ?? (typed && formatAmount(Number(typed)));
    fold.replaceChildren(...withUnits(summary || 'Add'));
    fold.classList.toggle('value', Boolean(summary));
    fold.setAttribute('aria-label', `${tracker.label}: ${summary || 'Add'}`);
  };
  const line = logLine(tracker.id, tracker.label, trackerHash(tracker.id), fold);
  line.append(panel);
  return line;
}

const dueLine = (tracker) => logLine(tracker.id, tracker.label, trackerHash(tracker.id),
  el('a', { className: 'button', href: trackerHash(tracker.id), 'aria-label': `Open: ${tracker.label}` }, 'Open'));

function renderHeader(date) {
  const today = localDate();
  byId('day-name').textContent = dayHeading(date, today);
  byId('date-picker').max = today;
  byId('date-picker').value = date;
  byId('next-day').setAttribute('aria-disabled', String(date >= today));
}

let logLive;
let todayLive;

export function showDay() {
  const { date } = state;
  return enqueue(async () => {
    if (date !== state.date) return;
    const host = byId('readings');
    try {
      const [settings, entries, categoryRecords, unitRecords] = await Promise.all(
        [getSettings(), entriesOn(date), entriesOfTrackers(['spending', CATEGORY.id]), entriesOfTrackers([UNITS.id])]);
      const categories = categoryList(categoryRecords);
      const projects = projectList(await entriesOfTrackers([PROJECT.id]));
      sessionPanels.clear();
      const shown = TRACKERS.filter((tracker) => isOn(tracker, settings))
        .map((tracker) => ({ ...tracker, ...(tracker.categories && { categories }) }));
      const reasons = new Set(reasonChoices(
        await entriesOfTrackers(FEELINGS.flatMap(({ id, detailsId }) => [id, detailsId])), localDate()));
      setPeople(await entriesOfTrackers([PERSON.id]));
      const habits = habitList(await habitRecords(), settings);
      const routines = routineList(await entriesOfTrackers([ROUTINE.id]));
      const preference = preferenceOf(unitRecords);
      const view = monthlyControls(date, shown);
      const cards = [];
      const redraw = {};
      const rows = shown.map((tracker) => {
        if (tracker.type === 'monthly') {
          return { tracker, element: monthLine(view.monthly.find(({ tracker: of }) => of.id === tracker.id), view.month) };
        }
        if (tracker.type === 'due') {
          if (tracker.id !== 'checkups') return { tracker, element: dueLine(tracker) };
          const card = trackerCard(tracker, null, date);
          cards.push(card);
          return { tracker, element: card.element };
        }
        if (tracker.id === 'weight') {
          const card = trackerCard(tracker, null, date);
          cards.push(card);
          return { tracker, element: card.element };
        }
        const build = timedControls[tracker.id] ?? controls[tracker.type];
        let control;
        if (tracker.id === HABITS.id) control = habitControl(tracker, date, habits, routines);
        else control = build(tracker, date, projects);
        if (tracker.detailsId) addDetails(control, tracker, date, reasons, commit);
        if (tracker.namesId) addNames(control, tracker, date, commit);
        if (NOTED.includes(tracker.id)) addDayDetails(control, tracker, date, commit);
        const card = CARD_IDS.includes(tracker.id) && trackerCard(tracker, control, date, habits);
        const element = card ? card.element : trackerLine(tracker, control, preference);
        if (card) cards.push(card);
        control.show(ownEntries(entries, tracker));
        if (tracker.id === 'spending') {
          redraw.spending = async () => control.show(ownEntries(await entriesOn(date), tracker));
        }
        return { tracker, element };
      });
      if (view.monthly.length) {
        const monthEntries = await entriesOn(view.month);
        for (const control of view.monthly) control.show(ownEntries(monthEntries, control.tracker));
      }
      const sections = DOMAIN_ORDER.flatMap((domain) => {
        const own = rows.filter(({ tracker }) => tracker.domain === domain);
        if (!own.length) return [];
        const isCard = ({ tracker }) => CARD_IDS.includes(tracker.id);
        const ordered = [...own.filter(isCard), ...own.filter((row) => !isCard(row))];
        return [el('section', {}, el('h2', {}, domain), el('ul', { className: 'log-list' }, ...ordered.map(({ element }) => element)))];
      });
      if (!shown.length) {
        sections.unshift(el('p', { className: 'empty' }, 'All trackers are off. ', el('a', { href: TRACKERS_HASH }, 'Choose trackers')));
      }
      const panel = todayPanel(settings, () => refreshSummaries());
      const reminder = backupReminder();
      const redrawLive = async () => {
        goToDay(localDate());
        await showDay();
        [...document.querySelectorAll('main:not([hidden]) h1')].find((heading) => heading.checkVisibility())?.focus({ preventScroll: true });
      };
      logLive ??= liveCards(redrawLive, byId('day-title'), 'Now');
      todayLive ??= liveCards(redrawLive, byId('today-title'));
      refreshSummaries = async () => {
        await view.refresh();
        // Undoing a done mark can take its cost out of the day's Spending list.
        await redraw.spending?.();
        const habitData = await habitRecords();
        const records = inShownUnit(await entriesOfTrackers(
          ['sleep', 'weight', 'training', 'spending', 'budget', 'bills', 'checkups', WORKOUT.id, PLAN.id, PROGRAM.id, UNITS.id]));
        for (const card of cards) card.summarise({ records, habitData, units: weightUnit(unitRecords) });
        await logLive.show();
        await todayLive.show();
        await panel.refresh();
        state.panelDay = localDate();
      };
      await refreshSummaries();
      renderHeader(date);
      host.replaceChildren(logLive.element, ...sections, foldedDayTag(date, entries));
      byId('today-content').replaceChildren(...(reminder ? [reminder] : []), todayLive.element, ...panel.elements);
    } catch (error) {
      refreshSummaries = async () => {};
      renderHeader(date);
      byId('readings').replaceChildren();
      byId('today-content').replaceChildren();
      throw error;
    }
  }, LOAD_FAILED);
}

// With a past day in the log, midnight changes only the Today panel.
const refreshToday = () => enqueue(() => refreshSummaries(), LOAD_FAILED);

function goToDay(date) {
  const today = localDate();
  const target = date > today ? today : date;
  state.followsToday = target === today;
  if (target === state.date) return renderHeader(target);
  state.date = target;
  say('');
  showDay();
}

export function startDaily() {
  const datePicker = byId('date-picker');
  byId('choose-day').onclick = () => pickDate(datePicker);
  byId('previous-day').onclick = () => goToDay(shiftDay(state.date, -1));
  byId('next-day').onclick = () => goToDay(shiftDay(state.date, 1));
  datePicker.onchange = () => {
    // Typing a year by hand passes through values such as 0002; wait for a plausible one.
    if (datePicker.value >= datePicker.min) goToDay(datePicker.value);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (state.followsToday) goToDay(localDate());
    else {
      renderHeader(state.date);
      if (state.panelDay !== localDate() && !byId('daily').hidden) refreshToday();
    }
  });
  // Left open past midnight, the screen would keep logging to yesterday. A half-typed reading is left to finish first.
  setInterval(() => {
    const typing = document.activeElement?.matches('#readings input, #readings select');
    if (state.followsToday && state.date !== localDate() && !typing) goToDay(localDate());
    else if (state.panelDay !== localDate() && !byId('daily').hidden) refreshToday();
  }, DAY_CHECK_MS);
  renderHeader(state.date);
}
