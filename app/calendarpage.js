import { TRACKERS, DAY_TAG, localDate, shiftDay, dateLabel, dayHeading } from './trackers.js';
import { addMonths, monthStart, monthName } from './due.js';
import { VIEWS, calendarItems, calendarList, calendarOptions, hiddenKinds, describeItem } from './calendar.js';
import { READABLE } from './conditions.js';
import { withHabits } from './habits.js';
import { entriesWithHabits } from './habitactions.js';
import { trackerHash } from './trackerpage.js';
import { el, button, byId, isOn, enqueue, fillMonth, setPageAdd } from './ui.js';
import { doneButton } from './duepage.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { WORKOUT, PLAN, PROGRAM, startOfWeek, columnOf } from './workout.js';
import { DECISION } from './decisions.js';
import { TRAINING_HASH } from './workoutactions.js';
import { EVENT } from './events.js';
import { PERSON, PEOPLE_DETAILS, personList, withText } from './people.js';
import { CATEGORY } from './categories.js';
import { NOTE } from './notes.js';
import { JOURNAL } from './journal.js';
import { icon, iconButton } from './noterow.js';
import { switchOf, filterSheet, filterButton } from './notespage.js';
import { openSheet } from './sheet.js';
import { dateSheet } from './pickers.js';
import { dateHash, addPage, itemPage } from './calendardate.js';
import { dayView, weekView, onSwipe, onHoldRange } from './calendarday.js';

const LOAD_FAILED = "Couldn't open your calendar. Close the app and open it again.";
const HIDDEN_KEY = 'anemoly.calendarHidden';
const OPTIONS_KEY = 'anemoly.calendarOptions';
const LINKS = { training: TRAINING_HASH, [DECISION.id]: '#/decisions', [NOTE.id]: '#/notes/todos' };
const NEXT_DAYS = 7;
const SOON_DAYS = 31;
// ponytail: the list looks one year back and ahead; page further when someone plans beyond that.
const LIST_DAYS = 366;
const MARK_KEYS = [['event', 'Events'], ['due', 'Due'], ['plan', 'Plans'], ['past', 'Past']];

const stored = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};

const state = {
  options: calendarOptions(stored(OPTIONS_KEY)),
  hidden: hiddenKinds(stored(HIDDEN_KEY)),
  only: '',
  person: '',
  day: localDate(),
  lastDay: localDate(),
  showEarlier: false,
  screen: null,
};

const keep = () => {
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(state.options));
  localStorage.setItem(HIDDEN_KEY, JSON.stringify([...state.hidden]));
};

const select = (day, lastDay = day) => Object.assign(state, { day, lastDay });

async function loadData() {
  const settings = await getSettings();
  const trackers = TRACKERS.filter((tracker) => (tracker.type === 'due' || ['people', 'training'].includes(tracker.id)) && isOn(tracker, settings));
  const readable = [...READABLE.filter((tracker) => isOn(tracker, settings)), DAY_TAG];
  const records = await entriesOfTrackers([...trackers.map(({ id }) => id), WORKOUT.id, PLAN.id, PROGRAM.id,
    DECISION.id, EVENT.id, PERSON.id, PEOPLE_DETAILS.id, CATEGORY.id, 'spending', NOTE.id]);
  const hasJournal = isOn(JOURNAL, settings);
  const journal = hasJournal ? await entriesOfTrackers([JOURNAL.id]) : [];
  const history = withHabits(readable.filter(({ id }) => id !== 'people'),
    await entriesWithHabits(readable.map(({ id }) => id)), settings);
  return { settings, trackers, readable, records, journal, hasJournal, history };
}

// Every kind of item the page can show, with the mark it wears.
const kindsOf = ({ trackers, readable }) => {
  const kinds = [
    { kind: EVENT.id, label: 'Events', mark: 'event' },
    ...trackers.filter(({ id }) => id !== 'people').map(({ id, label }) => (id === 'training'
      ? { kind: id, label: 'Workouts', mark: 'plan' } : { kind: id, label, mark: 'due' })),
    { kind: DECISION.id, label: 'Decisions', mark: 'due' },
    { kind: NOTE.id, label: 'To-dos', mark: 'due' },
  ];
  const past = readable.filter(({ id }) => !kinds.some(({ kind }) => kind === id))
    .map(({ id, label }) => ({ kind: id, label, mark: 'past' }));
  return [...kinds, ...past];
};

const isShown = ({ kind, mark }) => !state.hidden.has(kind) && (mark !== 'past' || state.options.history);

function setShown(data, kinds, shown) {
  for (const { kind, mark } of kinds) {
    if (mark === 'past' && shown && !state.options.history) {
      for (const other of kindsOf(data)) if (other.mark === 'past') state.hidden.add(other.kind);
      state.options.history = true;
    }
    if (shown) state.hidden.delete(kind);
    else state.hidden.add(kind);
  }
  keep();
}

