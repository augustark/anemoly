import { localDate, dayLabel, nearLabel, shiftDay } from './trackers.js';
import { monthStart, addMonths } from './due.js';
import { startOfWeek, weekOrder, WEEKDAYS } from './workout.js';
import {
  HABITS, HABIT_NAME_LIMIT, SKIP_REASON_LIMIT, FIRST_HABIT_ID, DAY_PARTS, ANY_TIME, EVERY_DAY, habitList, habitDays,
  doneOn, skipsOn, skippedDays, plannedOn, byDayPart, watchId, fourWeeks as fourWeekDates,
} from './habits.js';
import { DAY_NOTE_LIMIT, detailsOn } from './daydetails.js';
import { saveDayDetails } from './daypanel.js';
import { habitRecords, saveHabit, putHabitAway, removeHabit, tapHabit, skipHabit } from './habitactions.js';
import { JOURNAL } from './journal.js';
import { ROUTINE_SOURCES, routineList, routinesOn, routineDays, runHash } from './routines.js';
import { routinesView, runView, editView, routineRows } from './routinepage.js';
import { SLEEP_TIMES } from './sleep.js';
import {
  el, button, field, note, factList, isOn, isRepeatTap, guarded, saveChange, saveWithUndo, setPageAdd, replaceHash, redrawPage,
} from './ui.js';
import { openSheet } from './sheet.js';
import { dayPicker, textInput } from './planspage.js';
import { daysText, choiceSwitch, moreButton } from './habitparts.js';
import {
  section, small, historyByWeek, weeklyCycle, weekdayName, findingsSection, comparedWithSleep,
} from './trackerparts.js';
import { getSettings, entriesOfTrackers, entriesOn } from './store.js';

const PAGE_HASH = '#/tracker/habits';
const WEEKS_SHOWN = 4;
const FEWEST_DAYS_FOR_USUAL = 7;
const MOST_DAYS_NAMED = 2;
const NOT_ENOUGH = 'Not enough days yet';
const GRID_WORDS = 'Filled: done. Line: not that day. Blank: not planned.';

const habitHash = (id) => `${PAGE_HASH}/habit/${id}`;
const habitEditHash = (id) => `${PAGE_HASH}/habit-edit/${id}`;
const dayHash = (date) => `${PAGE_HASH}/day/${date}`;
const go = (hash) => { location.hash = hash; };
const days = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;
const offersAdd = () => setPageAdd('Add a habit', () => go(habitEditHash('new')));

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

async function load() {
  const settings = await getSettings();
  const records = await habitRecords();
  const today = localDate();
  return {
    on: isOn(HABITS, settings) ? [HABITS.id] : [],
    habits: habitList(records, settings),
    records,
    dayEntries: await entriesOn(today),
    routineRecords: await entriesOfTrackers(ROUTINE_SOURCES),
    journalRecords: await entriesOfTrackers([JOURNAL.id]),
    sleepRecords: await entriesOfTrackers(['sleep', SLEEP_TIMES.id]),
    settings,
  };
}

const current = (habits) => habits.filter(({ away }) => !away).sort(byDayPart);

