import { TRACKERS, DAY_TAG, localDate, shiftDay, dateLabel, dayHeading } from './trackers.js';
import { addMonths, monthStart, monthName } from './due.js';
import { VIEWS, SORTS, calendarItems, calendarList, calendarOptions, hiddenKinds, describeItem, monthWeek } from './calendar.js';
import { READABLE } from './conditions.js';
import { withHabits } from './habits.js';
import { entriesWithHabits } from './habitactions.js';
import { trackerHash } from './trackerpage.js';
import { el, button, byId, isOn, enqueue, fillMonth, replaceHash, setPageAdd, wideWindow } from './ui.js';
import { doneButton } from './duepage.js';
import { entriesOfTrackers, getSettings } from './store.js';
import { WORKOUT, PLAN, PROGRAM, WEEKDAYS, weekOrder, startOfWeek, columnOf } from './workout.js';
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
import { CALENDAR_HASH, dateHash, addPage, itemPage } from './calendardate.js';
import { anyChip, dayView, weekView, onSwipe, onHoldRange } from './calendarday.js';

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

const EVERYTHING = { only: '', person: '', hidden: new Set(), options: { history: false } };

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

function itemsBetween(data, from, to, { only, person, options, hidden } = state) {
  const byDate = calendarItems(data.records, {
    trackers: data.trackers, today: localDate(), month: monthStart(from), from, to,
    hidden, only, history: (options.history || only) && data.history,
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

function monthHead(ctx) {
  const step = (name, label, by) => iconButton(name, label, () => {
    stepMonth(by);
    ctx.redraw();
  });
  const title = button(monthName(monthStart(state.day)), () => goToDate(ctx), { className: 'head-title' });
  title.append(icon('down'));
  return el('div', { className: 'month-head' }, step('left', 'Previous month', -1), title, step('right', 'Next month', 1));
}

const isRange = () => state.lastDay > state.day;

const chosenDays = (ctx, byDate) => (isRange()
  ? [
    el('h2', {}, `${dateLabel(state.day, ctx.today)} to ${dateLabel(state.lastDay, ctx.today)}`),
    el('p', { className: 'muted small' }, `${daysBetween(state.day, state.lastDay).length} days. The + button adds something for all of them.`),
    agenda(ctx, daysBetween(state.day, state.lastDay).flatMap((date) => rowsOn(byDate, date).map((row) => ({ ...row, byDate: true }))), 'Nothing on these days.'),
  ]
  : [
    el('h2', {}, dayHeading(state.day, ctx.today)),
    agenda(ctx, rowsOn(byDate, state.day), 'Nothing on this day'),
  ]);

const nextDays = (ctx, byDate) => [
  el('h2', {}, `Next ${NEXT_DAYS} days`),
  agenda(ctx, daysBetween(shiftDay(state.day, 1), shiftDay(state.day, NEXT_DAYS))
    .flatMap((date) => rowsOn(byDate, date).map((row) => ({ ...row, byDate: true }))), `Nothing in the next ${NEXT_DAYS} days`),
];

const monthItems = (ctx) => ctx.items(monthStart(state.day), shiftDay(state.lastDay, SOON_DAYS));

function monthView(ctx) {
  const byDate = monthItems(ctx);
  return el('div', {}, monthHead(ctx), monthGrid(ctx, byDate), state.only ? '' : keysRow(ctx),
    ...chosenDays(ctx, byDate), ...(isRange() ? [] : nextDays(ctx, byDate)));
}

const ROOM_AROUND_MONTH_PX = 232;
const DAY_NUMBER_PX = 32;
const MONTH_ROW_PX = 26;
const FEWEST_ROWS = 2;

// ponytail: the room is measured when drawn; draw again on resize if a window made taller should show more at once.
const rowsThatFit = (weeks) =>
  Math.max(FEWEST_ROWS, Math.floor(((innerHeight - ROOM_AROUND_MONTH_PX) / weeks - DAY_NUMBER_PX) / MONTH_ROW_PX));

function wideMonthView(ctx) {
  const month = monthStart(state.day);
  const first = startOfWeek(month);
  const weeks = [];
  for (let start = first; start < addMonths(month, 1); start = shiftDay(start, 7)) weeks.push(daysBetween(start, shiftDay(start, 6)));
  const byDate = ctx.items(first, weeks.at(-1)[6]);
  const goTo = (date, view = state.options.view) => {
    select(date);
    state.options.view = view;
    keep();
    ctx.redraw(date);
  };
  const cell = (date, day) => {
    const count = byDate.get(date)?.length ?? 0;
    const node = button(el('span', {}, String(Number(date.slice(8)))), () => goTo(date), {
      'data-day': date, 'aria-pressed': String(date === state.day), 'aria-label': `${dateLabel(date, ctx.today)}, ${count} ${count === 1 ? 'item' : 'items'}`,
      className: `cell${date.startsWith(month.slice(0, 7)) ? '' : ' out'}${date === ctx.today ? ' today' : ''}`,
    });
    node.style.gridColumn = String(day + 1);
    return node;
  };
  const rows = rowsThatFit(weeks.length);
  const element = el('div', { className: 'wide-month' },
    monthHead(ctx),
    el('div', { className: 'month-names', 'aria-hidden': 'true' }, ...weekOrder().map((day) => el('span', {}, WEEKDAYS[day]))),
    ...weeks.map((dates) => {
      const { placed, hiddenOn } = monthWeek(dates, byDate, rows);
      return el('div', { className: 'month-week' }, ...dates.map(cell),
        ...placed.map(({ item, date, from, to, row }) => {
          const chip = anyChip(ctx, { item, date, ...describeItem(item) });
          chip.style.gridArea = `${row + 2} / ${from + 1} / auto / ${to + 2}`;
          return chip;
        }),
        ...hiddenOn.flatMap((count, day) => {
          if (!count) return [];
          const more = button(`${count} more`, () => goTo(dates[day], 'day'), { className: 'more-items', 'aria-label': `${count} more on ${dateLabel(dates[day], ctx.today)}` });
          more.style.gridArea = `${rows + 1} / ${day + 1}`;
          return [more];
        }));
    }));
  onSwipe(element, (by) => {
    stepMonth(by);
    ctx.redraw();
  });
  return element;
}

function sortChoice(choose) {
  const picker = el('select', { 'aria-label': 'Order' }, ...Object.entries(SORTS).map(([value, name]) => el('option', { value }, name)));
  picker.value = state.options.sort;
  picker.addEventListener('change', () => choose(picker.value));
  return picker;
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
  const dated = (title, ...rows) => el('section', { className: 'list-group' }, title, ...rows);
  const top = el('div', { className: 'list-top' }, earlier);
  if (wideWindow.matches) {
    top.append(sortChoice((sort) => {
      state.options.sort = sort;
      keep();
      ctx.redraw();
    }));
  }
  const groups = calendarList(byDate, { month, sort: state.options.sort, kinds: kindsOf(ctx.data) });
  if (state.options.sort === 'tracker') {
    return el('div', { className: 'list-view' }, top, ...groups.map(({ label, rows }) => dated(el('h2', {}, label), agenda(ctx, rows.map((row) => ({ ...row, byDate: true })), ''))));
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
    sections.push(dated(el(later ? 'h3' : 'h2', {}, dayHeading(date, today)),
      agenda(ctx, rows, 'Nothing on this day')));
  }
  return el('div', { className: 'list-view' }, top, ...sections);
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

const VIEW_PAGES = { day: dayView, week: (ctx) => weekView(ctx), month: monthView, list: listView };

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

const todayButton = (ctx) => button('Today', () => {
  select(localDate());
  ctx.redraw();
});

function viewSwitch(ctx) {
  const names = Object.fromEntries(VIEWS.map((view) => [view, view[0].toUpperCase() + view.slice(1)]));
  return switchOf('View', names, state.options.view, (view) => {
    state.options.view = view;
    keep();
    ctx.redraw();
  });
}

const noTrackersNote = (ctx) => (ctx.data.trackers.some(({ type }) => type === 'due') ? '' : el('p', { className: 'muted' },
  'No due date trackers are on. ', el('a', { href: '#/trackers' }, 'Choose trackers')));

// The opened item or the new one, kept while the view beside it is drawn again.
let openedPart = null;

function smallMonth(ctx, byDate) {
  const month = el('section', { className: 'small-month' }, monthHead(ctx), monthGrid(ctx, byDate));
  if (state.options.view === 'week') {
    const ofWeek = [...month.querySelectorAll('[data-day]')].filter(({ dataset }) => startOfWeek(dataset.day) === startOfWeek(state.day));
    if (!isRange()) {
      for (const day of ofWeek) day.classList.add('in-range');
      ofWeek[0].classList.add('range-start');
      ofWeek.at(-1).classList.add('range-end');
    }
  }
  return month;
}

// The view fills the window. Beside it are a small month, the opened item or the chosen day, and what is shown.
function wideViewPage(ctx) {
  const { view: name } = state.options;
  showHeader({ title: 'Calendar', actions: [filterButton(isFiltered(), () => openFilter(ctx))] });
  const old = ctx.host.querySelector('.view-card');
  const card = el('div', { className: `view-card ${name}-card` });
  ctx.scroller = card;
  const view = (name === 'month' ? wideMonthView : VIEW_PAGES[name])(ctx);
  const element = view.element ?? view;
  // Its arrows and title go into the bar above the card.
  const head = element.querySelector('.month-head') ?? el('h2', {}, state.showEarlier ? 'With earlier days' : 'From today');
  const bar = el('div', { className: 'calendar-bar' }, head, ...(name === 'list' ? [] : [todayButton(ctx)]), viewSwitch(ctx));
  card.append(element);
  const byDate = monthItems(ctx);
  const side = el('aside', { className: 'side-part', 'aria-label': 'Beside the calendar' },
    ...(name === 'month' ? [] : [smallMonth(ctx, byDate)]),
    openedPart ?? el('section', { className: 'day-part' },
      ...(name === 'day' && !isRange() ? [] : chosenDays(ctx, byDate)),
      ...(['day', 'month'].includes(name) && !isRange() ? nextDays(ctx, byDate) : [])),
    ...(state.only ? [] : [el('section', {}, el('h2', {}, 'Show'), keysRow(ctx))]));
  ctx.host.replaceChildren(el('div', { className: 'main-part' }, bar, summaryLine(ctx), card, noTrackersNote(ctx)), side);
  if (openedPart) for (const chip of card.querySelectorAll(`[data-href="${CSS.escape(location.hash)}"]`)) chip.setAttribute('aria-current', 'true');
  if (old?.className === card.className) card.scrollTop = old.scrollTop;
  view.shown?.();
}

function openPart(ctx) {
  const title = el('h2', { tabIndex: -1 });
  const actions = el('span', { className: 'title-actions' });
  const body = el('div', {});
  const close = () => replaceHash(CALENDAR_HASH);
  openedPart = el('section', { className: 'opened-part' }, el('div', { className: 'headed' }, title, actions), body);
  openedPart.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
  const beside = Object.assign(Object.create(ctx), {
    host: body,
    header: (own) => {
      title.textContent = own.title;
      actions.replaceChildren(...own.actions ?? [], button('Close', close));
    },
  });
  if (state.screen.add) addPage(beside, state.screen);
  else itemPage(beside, state.screen);
}

// The 7 days from today, for the Today page on a wide window. A day opens in the Calendar.
export async function weekAhead(host, refresh) {
  const data = await loadData();
  const today = localDate();
  const ctx = {
    data, host, today, day: today, lastDay: today,
    people: personList(data.records),
    href: hrefOf,
    add: addWith,
    select: (day) => {
      select(day);
      location.hash = CALENDAR_HASH;
    },
    items: (from, to) => itemsBetween(data, from, to, EVERYTHING),
    refresh, redraw: refresh,
  };
  const { element } = weekView(ctx, today);
  element.querySelector('.month-head').remove();
  host.replaceChildren(element);
}

function viewPage(ctx) {
  if (wideWindow.matches) return wideViewPage(ctx);
  const actions = [];
  if (state.options.view !== 'list' && isAway()) {
    actions.push(todayButton(ctx));
  }
  actions.push(filterButton(isFiltered(), () => openFilter(ctx)));
  showHeader({ title: 'Calendar', actions });
  const view = VIEW_PAGES[state.options.view](ctx);
  ctx.host.replaceChildren(viewSwitch(ctx), summaryLine(ctx), view.element ?? view, noTrackersNote(ctx));
  view.shown?.();
}

function addWith(prefill) {
  state.prefill = prefill;
  location.hash = '#/calendar/add';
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
    add: addWith,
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
  openedPart = null;
  if (wideWindow.matches) {
    if (state.screen) openPart(ctx);
    viewPage(ctx);
  } else if (!state.screen) viewPage(ctx);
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
    openedPart?.querySelector('h2').focus({ preventScroll: true });
    setPageAdd('Add a date', () => { location.hash = '#/calendar/add'; });
  }, LOAD_FAILED);
}