function itemsBetween(data, from, to) {
  const { only, person, options } = state;
  const byDate = calendarItems(data.records, {
    trackers: data.trackers, today: localDate(), month: monthStart(from), from, to,
    hidden: state.hidden, only, history: (options.history || only) && data.history,
  });
  if (!person) return byDate;
  return new Map([...byDate].map(([date, items]) => [date, items.filter((item) => describeItem(item).people?.includes(person))])
    .filter(([, items]) => items.length));
}

const hrefOf = (item, date) => {
  if (item.event) return dateHash(item.event.record.id, item.event.start);
  if (item.open && !item.open.record.todo) return dateHash(item.open.record.id, date);
  return trackerHash(item.kind) || LINKS[item.kind];
};

const markOf = (kind) => el('span', { className: `mark ${kind}`, 'aria-hidden': 'true' });

function agenda(ctx, rows, empty) {
  if (!rows.length) return el('p', { className: 'muted' }, empty);
  return el('ul', { className: 'agenda' }, ...rows.map(({ date, item, byDate }) => {
    const { mark, name, detail, start, end, done } = describeItem(item);
    const href = hrefOf(item, date);
    const said = [byDate && start !== end ? `${dateLabel(date, ctx.today)}, ${detail[0].toLowerCase()}${detail.slice(1)}`
      : detail, withText(describeItem(item).people, ctx.people)].filter(Boolean).join(', ');
    return el('li', {},
      markOf(mark),
      el('span', {},
        href ? el('a', { href }, name) : name,
        el('br', {}),
        el('span', { className: 'muted small' }, said)),
      item.open && !done && !item.open.record.todo && date <= ctx.today ? doneButton(item.open, ctx.refresh) : '');
  }));
}

const rowsOn = (byDate, date) => (byDate.get(date) ?? []).map((item) => ({ date, item }));

const daysBetween = (from, to) => {
  const days = [];
  for (let date = from; date <= to; date = shiftDay(date, 1)) days.push(date);
  return days;
};

function keysRow(ctx) {
  const kinds = kindsOf(ctx.data);
  return el('div', { className: 'keys', role: 'group', 'aria-label': 'Show in the calendar' },
    ...MARK_KEYS.map(([mark, label]) => {
      const marked = kinds.filter((kind) => kind.mark === mark);
      const on = marked.some(isShown);
      const key = button('', () => {
        setShown(ctx.data, marked, !on);
        ctx.redraw();
      }, { 'data-kind': mark, 'aria-pressed': String(on) });
      key.append(markOf(mark), label);
      return key;
    }));
}

function goToDate(ctx) {
  dateSheet({ title: 'Go to a date', start: state.day }, (date) => {
    if (date) select(date);
    ctx.redraw();
  });
}

const stepMonth = (by) => {
  const month = addMonths(monthStart(state.day), by, 1);
  select(month === monthStart(localDate()) ? localDate() : month);
};

function monthGrid(ctx, byDate) {
  const grid = el('div', { className: 'month' });
  const month = monthStart(state.day);
  const chosenRange = state.lastDay > state.day ? { from: state.day, to: state.lastDay } : null;
  const longOn = !chosenRange && (byDate.get(state.day) ?? []).map(describeItem).find(({ start, end }) => end > start);
  const range = chosenRange ?? (longOn ? { from: longOn.start, to: longOn.end } : null);
  fillMonth(grid, month, (date) => {
    const items = byDate.get(date) ?? [];
    const inRange = Boolean(range) && date >= range.from && date <= range.to;
    const column = columnOf(date);
    const classes = ['day', date === ctx.today && 'today', date === state.day && !chosenRange && 'selected',
      inRange && 'in-range', inRange && (date === range.from || column === 0) && 'range-start',
      inRange && (date === range.to || column === 6) && 'range-end'];
    const node = button('', (event) => {
      if (event.shiftKey) select(...[state.day, date].sort());
      else select(date);
      ctx.redraw(date);
    }, {
      className: classes.filter(Boolean).join(' '), 'data-day': date,
      'aria-pressed': String(chosenRange ? inRange : date === state.day),
      'aria-label': `${dateLabel(date, ctx.today)}, ${items.length} ${items.length === 1 ? 'item' : 'items'}`,
    });
    const kinds = new Set(items.map(describeItem).filter(({ start, end }) => !(end > start)).map(({ mark }) => mark));
    node.append(el('span', {}, String(Number(date.slice(8)))), el('span', { className: 'marks' }, ...[...kinds].map(markOf)));
    return node;
  });
  onHoldRange(grid, (from, to) => {
    select(from, to);
    ctx.redraw(to);
  });
  onSwipe(grid, (by) => {
    stepMonth(by);
    ctx.redraw();
  });
  return grid;
}

