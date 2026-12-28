import { localDate, dayLabel } from './trackers.js';
import { WEEKDAYS, weekOrder } from './workout.js';
import {
  HABITS, HABIT_NAME_LIMIT, habitList, habitDays, doneOn, dayHabits, fourWeeks,
} from './habits.js';
import { habitNotes, saveDayDetails } from './daypanel.js';
import { habitRecords, saveHabit, putHabitAway, removeHabit, tapHabit } from './habitactions.js';
import { JOURNAL } from './journal.js';
import { ROUTINE_SOURCES, routineList, routineDays, runHash } from './routines.js';
import { routinesView, runView, editView } from './routinepage.js';
import {
  el, button, say, note, factList, reconcile, twoStep, isOn, isRepeatTap, nameForm, guarded,
} from './ui.js';
import { getSettings, entriesOfTrackers } from './store.js';
import { saveChange } from './fastingpage.js';

const PAGE_HASH = '#/tracker/habits';
const MARK = '●';

const days = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;

// Buttons are rebuilt only when the habits offered change, so a tap keeps its focus.
export function habitTaps(onTap, { addLink = true } = {}) {
  const options = el('div', { className: 'options', role: 'group', 'aria-label': 'Habits' });
  const empty = el('p', { className: 'empty' }, 'No habits yet.',
    ...(addLink ? [' ', el('a', { href: PAGE_HASH }, 'Add a habit')] : []));
  let offered;
  return {
    element: el('div', { className: 'habit-taps' }, options, empty),
    show(habits, done) {
      const signature = JSON.stringify(habits.map(({ id, name }) => [id, name]));
      if (signature !== offered) {
        offered = signature;
        options.replaceChildren(...habits.map(({ id, name }) => button(name, () => onTap(id), { value: id })));
      }
      for (const node of options.children) node.setAttribute('aria-pressed', String(done.has(node.value)));
      options.hidden = !habits.length;
      empty.hidden = habits.length > 0;
    },
  };
}

const tapsBlock = (taps) => el('div', { className: 'tracker' }, taps.element);

async function load() {
  const settings = await getSettings();
  const records = await habitRecords();
  return {
    on: isOn(HABITS, settings) ? [HABITS.id] : [],
    habits: habitList(records, settings),
    records,
    routineRecords: await entriesOfTrackers(ROUTINE_SOURCES),
    journalRecords: await entriesOfTrackers([JOURNAL.id]),
    settings,
  };
}

function weeksBlock({ name, id }, records, today) {
  const done = habitDays(records, id, today);
  const dates = fourWeeks(today);
  const count = dates.filter((date) => done.has(date)).length;
  return el('section', {},
    el('p', { className: 'person-name' }, `${name}: ${days(count)} in the past 4 weeks`),
    el('div', { className: 'calendar weeks', 'aria-hidden': 'true' },
      ...weekOrder().map((day) => el('span', { className: 'weekday' }, WEEKDAYS[day])),
      ...dates.map((date) => el('span', { className: date > today ? 'later' : '' },
        el('span', {}, String(Number(date.slice(8)))),
        el('span', { className: 'day-mark' }, done.has(date) ? MARK : '')))));
}