// Rebuilds in place, keeping open folds and the focused control.
function redraw(element, nodes) {
  const key = element.contains(document.activeElement) && document.activeElement.dataset.key;
  const opened = new Set([...element.querySelectorAll('details[open]')].map(({ dataset }) => dataset.fold));
  element.replaceChildren(...nodes);
  for (const fold of element.querySelectorAll('details')) fold.open = opened.has(fold.dataset.fold);
  if (key) element.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

const view = (render) => (refresh) => {
  const element = el('div', {});
  return { element, show: (data) => redraw(element, render(data, refresh, localDate())) };
};

const fold = (title, ...children) => {
  const node = el('details', {}, el('summary', {}, title), ...children);
  node.dataset.fold = title;
  return node;
};

function doneButton(habit, date, isDone, refresh) {
  const node = button('Done', () => {
    if (!isRepeatTap(`habit ${habit.id}`)) saveChange(() => tapHabit(habit.id, date), refresh);
  }, { 'aria-label': `Done: ${habit.name}`, 'aria-pressed': String(isDone) });
  node.dataset.key = `done-${habit.id}`;
  return node;
}

const skipText = (why, date, today) => `${date === today ? 'Not today' : 'Not that day'}${why ? `: ${why}` : ''}`;

function remarkOn(data, habit, date, today) {
  const why = skipsOn(data.records, date).get(habit.id);
  if (why !== undefined) return skipText(why, date, today);
  return detailsOn(data.records, date, habit.id)?.note ?? '';
}

const habitRow = (habit, lines, ...controls) => el('li', {},
  el('div', { className: 'what' },
    el('a', { className: 'open-row', href: habitHash(habit.id) }, habit.name),
    ...lines.filter(Boolean).map((line) => el('span', { className: 'detail' }, line))),
  el('span', { className: 'row-actions' }, ...controls));

const rows = (items) => el('ul', { className: 'entry-rows' }, ...items);

function wordsSheet({ title, about, label, value = '', remark, save }) {
  const input = textInput({ maxLength: Math.min(SKIP_REASON_LIMIT, DAY_NOTE_LIMIT), value });
  const dialog = openSheet({
    title,
    content: [el('p', { className: 'muted' }, about), field(label, input), ...(remark ? [small(remark)] : [])],
    actions: [button('Save', () => {
      dialog.close();
      save(input.value);
    }, { className: 'main' }), button('Close', () => dialog.close())],
  });
  input.focus();
}

function askSkip(data, habit, date, refresh) {
  const today = localDate();
  const title = date === today ? 'Not today' : 'Not that day';
  wordsSheet({
    title,
    about: `${habit.name}, ${dayLabel(date, today)}`,
    label: 'Why (optional)',
    remark: 'Findings leave this day out for this habit.',
    save: (why) => saveWithUndo(`${habit.name}: ${title.toLowerCase()}.`, () => skipHabit(habit.id, date, why), habitRecords, refresh),
  });
}

const takeBackSkip = (habit, date, refresh) =>
  saveWithUndo('Taken back.', () => skipHabit(habit.id, date, null), habitRecords, refresh);

function askNote(data, habit, date, refresh) {
  wordsSheet({
    title: 'Note',
    about: `${habit.name}, ${dayLabel(date, localDate())}`,
    label: 'Note',
    value: detailsOn(data.records, date, habit.id)?.note,
    save: (text) => saveChange(() => saveDayDetails(habit.id, date, { note: text }), refresh),
  });
}

const noteWord = (data, habit, date) => (detailsOn(data.records, date, habit.id)?.note ? 'Change the note' : 'Add a note');

// ---------------------------------------------------------------- Overview

function weekGrid(data, habits, today) {
  const first = startOfWeek(today);
  const week = Array.from({ length: 7 }, (_, index) => shiftDay(first, index));
  const done = new Map(habits.map(({ id }) => [id, habitDays(data.records, id, today)]));
  const stateOf = (habit, date) => {
    if (done.get(habit.id).has(date)) return 'yes';
    if (skippedDays(data.records, habit.id).has(date)) return 'skip';
    return plannedOn(habit, date) ? '' : 'off';
  };
  const count = habits.reduce((total, habit) => total + week.filter((date) => stateOf(habit, date) === 'yes').length, 0);
  return el('div', { className: 'day-grid habit-grid', role: 'img', 'aria-label': `Each habit this week, ${count} ticks` },
    el('span', {}), ...weekOrder().map((day) => el('b', {}, WEEKDAYS[day][0])),
    ...habits.flatMap((habit) => [el('span', {}, habit.name),
      ...week.map((date) => el('i', { className: date > today ? (plannedOn(habit, date) ? '' : 'off') : stateOf(habit, date) }))]));
}

const overview = view((data, refresh, today) => {
  offersAdd();
  const done = doneOn(data.records, today);
  const skips = skipsOn(data.records, today);
  const active = current(data.habits);
  const shown = active.filter((habit) => plannedOn(habit, today) || done.has(habit.id) || skips.has(habit.id));
  const others = active.filter((habit) => !shown.includes(habit));
  const away = data.habits.filter((habit) => habit.away);
  const routines = routinesOn(routineList(data.routineRecords), today);
  if (!data.habits.length && !routines.length) return [note('No habits yet. The + button adds one.')];
  return [
    section('Today', shown.length ? rows(shown.map((habit) => habitRow(habit,
      [[habit.part ?? ANY_TIME, skips.has(habit.id) && skipText(skips.get(habit.id), today, today)].filter(Boolean).join(', '),
        !skips.has(habit.id) && remarkOn(data, habit, today, today)],
      doneButton(habit, today, done.has(habit.id), refresh)))) : note('Nothing planned today.')),
    ...(others.length ? [fold('Not planned today', rows(others.map((habit) => habitRow(habit, [daysText(habit.days ?? EVERY_DAY)],
      doneButton(habit, today, done.has(habit.id), refresh)))))] : []),
    ...(routines.length ? [section('Routines', routineRows(routines, data, today))] : []),
    ...(active.length ? [section('This week', weekGrid(data, active, today), small(GRID_WORDS))] : []),
    ...(away.length ? [fold('Put away', rows(away.map((habit) => habitRow(habit, ['Its days are kept'],
      button('Bring back', () => saveChange(() => putHabitAway(habit.id, false), refresh), { 'aria-label': `Bring back: ${habit.name}` })))))] : []),
  ];
});

// ---------------------------------------------------------------- One habit

function byWeekday(done) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const date of done) counts[(new Date(`${date}T12:00`).getDay() + 6) % 7] += 1;
  return counts;
}

