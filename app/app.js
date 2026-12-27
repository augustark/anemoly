import {
  TRACKERS, DAY_TAG, DAY_DETAILS, AMOUNT_RULES, localDate, shiftDay, dayHeading, parseNumber,
  sumMoney, formatAmount, stepValue, toggleOption, amountOf,
} from './trackers.js';
import {
  buildBackup, backupFileName, parseBackup, shouldRestore, restoreSummary, lastBackupText, isBackupDue,
} from './backup.js';
import {
  protect, unprotect, isProtected, canProtect, readJson, WRONG_PASSWORD, NEEDS_SECURE_CONNECTION,
} from './protect.js';
import {
  putEntry, putSetting, entriesOn, latestValueBefore, getSettings, readEverything, mergeRecords,
  entriesOfTrackers, changeTracker, onUpgradeBlocked, savedValue, saveValue,
} from './store.js';
import { UNITS, preferenceOf, shownWeight, savedWeight } from './units.js';
import { monthStart, monthName, comparisonStatement, budgetStatement } from './due.js';
import { BALANCE, BALANCE_AMOUNT, BALANCE_TYPES, balancesOf, totalIn, totalComparison } from './balances.js';
import { byId, el, button, say, enqueue, isOn, replaceHash, isRepeatTap } from './ui.js';
import { dueBlock, DUE_PAGE_IDS } from './duepage.js';
import { showCalendarPage } from './calendarpage.js';
import { revisitBlock, showDecisionsPage } from './decisionspage.js';
import { showChartsPage } from './chartspage.js';
import { showDaysCompared, showSinceDate } from './findingspage.js';
import { showNotesPage, startCapture, todosBlock } from './notespage.js';
import { NOTE } from './notes.js';
import { fillLatest, showConditionsPage } from './conditionspage.js';
import { showWorkoutPage } from './workoutpage.js';
import { trackerName, trackerPageFor } from './trackerpage.js';
import { DECISION } from './decisions.js';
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
import { useStepControls } from './routinepage.js';
import { entryText } from './journal.js';
import { PLAN, WORKOUT, PROGRAM, plansLeftOn, unfinishedWorkout } from './workout.js';
import { WORKOUT_HASH, TRAINING_HASH } from './workoutactions.js';

const SAVE_FAILED = "Couldn't save that reading. Try again.";
const SETTING_FAILED = "Couldn't save that setting. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const EXPORT_FAILED = "Couldn't make the backup file. Try again.";
const RESTORE_FAILED = "Couldn't restore that file. Nothing was changed.";
const TRACKERS_HASH = '#/trackers';
const BACKUP_HASH = '#/backup';
const CALENDAR_HASH = '#/calendar';
const DECISIONS_HASH = '#/decisions';
const CHARTS_HASH = '#/charts';
const CONDITIONS_HASH = '#/conditions';
const FINDINGS_HASH = '#/findings';
const SINCE_HASH = '#/findings/since';
const NOTES_HASH = '#/notes';
const TODOS_HASH = '#/notes/todos';
const KEPT_HASH = '#/notes/kept';
const UPGRADE_BLOCKED = 'Close other Anemoly tabs to finish updating.';
const LAST_BACKUP_KEY = 'anemoly.lastBackupAt';
const DOWNLOAD_URL_LIFETIME_MS = 60_000;
const DAY_CHECK_MS = 20_000;
const PASSWORD_MIN_LENGTH = 8;
const PAGES_WITHOUT_PHONE_BAR = ['workout'];

// Matches the breakpoint in style.css.
const wideWindow = matchMedia('(min-width: 60rem)');

const dayName = byId('day-name');
const bar = byId('bar');
const moreMenu = byId('more');
const datePicker = byId('date-picker');
const nextDay = byId('next-day');
const restoreFile = byId('restore-file');
const saveForm = byId('save-form');
const newPassword = byId('new-password');
const repeatPassword = byId('repeat-password');
const showPasswords = byId('show-passwords');
const unlockForm = byId('unlock-form');
const filePassword = byId('file-password');