function monthView(ctx) {
  const month = monthStart(state.day);
  const byDate = ctx.items(month, shiftDay(state.lastDay, SOON_DAYS));
  const step = (name, label, by) => iconButton(name, label, () => {
    stepMonth(by);
    ctx.redraw();
  });
  const title = button(monthName(month), () => goToDate(ctx), { className: 'head-title' });
  title.append(icon('down'));
  const chosen = state.lastDay > state.day;
  const under = chosen
    ? [
      el('h2', {}, `${dateLabel(state.day, ctx.today)} to ${dateLabel(state.lastDay, ctx.today)}`),
      el('p', { className: 'muted small' }, `${daysBetween(state.day, state.lastDay).length} days. The + button adds something for all of them.`),
      agenda(ctx, daysBetween(state.day, state.lastDay).flatMap((date) => rowsOn(byDate, date).map((row) => ({ ...row, byDate: true }))), 'Nothing on these days.'),
    ]
    : [
      el('h2', {}, dayHeading(state.day, ctx.today)),
      agenda(ctx, rowsOn(byDate, state.day), 'Nothing on this day'),
      el('h2', {}, `Next ${NEXT_DAYS} days`),
      agenda(ctx, daysBetween(shiftDay(state.day, 1), shiftDay(state.day, NEXT_DAYS))
        .flatMap((date) => rowsOn(byDate, date).map((row) => ({ ...row, byDate: true }))), `Nothing in the next ${NEXT_DAYS} days`),
    ];
  return el('div', {},
    el('div', { className: 'month-head' }, step('left', 'Previous month', -1), title, step('right', 'Next month', 1)),
    monthGrid(ctx, byDate),
    state.only ? '' : keysRow(ctx),
    ...under);
}

function listView(ctx) {
  const { today } = ctx;
  const from = state.showEarlier ? shiftDay(today, -LIST_DAYS) : today;
  const byDate = ctx.items(from, shiftDay(today, LIST_DAYS));
  const earlier = button(state.showEarlier ? 'Hide earlier days' : 'Show earlier days', () => {
    state.showEarlier = !state.showEarlier;
    ctx.redraw();
  });
  const month = monthStart(today);
  const groups = calendarList(byDate, { month, sort: state.options.sort, kinds: kindsOf(ctx.data) });
  if (state.options.sort === 'tracker') {
    return el('div', {}, earlier, ...groups.flatMap(({ label, rows }) => [el('h2', {}, label), agenda(ctx, rows.map((row) => ({ ...row, byDate: true })), '')]));
  }
  const soon = shiftDay(today, SOON_DAYS);
  if (!groups.some(({ date }) => date === today)) groups.push({ date: today, rows: [] });
  const direction = state.options.sort === 'latest' ? -1 : 1;
  groups.sort((a, b) => direction * a.date.localeCompare(b.date));
  const sections = [];
  let laterHeaded = false;
  for (const { date, rows } of groups) {
    if (date > soon && !laterHeaded) {
      sections.push(el('h2', {}, 'Later'));
      laterHeaded = true;
    }
    const later = date > soon;
    sections.push(el(later ? 'h3' : 'h2', {}, dayHeading(date, today)),
      agenda(ctx, rows.map((item) => ({ date, item })), 'Nothing on this day'));
  }
  return el('div', {}, earlier, ...sections);
}

const isFiltered = () => Boolean(state.only || state.person || state.hidden.size || state.options.history);

function clearFilter() {
  Object.assign(state, { only: '', person: '' });
  state.hidden.clear();
  state.options.history = false;
  keep();
}

function openFilter(ctx) {
  const kinds = kindsOf(ctx.data);
  const choice = (label, options, chosen, choose) => {
    const picker = el('select', { 'aria-label': label },
      ...options.map(([value, name]) => el('option', { value }, name)));
    picker.value = chosen;
    picker.addEventListener('change', () => {
      choose(picker.value);
      keep();
      ctx.redraw();
      paint();
    });
    return el('label', { className: 'field' }, el('span', {}, label), picker);
  };
  const body = el('div', {});
  const paint = () => {
    const segments = MARK_KEYS.map(([mark, label]) => el('div', {},
      el('span', { className: 'small muted' }, label),
      el('div', { className: 'segments', role: 'group', 'aria-label': label },
        ...kinds.filter((kind) => kind.mark === mark).map((kind) => button(kind.label, () => {
          setShown(ctx.data, [kind], !isShown(kind));
          ctx.redraw();
          paint();
        }, { 'aria-pressed': String(isShown(kind)) })))));
    body.replaceChildren(
      el('section', { className: 'card form-group' },
        choice('Show', [['', 'Everything'], ...kinds.map(({ kind, label }) => [kind, label])], state.only, (value) => { state.only = value; }),
        choice('With', [['', 'Anyone'], ...ctx.people.map(({ id, name }) => [id, name])], state.person, (value) => { state.person = value; }),
        state.options.view === 'list'
          ? choice('Order', [['earliest', 'Earliest first'], ['latest', 'Latest first'], ['tracker', 'By tracker']], state.options.sort, (value) => { state.options.sort = value; })
          : ''),
      state.only ? '' : el('section', { className: 'card form-group kinds' }, ...segments));
  };
  paint();
  filterSheet([body], () => {
    clearFilter();
    ctx.redraw();
  });
}