const recentDone = (data, id, today) => {
  const from = fourWeekDates(today)[0];
  return [...habitDays(data.records, id, today).keys()].filter((date) => date >= from);
};

function mostOftenOn(done) {
  const counts = byWeekday(done);
  const most = counts.flatMap((count, day) => (count === Math.max(...counts) ? [`${weekdayName(day)}s`] : []));
  return most.length > MOST_DAYS_NAMED ? 'About the same on most days' : `Most often on ${most.join(' and ')}`;
}

const usualDays = (recent) => (recent.length < FEWEST_DAYS_FOR_USUAL
  ? NOT_ENOUGH : `${days(Math.round(recent.length / WEEKS_SHOWN))} a week`);

function habitGrid(data, habit, today) {
  const done = habitDays(data.records, habit.id, today);
  const skipped = skippedDays(data.records, habit.id);
  const dates = fourWeekDates(today);
  const count = dates.filter((date) => done.has(date)).length;
  return el('div', { className: 'day-grid', role: 'img', 'aria-label': `${habit.name}: done on ${count} of the last ${dates.length} days` },
    el('span', {}), ...weekOrder().map((day) => el('b', {}, WEEKDAYS[day][0])),
    ...dates.flatMap((date, index) => [
      ...(index % 7 ? [] : [el('span', {}, `${Number(date.slice(8))}/${Number(date.slice(5, 7))}`)]),
      el('i', { className: done.has(date) ? 'yes' : skipped.has(date) ? 'skip' : date <= today && !plannedOn(habit, date) ? 'off' : '' }),
    ]));
}

function habitView(id, refresh) {
  return view((data) => {
    const today = localDate();
    const habit = data.habits.find((candidate) => candidate.id === id);
    if (!habit) {
      replaceHash(PAGE_HASH);
      return [];
    }
    offersAdd();
    document.getElementById('tracker-title').textContent = habit.name;
    const done = habitDays(data.records, id, today);
    const recent = recentDone(data, id, today);
    const skips = skipsOn(data.records, today);
    const isSkipped = skips.has(id);
    const isDone = done.has(today);
    const thisMonth = monthStart(today);
    const inMonth = (month) => days([...done.keys()].filter((date) => monthStart(date) === month).length);
    const last = [...done.keys()].sort().at(-1);
    const written = [...new Set(data.records
      .filter((record) => !record.deleted && (record.value?.habit === id || record.value?.of === id))
      .map(({ date }) => date))].sort().reverse()
      .filter((date) => remarkOn(data, habit, date, today));
    const skip = button('Not today', () => (isSkipped ? takeBackSkip(habit, today, refresh) : askSkip(data, habit, today, refresh)),
      { 'aria-pressed': String(isSkipped) });
    skip.dataset.key = 'skip';
    const groups = () => [
      [{ name: 'Edit', run: () => go(habitEditHash(id)) },
        { name: habit.away ? 'Bring back' : 'Put away', run: () => saveChange(() => putHabitAway(id, !habit.away), refresh) }],
      [{
        name: 'Remove',
        isDanger: true,
        run: async () => {
          // The first habit needs a record of its own, or Undo would have nothing to bring back.
          if (id === FIRST_HABIT_ID) await saveHabit({ id, name: habit.name });
          await saveWithUndo(`${habit.name} and its days removed.`, () => removeHabit(id), habitRecords, redrawPage);
        },
      }],
    ];
    return [
      el('div', { className: 'page-more' }, el('p', { className: 'muted' },
        habit.away ? 'Put away' : `${habit.part ?? ANY_TIME}, ${daysText(habit.days ?? EVERY_DAY)}`), moreButton(habit.name, groups)),
      ...(habit.away
        ? [button('Bring back', () => saveChange(() => putHabitAway(id, false), refresh))]
        : [section('Today', el('div', { className: 'actions' }, doneButton(habit, today, isDone, refresh), skip,
          ...(isDone ? [button(noteWord(data, habit, today), () => askNote(data, habit, today, refresh))] : [])),
        ...(remarkOn(data, habit, today, today) ? [small(remarkOn(data, habit, today, today))] : []))]),
      section('Last 4 weeks', habitGrid(data, habit, today), small(GRID_WORDS),
        el('a', { className: 'workout-link', href: `${PAGE_HASH}/history` }, 'Change an earlier day')),
      section('What is usual', factList([
        ['Usually', usualDays(recent)],
        ...(recent.length < FEWEST_DAYS_FOR_USUAL ? [] : [['Weekdays', mostOftenOn(recent)]]),
        ['This month', inMonth(thisMonth)],
        ['Last month', inMonth(addMonths(thisMonth, -1))],
        ['Last done', last ? dayLabel(last, today) : 'Not yet'],
      ])),
      ...(written.length ? [section('Notes', rows(written.map((date) => el('li', {},
        el('div', { className: 'what' }, el('a', { className: 'open-row', href: dayHash(date) }, dayLabel(date, today)),
          el('span', { className: 'detail' }, remarkOn(data, habit, date, today)))))))] : []),
    ];
  })(refresh);
}