const state = { date: localDate(), followsToday: true };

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
function routineControl(tracker, date, { entries, unitRecords }) {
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
        const remove = button('Remove', () => commit(control, tracker, date, () =>
          putEntry({ ...entry, value: null, deleted: true })), { className: 'remove', 'aria-label': `Remove ${text}` });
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

function summaries(date, shown, redrawSpending) {
  const month = monthStart(date);
  const dueTrackers = date === localDate() ? shown.filter(({ type }) => type === 'due') : [];
  const due = dueTrackers.length ? dueBlock(dueTrackers) : null;
  const monthly = shown.filter(({ type }) => type === 'monthly').map((tracker) => monthlyControl(tracker, month));
  const revisit = date === localDate() ? revisitBlock() : null;
  const todos = date === localDate() ? todosBlock() : null;
  const needed = [...dueTrackers, ...monthly.map(({ tracker }) => tracker)].map(({ id }) => id);
  if (todos) needed.push(NOTE.id);
  if (revisit) needed.push(DECISION.id);
  if (monthly.some(({ tracker }) => tracker.limit)) needed.push('spending', 'bills');
  if (monthly.some(({ tracker }) => BALANCE_TYPES.includes(tracker.id))) needed.push(BALANCE.id, BALANCE_AMOUNT.id);

  async function refresh() {
    const records = await entriesOfTrackers([...new Set(needed)]);
    due?.show(records, refresh);
    todos?.show(records, refresh);
    // Undoing a done mark can take its cost out of the day's Spending list.
    if (dueTrackers.some(({ hasCost }) => hasCost)) await redrawSpending?.();
    revisit?.show(records);
    for (const control of monthly) control.summarise(records);
  }
  return { due, todos, revisit, month, monthly, refresh };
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

async function workoutLink(date, underTraining) {
  const records = await entriesOfTrackers([WORKOUT.id, PLAN.id, PROGRAM.id]);
  const link = (href, text) => el('a', { className: 'workout-link', href }, text);
  if (unfinishedWorkout(records)) return link(WORKOUT_HASH, 'Continue workout');
  if (!underTraining || date !== localDate()) return null;
  const planned = plansLeftOn(records, date).map(({ value }) => value.name);
  return link(TRAINING_HASH, planned.length ? `Log a workout: ${planned.join(', ')}` : 'Log a workout');
}

function backupReminder(date) {
  const savedAt = localStorage.getItem(LAST_BACKUP_KEY);
  if (date !== localDate() || !isBackupDue(savedAt, date)) return null;
  return el('p', { className: 'backup-reminder' }, el('span', {}, lastBackupText(savedAt)), el('a', { href: BACKUP_HASH }, 'Back up'));
}

function renderHeader(date) {
  const today = localDate();
  dayName.textContent = dayHeading(date, today);
  datePicker.max = today;
  datePicker.value = date;
  nextDay.setAttribute('aria-disabled', String(date >= today));
}

const fillLatestIfShown = async () => {
  if (wideWindow.matches) await fillLatest();
};

function showDay() {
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
      const logged = shown.filter(({ type }) => type in controls);
      const reasons = new Set(reasonChoices(
        await entriesOfTrackers(FEELINGS.flatMap(({ id, detailsId }) => [id, detailsId])), localDate()));
      setPeople(await entriesOfTrackers([PERSON.id]));
      const habits = habitList(await habitRecords(), settings);
      const routines = routineList(await entriesOfTrackers([ROUTINE.id]));
      let redrawSpending;
      const elements = logged.map((tracker) => {
        const build = timedControls[tracker.id] ?? controls[tracker.type];
        let control;
        if (tracker.id === 'weight') control = weightControl(tracker, date, preferenceOf(unitRecords));
        else if (tracker.id === HABITS.id) control = habitControl(tracker, date, habits, routines);
        else control = build(tracker, date, projects);
        if (tracker.detailsId) addDetails(control, tracker, date, reasons, commit);
        if (tracker.namesId) addNames(control, tracker, date, commit);
        if (NOTED.includes(tracker.id)) addDayDetails(control, tracker, date, commit);
        control.show(ownEntries(entries, tracker));
        if (tracker.id === 'spending') {
          redrawSpending = async () => control.show(ownEntries(await entriesOn(date), tracker));
        }
        return control.element;
      });
      const training = logged.findIndex(({ id }) => id === 'training');
      const link = await workoutLink(date, training >= 0);
      if (link && training >= 0) elements[training].querySelector('.options').before(link);
      elements.push(foldedDayTag(date, entries));
      if (!shown.length) {
        elements.unshift(el('p', { className: 'empty' }, 'All trackers are off. ', el('a', { href: TRACKERS_HASH }, 'Choose trackers')));
      }
      const view = summaries(date, shown, redrawSpending);
      const reminder = backupReminder(date);
      if (reminder) elements.unshift(reminder);
      if (view.revisit) elements.unshift(view.revisit.element);
      if (view.todos) elements.unshift(view.todos.element);
      if (view.due) elements.unshift(view.due.element);
      if (link && training < 0) elements.unshift(link);
      if (view.monthly.length) {
        const monthEntries = await entriesOn(view.month);
        for (const control of view.monthly) control.show(ownEntries(monthEntries, control.tracker));
        elements.push(el('h2', {}, monthName(view.month)), ...view.monthly.map(({ element }) => element));
      }
      refreshSummaries = async () => {
        await view.refresh();
        await fillLatestIfShown();
      };
      await refreshSummaries();
      renderHeader(date);
      host.replaceChildren(...elements);
    } catch (error) {
      refreshSummaries = async () => {};
      renderHeader(date);
      host.replaceChildren();
      throw error;
    }
  }, LOAD_FAILED);
}

