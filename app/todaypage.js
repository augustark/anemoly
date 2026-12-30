import { TRACKERS, localDate, dateLabel, nearLabel, formatAmount, amountOf, sumMoney } from './trackers.js';
import { DECISION, dueForRevisit } from './decisions.js';
import { NOTE, dailyTodos, shortened, wishesToLookAt } from './notes.js';
import { noteHash } from './notebook.js';
import { HABITS, habitList, doneOn, dayHabits, skipsOn, isTimeFor, byDayPart } from './habits.js';
import { habitRecords, tapHabit } from './habitactions.js';
import { ROUTINE_SOURCES, routineList, routinesOn, runHash, describeStep } from './routines.js';
import { JOURNAL } from './journal.js';
import { PERSON, personList, withText } from './people.js';
import { PLAN, WORKOUT, PROGRAM, WEEKDAYS, plansLeftOn, unfinishedWorkout, weekOrder } from './workout.js';
import { TRAINING_HASH } from './workoutactions.js';
import { EVENT } from './events.js';
import { UNITS, inShownUnit, weightUnit } from './units.js';
import { SLEEP_STARTED_KEY, lengthText } from './sleep.js';
import { FASTING_STARTED_KEY } from './fasting.js';
import { DUE_PAGE_IDS, doneButton, act, undo } from './duepage.js';
import { tapDone } from './noterow.js';
import { timeText } from './pickers.js';
import {
  sleepFacts, weightFacts, spentOn, weekOf, weekMarks, habitState, routineProgress, splitDue, comingEvents, nextPlanned,
  laterTodos, usualBefore,
} from './daily.js';
import { byId, el, button, isOn, note, reconcile, undoToast, saveThenRefresh, wideWindow, withUnits } from './ui.js';
import { weekAhead } from './calendarpage.js';
import { usualBand } from './trackerparts.js';
import { readingsOf } from './facts.js';
import { entriesOfTrackers, entriesOn } from './store.js';

const LATER_TODOS_SHOWN = 5;
const DAYS_AHEAD = 7;
const DUE_KINDS = {
  checkups: 'Checkup', cleaning: 'Cleaning', 'home-maintenance': 'Home maintenance', expirations: 'Expiry',
  'catch-ups': 'Catch-up', 'important-dates': 'Date', bills: 'Bill',
};
const WEEK_ROWS = ['sleep', 'weight', 'training', 'fasting', HABITS.id];
const WEEK_ROW_NAMES = { [HABITS.id]: 'Habits' };
const RUNNING_ROWS = {
  sleep: () => Boolean(localStorage.getItem(SLEEP_STARTED_KEY)),
  fasting: () => Boolean(localStorage.getItem(FASTING_STARTED_KEY)),
  training: (records) => Boolean(unfinishedWorkout(records)),
};
const STATE_WORDS = { 0: 'Nothing', 1: 'Logged', half: 'Some done', running: 'Running' };

const tracker = (id) => TRACKERS.find((candidate) => candidate.id === id);
const dueHash = (id) => {
  if (DUE_PAGE_IDS.includes(id)) return `#/tracker/${id}`;
  return id === 'bills' ? '#/tracker/money/bills' : '#/tracker/people';
};

function block(title, listClass = '') {
  const count = el('span', { className: 'count' });
  const list = el('ul', { className: `today-list ${listClass}` });
  const element = el('section', { hidden: true }, el('div', { className: 'headed' }, el('h2', {}, title), count), list);
  return {
    element,
    count,
    show(rows) {
      reconcile(list, rows.map(({ key, signature, build }) =>
        ({ key, signature: JSON.stringify(signature), build })), byId('today-title'));
      element.hidden = !rows.length;
    },
  };
}

const what = (name, href, detail) => el('span', { className: 'what' },
  href ? el('a', { href }, name) : el('span', {}, name),
  ...(detail ? [el('span', { className: 'detail' }, detail)] : []));

const link = (text, href, name) => el('a', { className: 'button', href, 'aria-label': `${text}: ${name}` }, text);

function tick(name, isDone, onTap) {
  return button('', onTap, { className: 'tick', 'aria-pressed': String(isDone), 'aria-label': `${name}: done` });
}