// Saves as it goes. A new habit is kept once it has a name.
function habitEditView(item, refresh) {
  const element = el('div', {});
  let draft;

  async function persist() {
    if (!draft.name.trim()) return;
    const saved = await saveChange(() => saveHabit(draft), refresh);
    if (!saved || draft.id) return;
    const records = await habitRecords();
    draft.id = habitList(records, await getSettings()).find(({ name }) => name === draft.name.trim())?.id;
  }

  return {
    element,
    show({ habits }) {
      if (draft) return;
      const found = habits.find(({ id }) => id === item);
      if (!found && item !== 'new') return replaceHash(PAGE_HASH);
      draft = found
        ? { id: found.id, name: found.name, part: found.part ?? ANY_TIME, days: found.days ?? EVERY_DAY }
        : { name: '', part: ANY_TIME, days: EVERY_DAY };
      document.getElementById('tracker-title').textContent = found ? 'Edit habit' : 'Add a habit';
      const name = textInput({ maxLength: HABIT_NAME_LIMIT, value: draft.name, placeholder: 'Name', 'aria-label': 'Name' });
      name.onchange = () => { draft.name = name.value; persist(); };
      const picker = dayPicker('Days');
      picker.show(draft.days);
      picker.element.addEventListener('click', ({ target }) => {
        if (!target.closest('button')) return;
        draft.days = picker.read();
        persist();
      });
      element.replaceChildren(
        el('div', { className: 'card' }, field('Name', name)),
        el('div', { className: 'card' }, el('h2', {}, 'Time of day'),
          choiceSwitch('Time of day', DAY_PARTS, draft.part, (part) => { draft.part = part; persist(); })),
        el('div', { className: 'card' }, picker.element,
          small('It only shows on Today on these days. You can still do it on any day.')));
      if (!found) name.focus();
    },
  };
}

// ---------------------------------------------------------------- History and one day

const historyView = view((data, refresh, today) => {
  offersAdd();
  const marks = data.records.filter(({ deleted, date }) => !deleted && date <= today);
  const first = [shiftDay(today, -(7 * WEEKS_SHOWN - 1)), ...marks.map(({ date }) => date)].sort()[0];
  const routineNames = routineDays(data.routineRecords, today);
  const active = current(data.habits);
  const items = [];
  for (let date = today; date >= first; date = shiftDay(date, -1)) {
    const done = doneOn(data.records, date);
    const names = [...data.habits.filter(({ id }) => done.has(id)), ...(routineNames.get(date) ?? [])].map(({ name }) => name);
    const day = date;
    items.push({
      date,
      key: date,
      name: nearLabel(date, today),
      detail: names.join(', ') || 'Nothing logged',
      note: active.map((habit) => {
        const remark = remarkOn(data, habit, day, today);
        return remark && `${habit.name}. ${remark}`;
      }).filter(Boolean).join('\n'),
      value: '',
      onOpen: () => go(dayHash(day)),
    });
  }
  return historyByWeek(items, () => '', today);
});