function goToDay(date) {
  const today = localDate();
  const target = date > today ? today : date;
  state.followsToday = target === today;
  if (target === state.date) return renderHeader(target);
  state.date = target;
  say('');
  showDay();
}

async function changeSetting(id, change) {
  const settings = await getSettings();
  await putSetting({ ...settings.get(id), id, ...change });
}

function trackerRow(tracker, settings) {
  const name = el('span', {}, tracker.label);
  const toggle = el('input', { type: 'checkbox', role: 'switch', checked: isOn(tracker, settings) });
  toggle.onchange = () => {
    const on = toggle.checked;
    enqueue(async () => {
      try {
        await changeSetting(tracker.id, { on });
        say('');
      } catch (error) {
        toggle.checked = !on;
        throw error;
      }
    }, SETTING_FAILED);
  };
  const row = el('li', {}, el('label', { className: 'switch-row' }, name, toggle));
  if (tracker.id === HABITS.id || DUE_PAGE_IDS.includes(tracker.id)) {
    row.append(el('a', { href: `#/tracker/${tracker.id === HABITS.id ? 'habits' : tracker.id}` }, `${tracker.label} page`));
  }
  return row;
}

function showTrackers() {
  return enqueue(async () => {
    const settings = await getSettings();
    const domains = Map.groupBy(TRACKERS, (tracker) => tracker.domain);
    byId('tracker-list').replaceChildren(...[...domains].map(([domain, trackers]) =>
      el('section', {}, el('h2', {}, domain), el('ul', {}, ...trackers.map((tracker) => trackerRow(tracker, settings))))));
  }, LOAD_FAILED);
}

function showLastBackup() {
  byId('last-backup').textContent = lastBackupText(localStorage.getItem(LAST_BACKUP_KEY));
}

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

function revealNewPasswords() {
  for (const input of [newPassword, repeatPassword]) input.type = showPasswords.checked ? 'text' : 'password';
}