function summaryLine(ctx) {
  if (!isFiltered()) return '';
  const only = kindsOf(ctx.data).find(({ kind }) => kind === state.only)?.label;
  const person = ctx.people.find(({ id }) => id === state.person)?.name;
  return el('p', { className: 'filtered muted small' },
    `${only ? `Only ${only}` : 'Everything'}${person ? `, with ${person}` : ''}${!only && !person ? ', some kinds changed' : ''}`,
    button('Clear', () => {
      clearFilter();
      ctx.redraw();
    }));
}

const VIEW_PAGES = { day: dayView, week: weekView, month: monthView, list: listView };

function showHeader({ title, back, actions = [] }) {
  const page = byId('calendar');
  page.querySelector('h1').textContent = title;
  page.querySelector('.back').hidden = !back;
  byId('calendar-actions').replaceChildren(...actions);
}

const isAway = () => {
  const today = localDate();
  if (state.options.view === 'month') return monthStart(state.day) !== monthStart(today) || state.day !== today;
  if (state.options.view === 'week') return startOfWeek(state.day) !== startOfWeek(today);
  return state.day !== today;
};

function viewPage(ctx) {
  const actions = [];
  if (state.options.view !== 'list' && isAway()) {
    actions.push(button('Today', () => {
      select(localDate());
      ctx.redraw();
    }));
  }
  actions.push(filterButton(isFiltered(), () => openFilter(ctx)));
  showHeader({ title: 'Calendar', actions });
  const names = Object.fromEntries(VIEWS.map((view) => [view, view[0].toUpperCase() + view.slice(1)]));
  const views = switchOf('View', names, state.options.view, (view) => {
    state.options.view = view;
    keep();
    ctx.redraw();
  });
  const view = VIEW_PAGES[state.options.view](ctx);
  const noTrackers = ctx.data.trackers.some(({ type }) => type === 'due') ? '' : el('p', { className: 'muted' },
    'No due date trackers are on. ', el('a', { href: '#/trackers' }, 'Choose trackers'));
  ctx.host.replaceChildren(views, summaryLine(ctx), view.element ?? view, noTrackers);
  view.shown?.();
}

async function render() {
  const data = await loadData();
  const host = byId('calendar-content');
  const ctx = {
    data, host,
    today: localDate(),
    people: personList(data.records),
    agenda: (rows, empty) => agenda(ctx, rows, empty),
    href: hrefOf,
    add: (prefill) => {
      state.prefill = prefill;
      location.hash = '#/calendar/add';
    },
    get day() { return state.day; },
    get lastDay() { return state.lastDay; },
    select,
    items: (from, to) => itemsBetween(data, from, to),
    header: showHeader,
    refresh: () => enqueue(render, LOAD_FAILED),
    redraw: (focusDay) => {
      const active = host.contains(document.activeElement) ? document.activeElement : null;
      const focused = active?.getAttribute('aria-label');
      const onViewSwitch = Boolean(active?.closest('.switch'));
      viewPage(ctx);
      const target = focusDay ? host.querySelector(`[data-day="${focusDay}"]`)
        : onViewSwitch ? host.querySelector('.switch [aria-pressed="true"]')
          : focused ? host.querySelector(`[aria-label="${CSS.escape(focused)}"]`) : null;
      target?.focus({ preventScroll: true });
    },
  };
  if (!state.screen) viewPage(ctx);
  else if (state.screen.add) addPage(ctx, state.screen);
  else itemPage(ctx, state.screen);
}

// What the next "Add a date" page starts with.
export const prefillDate = (prefill) => {
  state.prefill = prefill;
};

export function showCalendarPage({ adding = false, date } = {}) {
  state.screen = date ?? (adding ? { add: true, ...state.prefill } : null);
  state.prefill = null;
  return enqueue(async () => {
    await render();
    setPageAdd('Add a date', () => { location.hash = '#/calendar/add'; });
  }, LOAD_FAILED);
}