function dayView(item, refresh) {
  return view((data) => {
    const today = localDate();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item) || item > today) {
      replaceHash(`${PAGE_HASH}/history`);
      return [];
    }
    document.getElementById('tracker-title').textContent = nearLabel(item, today);
    const done = doneOn(data.records, item);
    const skips = skipsOn(data.records, item);
    const row = (habit) => {
      const isSkipped = skips.has(habit.id);
      const groups = () => [[
        isSkipped
          ? { name: 'Take back Not that day', run: () => takeBackSkip(habit, item, refresh) }
          : { name: 'Not that day', run: () => askSkip(data, habit, item, refresh) },
        ...(done.has(habit.id) ? [{ name: noteWord(data, habit, item), run: () => askNote(data, habit, item, refresh) }] : []),
      ]];
      return habitRow(habit, [habit.part ?? ANY_TIME, remarkOn(data, habit, item, today)],
        moreButton(habit.name, groups), doneButton(habit, item, done.has(habit.id), refresh));
    };
    const offered = data.habits.filter((habit) => !habit.away || done.has(habit.id)).sort(byDayPart);
    const planned = offered.filter((habit) => plannedOn(habit, item) || done.has(habit.id) || skips.has(habit.id));
    const others = offered.filter((habit) => !planned.includes(habit));
    const steps = routineDays(data.routineRecords, today).get(item) ?? [];
    const routines = routineList(data.routineRecords);
    return [
      section('Habits', planned.length ? rows(planned.map(row)) : note('Nothing planned that day.')),
      ...(others.length ? [fold('Not planned that day', rows(others.map(row)))] : []),
      ...(steps.length ? [section('Routine steps', factList(steps.map(({ name, texts }) => [name, texts.join(', ')])))] : []),
      ...routines.map(({ id, name }) => el('a', { className: 'workout-link routine-link', href: runHash(id, item, today) }, `Open ${name}`)),
    ];
  })(refresh);
}

// ---------------------------------------------------------------- Patterns

// Kept outside the view, so the chosen habit stays after a save.
let patternOf;

const patternsView = view((data, refresh, today) => {
  offersAdd();
  const active = current(data.habits);
  if (!active.length) return [note('No habits yet.')];
  const recentOf = new Map(active.map(({ id }) => [id, recentDone(data, id, today)]));
  const panel = el('div', {});
  const tabs = active.map((habit) => button(habit.name, () => show(habit)));
  function show(chosen) {
    patternOf = chosen.id;
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(active[index] === chosen)));
    const recent = recentOf.get(chosen.id);
    const values = byWeekday(recent);
    panel.replaceChildren(
      section('Weekly cycle', ...(recent.length < FEWEST_DAYS_FOR_USUAL ? [note(`${NOT_ENOUGH}.`)] : weeklyCycle({
        statement: `${mostOftenOn(recent)}.`,
        values,
        peak: values.indexOf(Math.max(...values)),
        words: String,
        caption: 'Each column: days it was done, over the last 4 weeks.',
      }))),
      findingsSection([watchId(chosen.id)], chosen.name),
      section('Compared with Sleep', ...comparedWithSleep(data.sleepRecords, today, [{
        name: chosen.name, what: `“${chosen.name}” done`, marked: new Set(habitDays(data.records, chosen.id, today).keys()),
      }])));
  }
  show(active.find(({ id }) => id === patternOf) ?? active[0]);
  return [
    section('What is usual', factList(active.map(({ id, name }) => [name, usualDays(recentOf.get(id))]))),
    ...(tabs.length > 1 ? [el('div', { className: 'chips', role: 'group', 'aria-label': 'Habit' }, ...tabs)] : []),
    panel,
  ];
});

const onlyWhenOn = (shown) => guarded(shown, 'Habits is off. ');
const page = (path, label, make) => ({ path, label, view: (refresh) => onlyWhenOn(make(refresh)) });
const itemPage = (path, backPath, make, full) => ({ path, backPath, full, itemView: (item, refresh) => onlyWhenOn(make(item, refresh)) });

export const habitPages = () => ({
  load,
  pages: [
    page('', 'Overview', overview),
    page('routines', 'Routines', routinesView),
    page('history', 'History', historyView),
    page('patterns', 'Patterns', patternsView),
    itemPage('habit', '', habitView),
    itemPage('habit-edit', '', habitEditView, 'plain'),
    itemPage('day', 'history', dayView, 'plain'),
    itemPage('routine', 'routines', runView, 'plain'),
    itemPage('edit', 'routines', editView, 'plain'),
  ],
});