function clearNewPasswords() {
  saveForm.reset();
  revealNewPasswords();
}

function passwordProblem(password, repeated) {
  if (!password && !repeated) return '';
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (password !== repeated) return "The passwords don't match.";
  return canProtect() ? '' : NEEDS_SECURE_CONNECTION;
}

let savingBackup = false;

async function saveBackup(event) {
  event.preventDefault();
  if (savingBackup) return;
  const password = newPassword.value;
  const problem = passwordProblem(password, repeatPassword.value);
  if (problem) return say(problem);
  savingBackup = true;
  say(password ? 'Protecting the file…' : '');
  try {
    const now = new Date();
    let text;
    await enqueue(async () => {
      text = JSON.stringify(buildBackup(await readEverything(), now));
    }, EXPORT_FAILED);
    if (text === undefined) return;
    // Outside the queue: deriving the key is slow and must not hold up saving readings.
    if (password) text = JSON.stringify(await protect(text, password));
    download(backupFileName(now, Boolean(password)), text);
    localStorage.setItem(LAST_BACKUP_KEY, now.toISOString());
    showLastBackup();
    clearNewPasswords();
    say(password ? 'Protected backup file sent to your downloads.' : 'Backup file sent to your downloads.');
  } catch (error) {
    console.error(error);
    say(EXPORT_FAILED);
  } finally {
    savingBackup = false;
  }
}

const mergeBackup = (text) => enqueue(async () => {
  const backup = parseBackup(text);
  if (backup.error) return say(backup.error);
  say(restoreSummary(await mergeRecords(backup, shouldRestore)));
}, RESTORE_FAILED);

let pendingRestore = null;

function dropPendingRestore() {
  pendingRestore = null;
  unlockForm.reset();
  unlockForm.hidden = true;
}

function closeUnlockForm() {
  dropPendingRestore();
  byId('choose-restore').focus();
}

async function restore(file) {
  say('');
  dropPendingRestore();
  try {
    const text = await file.text();
    const parsed = readJson(text);
    if (!isProtected(parsed)) return mergeBackup(text);
    if (!canProtect()) return say(NEEDS_SECURE_CONNECTION);
    if (location.hash !== BACKUP_HASH) return;
    pendingRestore = { file: parsed, opening: false };
    unlockForm.hidden = false;
    filePassword.focus();
  } catch (error) {
    console.error(error);
    say(RESTORE_FAILED);
  }
}

async function unlock(event) {
  event.preventDefault();
  const pending = pendingRestore;
  if (!pending || pending.opening) return;
  pending.opening = true;
  say('Opening the file…');
  try {
    const { text, error } = await unprotect(pending.file, filePassword.value);
    // Cancelled, replaced or left while the key was being derived.
    if (pending !== pendingRestore) return;
    if (error === WRONG_PASSWORD) {
      say(error);
      filePassword.focus();
      filePassword.select();
      return;
    }
    closeUnlockForm();
    if (error) return say(error);
    say('');
    mergeBackup(text);
  } catch (error) {
    console.error(error);
    if (pending === pendingRestore) say(RESTORE_FAILED);
  } finally {
    pending.opening = false;
  }
}

const pages = {
  [TRACKERS_HASH]: { id: 'trackers', show: showTrackers },
  [BACKUP_HASH]: { id: 'backup', show: showLastBackup },
  [CALENDAR_HASH]: { id: 'calendar', show: showCalendarPage },
  [DECISIONS_HASH]: { id: 'decisions', show: showDecisionsPage },
  [CHARTS_HASH]: { id: 'charts', show: showChartsPage },
  [CONDITIONS_HASH]: { id: 'conditions', show: showConditionsPage },
  [FINDINGS_HASH]: { id: 'findings', show: showDaysCompared },
  [SINCE_HASH]: { id: 'findings', show: showSinceDate },
  [NOTES_HASH]: { id: 'notes', show: showNotesPage },
  [TODOS_HASH]: { id: 'notes', show: showNotesPage },
  [KEPT_HASH]: { id: 'notes', show: showNotesPage },
  [WORKOUT_HASH]: { id: 'workout', show: showWorkoutPage },
};