const line = (key, signature, ...children) => ({ key, signature, build: () => el('li', {}, ...children.filter(Boolean)) });

const fact = (name, href, value, detail, band) =>
  line(name, [value, detail, band], what(name, href, detail), el('strong', { className: 'value' }, ...withUnits(value)),
    band && usualBand(band));

// The usual range before today with the reading on it, and as much room again on both sides.
function bandOf(readings, today, textOf) {
  const usual = usualBefore(readings, today);
  if (!usual) return undefined;
  const { low, high } = usual;
  const now = readings.get(today);
  const room = high - low;
  return { from: Math.min(low, now) - room, to: Math.max(high, now) + room, low, high, now, text: `Usual: ${textOf(low)} to ${textOf(high)}` };
}

function weekTable() {
  const body = el('tbody');
  const head = el('tr');
  const element = el('section', { hidden: true }, el('h2', {}, 'This week'),
    el('table', { className: 'week-table' }, el('thead', {}, head), body),
    el('p', { className: 'hint' }, 'Filled: logged. Half: some habits done. Orange dot: running now.'));
  return {
    element,
    show(rows) {
      head.replaceChildren(el('td'), ...weekOrder().map((day) =>
        el('th', { scope: 'col', abbr: WEEKDAYS[day] }, WEEKDAYS[day][0])));
      body.replaceChildren(...rows.map(({ name, states }) => el('tr', {}, el('th', { scope: 'row' }, name),
        ...states.map((state) => el('td', {}, el('i', { className: `mark-${state}` },
          el('span', { className: 'visually-hidden' }, STATE_WORDS[state])))))));
      element.hidden = !rows.length;
    },
  };
}