function habitRow(habit, refresh) {
  const { id, name, away } = habit;
  const element = el('li', {});
  const toggleAway = () => {
    if (!isRepeatTap('put away habit')) saveChange(() => putHabitAway(id, !away), refresh);
  };
  const showName = () => {
    const rename = !away && button('Rename', showForm, { 'aria-label': `Rename ${name}` });
    const move = away ? 'Bring back' : 'Put away';
    element.replaceChildren(el('span', { className: 'item-name' }, name), el('div', { className: 'actions' },
      ...(rename ? [rename] : []),
      button(move, toggleAway, { 'aria-label': `${move}: ${name}` }),
      twoStep({
        action: `remove habit ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove',
        question: `Remove ${name} and all its days?`, 'aria-label': `Remove ${name}`,
        run: () => saveChange(() => removeHabit(id), refresh),
      })));
    return rename;
  };
  function showForm() {
    const close = () => {
      say('');
      showName().focus();
    };
    const form = nameForm({
      limit: HABIT_NAME_LIMIT,
      value: name,
      buttons: [
        el('button', { type: 'submit', 'aria-label': `Save ${name}` }, 'Save'),
        button('Cancel', close, { 'aria-label': `Cancel renaming ${name}` }),
      ],
    }, async (next) => {
      // A save that changes nothing shown leaves the row in place, so the form has to close itself.
      if (await saveChange(() => saveHabit({ id, name: next }), refresh) && form.isConnected) close();
    });
    element.replaceChildren(form);
    form.querySelector('input').focus();
  }
  showName();
  return element;
}

function overview(refresh) {
  let today = localDate();
  const taps = habitTaps((id) => saveChange(() => tapHabit(id, today), refresh), { addLink: false });
  const weeks = el('div', {});
  const heading = el('h2', { tabIndex: -1 }, 'Manage');
  const list = el('ul', { className: 'due-items' });
  const awayList = el('ul', { className: 'due-items' });
  const away = el('details', {}, el('summary', {}, 'Put away'), awayList);
  const add = nameForm({
    limit: HABIT_NAME_LIMIT,
    buttons: [el('button', { type: 'submit', 'aria-label': 'Add habit' }, 'Add')],
  }, async (name, form) => {
    const saved = await saveChange(() => saveHabit({ name }), refresh);
    if (saved && form.querySelector('input').value === name) form.reset();
  });
  const rows = (habits) => habits.map((habit) => ({
    key: habit.id,
    signature: JSON.stringify([habit.name, habit.away]),
    build: () => habitRow(habit, refresh),
  }));

  return {
    element: el('div', {},
      el('h2', {}, 'Today'), tapsBlock(taps), weeks,
      heading, el('details', {}, el('summary', {}, 'Add a habit'), add), list, away),
    show({ habits, records }) {
      today = localDate();
      const done = doneOn(records, today);
      const current = habits.filter((habit) => !habit.away);
      const closed = habits.filter((habit) => habit.away);
      taps.show(dayHabits(habits, done), done);
      weeks.replaceChildren(...(current.length
        ? [el('h2', {}, 'Past 4 weeks'), ...current.map((habit) => weeksBlock(habit, records, today))]
        : []));
      away.hidden = !closed.length;
      reconcile(list, rows(current), heading);
      reconcile(awayList, rows(closed), heading);
    },
  };
}

function historyView(refresh, monthCalendar) {
  const marked = new Map();
  let data;
  let shown;
  let calendar;
  const title = el('h2', {});
  const taps = habitTaps((id) => {
    const date = shown;
    saveChange(() => tapHabit(id, date), refresh);
  });
  const routines = el('div', {});
  const notesHost = el('div', {});
  let notes;
  let notesDate;
  const day = el('div', {}, title, tapsBlock(taps), notesHost, routines);
  const element = el('div', {});

  function showDay(date) {
    shown = date;
    day.hidden = !date;
    if (!date) return;
    title.textContent = dayLabel(date, localDate());
    const done = doneOn(data.records, date);
    taps.show(data.habits, done);
    if (date !== notesDate) {
      notesDate = date;
      notes = habitNotes(date, (of, patch) => saveChange(() => saveDayDetails(of, date, patch), refresh));
      notesHost.replaceChildren(notes.element);
    }
    notes.show(data.habits.filter(({ id }) => done.has(id)), data.records);
    const today = localDate();
    routines.replaceChildren(
      ...(routineDays(data.routineRecords, today).get(date) ?? []).flatMap(({ name, texts }) => [
        el('h3', { className: 'person-name' }, name),
        el('ul', { className: 'due-items' }, ...texts.map((text) => el('li', {}, text))),
      ]),
      ...routineList(data.routineRecords).map(({ id, name }) =>
        el('a', { className: 'workout-link routine-link', href: runHash(id, date, today) }, `Open ${name}`)));
  }

  const namesOn = (date) => {
    const done = doneOn(data.records, date);
    const routineNames = (routineDays(data.routineRecords, localDate()).get(date) ?? []).map(({ name }) => name);
    return [...data.habits.filter(({ id }) => done.has(id)).map(({ name }) => name), ...routineNames].join(', ');
  };

  return {
    element,
    show(next) {
      data = next;
      const today = localDate();
      marked.clear();
      for (const { id } of data.habits) for (const date of habitDays(data.records, id, today).keys()) marked.set(date, true);
      for (const date of routineDays(data.routineRecords, today).keys()) marked.set(date, true);
      if (calendar) return calendar.redraw();
      calendar = monthCalendar(HABITS, marked, today, namesOn, showDay);
      element.append(...calendar, day);
    },
  };
}

function patternsView(dateFacts) {
  const element = el('div', {});
  return {
    element,
    show({ habits, records }) {
      const today = localDate();
      const current = habits.filter((habit) => !habit.away);
      element.replaceChildren(...(current.length ? current.flatMap(({ id, name }) => [
        el('h2', { className: 'person-name' }, name),
        factList(dateFacts(HABITS, habitDays(records, id, today), today)),
      ]) : [note('No habits yet.')]));
    },
  };
}

const onlyWhenOn = (view) => guarded(view, 'Habits is off. ');

export const habitPages = ({ monthCalendar, dateFacts }) => ({
  load,
  pages: [
    { path: '', label: 'Overview', view: (refresh) => onlyWhenOn(overview(refresh)) },
    { path: 'routines', label: 'Routines', view: (refresh) => onlyWhenOn(routinesView(refresh)) },
    { path: 'history', label: 'History', view: (refresh) => onlyWhenOn(historyView(refresh, monthCalendar)) },
    { path: 'patterns', label: 'Patterns', view: () => onlyWhenOn(patternsView(dateFacts)) },
    { path: 'routine', backPath: 'routines', itemView: (item, refresh) => onlyWhenOn(runView(item, refresh)) },
    { path: 'edit', backPath: 'routines', itemView: (id, refresh) => onlyWhenOn(editView(id, refresh)) },
  ],
});