function route() {
  const page = pages[location.hash] ?? trackerPageFor(location.hash);
  clearNewPasswords();
  dropPendingRestore();
  const current = page?.nav ?? page?.id ?? 'daily';
  byId('daily').hidden = Boolean(page);
  bar.classList.toggle('off-on-phone', PAGES_WITHOUT_PHONE_BAR.includes(current));
  moreMenu.togglePopover(false);
  for (const item of bar.children) {
    if (item.dataset.pages.split(' ').includes(current)) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
  for (const { id } of [...Object.values(pages), { id: 'tracker' }]) byId(id).hidden = id !== page?.id;
  say('');
  window.scrollTo(0, 0);
  return (page?.show ?? showDay)();
}

function showRoutedPage() {
  route();
  document.querySelector('main:not([hidden]) h1').focus({ preventScroll: true });
}

byId('choose-day').onclick = () => datePicker.showPicker();
// A tap on the page already shown raises no hashchange, which would leave the menu open.
moreMenu.onclick = () => {
  // Not returned: a false result would cancel the tapped link.
  moreMenu.togglePopover(false);
};
// From an empty hash, "#/" would add a history entry that shows the same page.
bar.querySelector('[data-pages="daily"]').onclick = (event) => {
  if (!location.hash) event.preventDefault();
};
byId('previous-day').onclick = () => goToDay(shiftDay(state.date, -1));
nextDay.onclick = () => goToDay(shiftDay(state.date, 1));
datePicker.onchange = () => {
  // Typing a year by hand passes through values such as 0002; wait for a plausible one.
  if (datePicker.value >= datePicker.min) goToDay(datePicker.value);
};
for (const link of document.querySelectorAll('.back')) {
  link.onclick = (event) => {
    event.preventDefault();
    // The session's Back always leads to Training, wherever it was opened from.
    if (history.state?.fromApp && !('fixed' in link.dataset)) return history.back();
    // Replaced rather than added, so the page left behind cannot come back through the next Back.
    replaceHash(link.getAttribute('href'));
  };
}
saveForm.onsubmit = saveBackup;
showPasswords.onchange = revealNewPasswords;
unlockForm.onsubmit = unlock;
byId('cancel-restore').onclick = () => {
  say('');
  closeUnlockForm();
};
byId('choose-restore').onclick = () => restoreFile.click();
restoreFile.onchange = () => {
  const [file] = restoreFile.files;
  // Cleared so that choosing the same file again still raises a change.
  restoreFile.value = '';
  if (file) restore(file);
};

// Each history entry records whether the app led to it, so Back never leaves the app.
const markEntry = (fromApp) => {
  if (!history.state) history.replaceState({ fromApp }, '');
};
markEntry(false);

window.addEventListener('hashchange', () => {
  markEntry(true);
  showRoutedPage();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (state.followsToday) goToDay(localDate());
  else renderHeader(state.date);
});

// Left open past midnight, the screen would keep logging to yesterday. A half-typed reading is left to finish first.
setInterval(() => {
  const typing = document.activeElement?.matches('#readings input, #readings select');
  if (state.followsToday && state.date !== localDate() && !typing) goToDay(localDate());
}, DAY_CHECK_MS);

wideWindow.onchange = () => enqueue(fillLatestIfShown, LOAD_FAILED);

onUpgradeBlocked((blocked) => say(blocked ? UPGRADE_BLOCKED : ''));
navigator.storage?.persist?.().catch(console.error);
// While developing on localhost a cached copy would hide edits.
if (location.hostname !== 'localhost') navigator.serviceWorker?.register('sw.js').catch(console.error);
renderHeader(state.date);
useStepControls(routineControl);
startCapture();
route();