// refreshAll also redraws the log, where paying a bill or undoing a cost shows too.
export function todayPanel(settings, refreshAll) {
  const on = (id) => isOn(tracker(id), settings);
  const dueTrackers = TRACKERS.filter((candidate) => candidate.type === 'due' && isOn(candidate, settings));
  const due = block('Due');
  const next = block('Next', 'one-line');
  const lookAgain = block('Look again', 'one-line');
  const readings = block("Today's readings");
  const week = weekTable();
  const later = block('Later to-dos', 'one-line');
  const empty = note('Nothing planned for today.');
  const ahead = el('div', {});
  const sources = [...dueTrackers.map(({ id }) => id), EVENT.id, PERSON.id, NOTE.id, DECISION.id, JOURNAL.id, ...ROUTINE_SOURCES,
    WORKOUT.id, PLAN.id, PROGRAM.id, UNITS.id, 'spending', 'sleep', 'weight', 'training', 'fasting'];

  const todoTick = (record, today) => {
    const { id, value } = record;
    const text = shortened(value.text);
    return tick(text, Boolean(value.doneOn), () => tapDone(id, !value.doneOn, refreshAll));
  };

  function dueDetail(item, today) {
    const parts = [DUE_KINDS[item.tracker.id]];
    const { amount } = item.record.value;
    if (amount != null) parts.push(formatAmount(amount));
    if (item.done) parts.push((item.tracker.doneLabel ?? 'Done').toLowerCase());
    else if (item.date < today) parts.push(`due ${nearLabel(item.date, today).replace('Yesterday', 'yesterday')}`);
    return parts.join(', ');
  }

  function dueAction(item) {
    if (item.undoable) return button('Undo', () => act(undo(item), refreshAll), { 'aria-label': `Undo: ${item.record.value.name}` });
    return !item.done && !item.tracker.yearly && doneButton(item, refreshAll);
  }

  function dueRows(records, today, habits) {
    const items = splitDue(records, dueTrackers, today).now.map((item) => line(item.record.id,
      [item.record.value, item.done, item.undoable, item.date],
      what(item.record.value.name, dueHash(item.tracker.id), dueDetail(item, today)), dueAction(item)));

    const { rows, earlier } = dailyTodos(records, today);
    const todoRows = rows.map((record) => {
      const { value } = record;
      return line(record.id, [value.text, value.doneOn, value.priority], todoTick(record, today),
        what(shortened(value.text), '#/notes/todos', value.priority === 'high' ? 'To-do, high priority' : 'To-do'));
    });
    if (earlier) {
      todoRows.push(line('earlier', earlier, what(`${earlier} to-dos with an earlier date`, '#/notes/todos')));
    }

    const planned = on('training') && !unfinishedWorkout(records) ? plansLeftOn(records, today) : [];
    const workoutRows = planned.map(({ id, value }) =>
      line(id, value.name, what(value.name, TRAINING_HASH, 'Workout'), link('Start', TRAINING_HASH, value.name)));

    const done = doneOn(habits.records, today);
    const hour = new Date().getHours();
    const due = dayHabits(habits.list, done, today, skipsOn(habits.records, today))
      .filter(({ id, part }) => !done.has(id) && isTimeFor(part, hour)).sort(byDayPart);
    const habitRows = on(HABITS.id) ? due.map(({ id, name }) =>
      line(`habit ${id}`, name, what(name, '#/tracker/habits', 'Habit'),
        button('Done', () => tapDueHabit(id, today), { 'aria-label': `Done: ${name}` }))) : [];

    const routineRows = on(HABITS.id) ? routinesOn(routineList(records), today).filter(({ part }) => isTimeFor(part, hour)).flatMap((routine) => {
      const steps = routine.steps.filter((step) => !describeStep(step, habits.list, settings).hidden);
      const progress = routineProgress(steps, {
        date: today, habitsDone: done, dayEntries: habits.dayEntries, routineRecords: records,
        journalRecords: records, routineId: routine.id,
      });
      if (progress.total && progress.done === progress.total) return [];
      const href = runHash(routine.id, today);
      const state = progress.done ? `${progress.done} of ${progress.total}` : routine.cue ?? 'Routine';
      return [line(routine.id, [routine.name, state], what(routine.name, href, state),
        link(progress.done ? 'Continue' : 'Start', href, routine.name))];
    }) : [];

    const revisits = dueForRevisit(records.filter(({ trackerId }) => trackerId === DECISION.id), today);
    // Unanswered revisits must not pile up and push the day's other rows off the screen.
    let revisitRows = revisits.map(({ id, value }) => line(id, [value.decision, value.regret],
      what(value.decision, '#/decisions', `Regret accepted: ${value.regret}`), link('Revisit', '#/decisions', value.decision)));
    if (revisits.length > 1) {
      const text = `${revisits.length} decisions to revisit`;
      revisitRows = [line('folded', text, what(text, '#/decisions'), link('Revisit', '#/decisions', text))];
    }
    return [...items, ...todoRows, ...workoutRows, ...habitRows, ...routineRows, ...revisitRows];
  }

  async function tapDueHabit(id, date) {
    const tap = () => saveThenRefresh(() => tapHabit(id, date), refreshAll,
      "Couldn't save that reading. Try again.", "Couldn't open your readings. Close the app and open it again.");
    if (await tap()) undoToast('Done', tap);
  }

  function nextRows(records, today) {
    const people = personList(records);
    const events = comingEvents(records, today).map(({ record, start, date, time }) => ({
      key: `${record.id} ${start}`,
      at: `${date} ${time}`,
      name: record.value.name,
      kind: ['Event', withText(record.value.people, people)].filter(Boolean).join(', '),
      href: '#/calendar',
      when: date === today && time ? timeText(time) : nearLabel(date, today),
    }));
    const items = splitDue(records, dueTrackers, today).ahead.map(({ record, tracker: of, date }) => ({
      key: record.id, at: `${date} `, name: record.value.name, kind: DUE_KINDS[of.id], href: dueHash(of.id), when: nearLabel(date, today),
    }));
    const planned = on('training') && nextPlanned(records, today);
    const workouts = planned ? planned.plans.map(({ id, value }) => ({
      key: id, at: `${planned.date} `, name: value.name, kind: 'Workout', href: TRAINING_HASH, when: nearLabel(planned.date, today),
    })) : [];
    return [...events, ...items, ...workouts].sort((a, b) => a.at.localeCompare(b.at))
      .map(({ key, name, kind, href, when }) => line(key, [name, kind, when], what(name, href, kind), el('span', {}, when)));
  }

  function readingRows(records, today) {
    const shown = inShownUnit(records);
    const rows = [];
    const sleep = sleepFacts(shown, today);
    if (on('sleep') && sleep.on === today) {
      rows.push(fact('Sleep', '#/tracker/sleep', sleep.value, sleep.detail,
        wideWindow.matches && bandOf(readingsOf(shown, 'sleep', today), today, (hours) => lengthText(Math.round(hours * 60)))));
    }
    const unit = weightUnit(records);
    const weight = weightFacts(shown, today, unit);
    if (on('weight') && weight.on === today) {
      rows.push(fact('Weight', '#/tracker/weight', weight.value, weight.detail,
        wideWindow.matches && bandOf(readingsOf(shown, 'weight', today), today, (own) => `${own.toFixed(1)} ${unit}`)));
    }
    const spent = spentOn(records, today);
    if (on('spending') && spent.length) {
      rows.push(fact('Spending', '#/tracker/money', formatAmount(sumMoney(spent.map(({ value }) => amountOf(value)))),
        `${spent.length} ${spent.length === 1 ? 'item' : 'items'}`));
    }
    return rows;
  }

  function weekRows(records, today, habits) {
    const logged = (id) => {
      const dates = new Set(records.filter((record) => record.trackerId === id && !record.deleted).map(({ date }) => date));
      return (day) => (dates.has(day) ? 1 : 0);
    };
    return WEEK_ROWS.filter((id) => on(id)).map((id) => {
      const states = weekMarks(today, id === HABITS.id
        ? (day) => habitState(habits.list, doneOn(habits.records, day), day, skipsOn(habits.records, day))
        : logged(id));
      if (RUNNING_ROWS[id]?.(records)) states[weekOf(today).indexOf(today)] = 'running';
      return { name: WEEK_ROW_NAMES[id] ?? tracker(id).label, states };
    });
  }

  function laterRows(records, today) {
    const todos = laterTodos(records, today);
    const rows = todos.slice(0, LATER_TODOS_SHOWN).map((record) => line(record.id,
      [record.value.text, record.value.doneOn, record.value.due], todoTick(record, today),
      what(shortened(record.value.text), '#/notes/todos', dateLabel(record.value.due, today))));
    const more = todos.length - rows.length;
    if (more) rows.push(line('more', more, what(`${more} more`, '#/notes/todos')));
    return rows;
  }

  // One wish at a time, so that they never pile up.
  function lookAgainRows(records, today) {
    return wishesToLookAt(records, today).slice(0, 1).map(({ id, date, value }) => line(id, [value.text, date],
      what(shortened(value.text), noteHash(id), `Your wish from ${new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`),
      link('Is it time?', '#/notes/wishlist', shortened(value.text))));
  }

  async function refresh() {
    const records = await entriesOfTrackers(sources);
    const today = localDate();
    const habitData = await habitRecords();
    const habits = { records: habitData, list: habitList(habitData, settings), dayEntries: await entriesOn(today) };
    byId('today-date').textContent = dateLabel(today, today);
    const dueNow = dueRows(records, today, habits);
    due.show(dueNow);
    due.count.textContent = due.element.querySelectorAll('li:not(:has([aria-pressed="true"]))').length || '';
    next.show(nextRows(records, today));
    lookAgain.show(lookAgainRows(records, today));
    readings.show(readingRows(records, today));
    week.show(weekRows(records, today, habits));
    later.show(laterRows(records, today));
    empty.hidden = !due.element.hidden || !next.element.hidden;
    if (wideWindow.matches) await weekAhead(ahead, refreshAll);
  }
  // above: what the log puts first, such as the timers running now.
  function layout(...above) {
    const beside = [readings.element, lookAgain.element, week.element, later.element];
    if (!wideWindow.matches) return [...above, due.element, next.element, lookAgain.element, empty, readings.element, week.element, later.element];
    return [
      el('div', { className: 'main-part' },
        el('div', { className: 'today-cards' }, ...above, due.element, next.element, empty),
        el('section', { className: 'ahead' },
          el('div', { className: 'headed' }, el('h2', {}, `Next ${DAYS_AHEAD} days`), el('a', { className: 'button', href: '#/calendar' }, 'Calendar')), ahead)),
      el('aside', { className: 'side-part', 'aria-label': 'Beside today' }, ...beside),
    ];
  }
  return { layout, refresh };
}
