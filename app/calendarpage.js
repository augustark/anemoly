import { TRACKERS, DAY_TAG, localDate, dayLabel, dayHeading } from './trackers.js';
import { REPEATS, monthStart } from './due.js';
import { SORTS, calendarItems, calendarList, calendarOptions, hiddenKinds } from './calendar.js';
import { READABLE } from './conditions.js';
import { withHabits } from './habits.js';
import { entriesWithHabits } from './habitactions.js';
import { trackerHash } from './trackerpage.js';
import {
  byId, el, button, field, note, say, enqueue, isOn, reconcile, saveThenRefresh, twoStep, monthNav, dayButton, fillMonth, pressDay, saveChange, setPageAdd,
} from './ui.js';
import { dueForm, dueRows, allDueSections, addDue } from './duepage.js';
import { entriesOfTrackers, getSettings, putEntry, changeLinked } from './store.js';
import { PLAN, WORKOUT, PROGRAM } from './workout.js';
import { DECISION, openDecisions } from './decisions.js';
import { TRAINING_HASH } from './workoutactions.js';
import {
  EVENT, EVENT_NAME_LIMIT, EARLIEST_EVENT_DATE, eventValue, eventProblem, eventDetail,
} from './events.js';
import { PERSON, PEOPLE_DETAILS, personList, withText } from './people.js';
import { CATEGORY } from './categories.js';
import { NOTE } from './notes.js';
import { JOURNAL, JOURNAL_LIMIT, entriesAbout, entryText } from './journal.js';
import { saveEntry } from './journalpage.js';
import { peopleFold, showPeople } from './peoplepicker.js';

const LOAD_FAILED = "Couldn't open your calendar. Close the app and open it again.";
const SAVE_FAILED = "Couldn't save that. Try again.";
const HIDDEN_KEY = 'anemoly.calendarHidden';
const OPTIONS_KEY = 'anemoly.calendarOptions';
const LINKS = { training: TRAINING_HASH, [DECISION.id]: '#/decisions', [NOTE.id]: '#/notes/todos' };
const MOST_DOTS = 3;

const dots = (count) => '•'.repeat(Math.min(count, MOST_DOTS)) + (count > MOST_DOTS ? '+' : '');

const countText = (count) => (count ? `${count} ${count === 1 ? 'item' : 'items'}` : 'nothing');

function textRow({ key, kind, text, reading }, day) {
  const href = (reading && trackerHash(kind)) || LINKS[kind];
  return {
    key,
    signature: JSON.stringify([text, day]),
    build: () => el('li', {}, href ? el('a', { href }, text) : el('span', {}, text),
      ...(day ? [el('span', { className: 'detail' }, day)] : [])),
  };
}

const act = (write, refresh) => saveThenRefresh(write, refresh, SAVE_FAILED, LOAD_FAILED);

const changeEvent = (id, change) =>
  changeLinked(id, (current) => (current && !current.deleted ? [change(current)] : []));

function eventForm({ record, save, cancel }) {
  const saved = record?.value;
  const name = el('input', { type: 'text', maxLength: EVENT_NAME_LIMIT, autocomplete: 'off', value: saved?.name ?? '' });
  const dayInput = (value) => el('input', { type: 'date', min: EARLIEST_EVENT_DATE, max: '9999-12-31', ...(value && { value }) });
  const date = dayInput(record?.date);
  const endDate = dayInput(saved?.endDate);
  const time = el('input', { type: 'time', ...(saved?.time && { value: saved.time }) });
  const repeat = el('select', {},
    el('option', { value: '' }, "Doesn't repeat"),
    ...Object.keys(REPEATS).map((key) => el('option', { value: key }, `Every ${key}`)));
  repeat.value = saved?.repeat ?? '';
  const until = dayInput(saved?.until);
  const untilField = field('Repeat until (optional)', until);
  const showUntil = () => {
    untilField.hidden = !repeat.value;
  };
  repeat.onchange = showUntil;
  showUntil();
  const people = peopleFold('People', record ? `People for ${saved.name}` : 'People for a new event');
  people.show(saved?.people);

  const form = el('form', { className: 'due-form', noValidate: true },
    ...(saved?.repeat ? [el('p', { className: 'hint' }, 'Changes every date of this event.')] : []),
    field('Name', name), field('Date', date), field('Last day (optional)', endDate), field('Time (optional)', time),
    field('Repeat', repeat), untilField, people.element,
    el('div', { className: 'actions' },
      record
        ? el('button', { type: 'submit', 'aria-label': `Save: ${saved.name}` }, 'Save')
        : el('button', { type: 'submit' }, 'Add'),
      ...(cancel ? [button('Cancel', cancel, { 'aria-label': `Cancel: ${saved.name}` })] : [])));

  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const value = eventValue({
      name: name.value, endDate: endDate.value, time: time.value, repeat: repeat.value, until: until.value,
      people: people.chosen(),
    }, date.value);
    // A half-typed date or time reads as empty, and would be dropped without a word.
    const unfinished = [endDate, time, ...(repeat.value ? [until] : [])].some((input) => input.validity.badInput);
    const problem = unfinished ? 'Finish or clear the date or time.' : eventProblem(value, date.value);
    if (problem) return say(`${EVENT.label}: ${problem}`);
    saving = true;
    if (await save(value, date.value) && !record) {
      form.reset();
      showUntil();
      people.show([]);
    }
    saving = false;
  };
  return form;
}

// Without `writeOn` the event cannot be written about: its day is still to come, or Journal is off.
function eventRow(record, detail, { written, writeOn }, refresh) {
  const { id, value: { name, repeat } } = record;
  const row = el('li', {});

  const showSummary = () => {
    const edit = button('Edit', showForm, { 'aria-label': `Edit ${name}` });
    const write = button('Write in Journal', showWriting, { 'aria-label': `Write in Journal: ${name}` });
    const actions = el('div', { className: 'actions' }, edit, ...(writeOn ? [write] : []), twoStep({
      action: `remove event ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove', 'aria-label': `Remove ${name}`,
      question: repeat ? 'Remove this event and all its dates?' : 'Remove this event?',
      run: () => act(() => changeEvent(id, (current) => ({ ...current, value: null, deleted: true })), refresh),
    }));
    row.replaceChildren(el('span', { className: 'item-name' }, name),
      ...(detail ? [el('span', { className: 'detail' }, detail)] : []),
      ...written.map(({ value }) => el('span', { className: 'detail answer' }, `Journal: ${entryText(value)}`)), actions);
    return { edit, write };
  };

  function showWriting() {
    const text = el('input', { type: 'text', maxLength: JOURNAL_LIMIT, autocomplete: 'off' });
    const cancel = button('Cancel', () => showSummary().write.focus(), { 'aria-label': `Cancel writing: ${name}` });
    const form = el('form', { className: 'due-form', noValidate: true }, field(`Journal entry about ${name}`, text),
      el('div', { className: 'actions' }, el('button', { type: 'submit' }, 'Save'), cancel));
    let saving = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (saving) return;
      saving = true;
      const entry = { date: writeOn, text: text.value, event: id };
      if (await saveChange(() => saveEntry(entry, crypto.randomUUID()), refresh)) say('Saved to Journal.');
      saving = false;
    };
    row.replaceChildren(form);
    text.focus();
  }

  function showForm() {
    const form = eventForm({
      record,
      cancel: () => showSummary().edit.focus(),
      save: (value, date) => act(() => changeEvent(id, (current) => ({ ...current, date, value })), refresh),
    });
    row.replaceChildren(form);
    form.querySelector('input').focus();
  }

  showSummary();
  return row;
}

function calendarView(trackers, settings) {
  const due = trackers.filter(({ type }) => type === 'due');
  const readable = [...READABLE.filter((tracker) => isOn(tracker, settings)), DAY_TAG];
  const hasJournal = isOn(JOURNAL, settings);
  const hidden = hiddenKinds(localStorage.getItem(HIDDEN_KEY));
  const options = calendarOptions(localStorage.getItem(OPTIONS_KEY));
  let only = '';
  let history = { trackers: [], records: [] };
  let records = [];
  let journal = [];
  let byDate = new Map();
  let month = monthStart(localDate());
  let selected = localDate();

  const grid = el('div', { className: 'calendar' });
  const heading = el('h2', { tabIndex: -1 });
  const list = el('ul', { className: 'due-items' });
  const empty = note('Nothing on this day.');
  const dueRow = dueRows(list, refresh);
  const addForms = [
    { id: EVENT.id, label: EVENT.label, form: eventForm({ save: addEvent }) },
    ...due.map((tracker) => ({
      id: tracker.id,
      label: tracker.label,
      form: dueForm(tracker, { save: (fields, date) => add(tracker, fields, date) }),
    })),
  ];
  const sections = allDueSections(due, refresh);

  const today = button('Today', () => {
    nav.show(monthStart(localDate()));
    grid.querySelector('[aria-current="date"]')?.focus();
  });
  const todayRow = el('div', { className: 'actions' }, today);
  const nav = monthNav(localDate(), (shown) => {
    if (shown !== month) {
      month = shown;
      selected = month === monthStart(localDate()) ? localDate() : month;
    }
    render();
  }, { future: true });

  const setOption = (change) => {
    Object.assign(options, change);
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
    render();
  };
  const viewButtons = Object.entries({ month: 'Month', list: 'List' }).map(([view, label]) =>
    ({ view, node: button(label, () => setOption({ view })) }));
  const historyButton = button('Past readings', () => setOption({ history: !options.history }));
  const sort = el('select', {}, ...Object.entries(SORTS).map(([value, label]) => el('option', { value }, label)));
  sort.value = options.sort;
  sort.onchange = () => setOption({ sort: sort.value });
  const sortField = field('Sort', sort);

  const kinds = [
    { kind: EVENT.id, label: 'Events' },
    ...trackers.map((tracker) => ({
      kind: tracker.id,
      label: tracker.id === 'training' ? 'Workouts' : tracker.label,
    })),
    { kind: DECISION.id, label: 'Decisions' },
    { kind: NOTE.id, label: 'To-dos' },
  ].map(({ kind, label }) => {
    const toggle = button(label, () => {
      if (!hidden.delete(kind)) hidden.add(kind);
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden]));
      render();
    });
    return { kind, label, toggle };
  });
  const showFold = el('details', {}, el('summary', {}, 'Show'),
    el('div', { className: 'actions' }, ...kinds.map(({ toggle }) => toggle)));

  const listKinds = [...kinds, ...readable.filter(({ id }) => !kinds.some(({ kind }) => kind === id))
    .map(({ id, label }) => ({ kind: id, label }))];
  const filter = el('select', {}, el('option', { value: '' }, 'Everything'),
    ...listKinds.map(({ kind, label }) => el('option', { value: kind }, label)));
  filter.onchange = () => {
    only = filter.value;
    render();
  };
  const controls = el('div', {},
    el('div', { className: 'range calendar-options' },
      el('div', { className: 'actions', role: 'group', 'aria-label': 'View' }, ...viewButtons.map(({ node }) => node)),
      historyButton),
    el('div', { className: 'pair' }, field('Filter', filter), sortField));

  function rowOf(item, date, day = '') {
    if (item.open) return dueRow(records, item.open);
    return item.event ? eventItem(item, date, day) : textRow(item, day);
  }

  function showList() {
    const byTracker = options.sort === 'tracker';
    const groups = calendarList(byDate, { month, sort: options.sort, kinds: listKinds });
    heading.textContent = '';
    reconcile(list, groups.flatMap(({ label, date: groupDate, rows }) => {
      const title = label ?? dayHeading(groupDate, localDate());
      return [
        { key: `head ${title}`, signature: title, build: () => el('li', { className: 'month-head' }, el('h2', {}, title)) },
        ...rows.map(({ date, item }) => {
          const row = rowOf(item, date, byTracker ? dayLabel(date, localDate()) : '');
          return { ...row, key: item.open ? row.key : `${date} ${row.key}` };
        }),
      ];
    }), filter);
    empty.textContent = 'Nothing in this month.';
    empty.hidden = groups.length > 0;
  }

  function select(date) {
    selected = date;
    pressDay(grid, date);
    heading.textContent = dayHeading(date, localDate());
    const items = byDate.get(date) ?? [];
    reconcile(list, items.map((item) => rowOf(item, date)), heading);
    empty.textContent = 'Nothing on this day.';
    empty.hidden = items.length > 0;
    useDateInForms(date);
  }

  function useDateInForms(date) {
    for (const { form } of addForms) form.querySelector('input[type="date"]').defaultValue = date;
  }

  function eventItem({ key, event: { record, start } }, date, day) {
    const detail = [day, eventDetail(record, start, date), withText(record.value.people, personList(records))]
      .filter(Boolean).join(', ');
    const written = entriesAbout(journal, record, start);
    const writeOn = hasJournal && date <= localDate() && date;
    return {
      key,
      signature: JSON.stringify([record.editedAt, detail, writeOn, written.map(({ value }) => value)]),
      build: () => eventRow(record, detail, { written, writeOn }, refresh),
    };
  }

  function buildDay(date) {
    const count = byDate.get(date)?.length ?? 0;
    return dayButton(date, localDate(), dots(count), () => select(date), {
      'aria-label': `${dayLabel(date, localDate())}, ${countText(count)}`,
    });
  }

  function render() {
    byDate = calendarItems(records, {
      trackers, month, today: localDate(), hidden, only, history: (options.history || only) && history,
    });
    const focused = grid.contains(document.activeElement) && document.activeElement.value;
    fillMonth(grid, month, buildDay);
    if (focused) grid.querySelector(`[value="${focused}"]`)?.focus({ preventScroll: true });
    todayRow.hidden = month === monthStart(localDate());
    const anyDecision = openDecisions(records.filter(({ trackerId }) => trackerId === DECISION.id)).length > 0;
    const anyTodo = records.some(({ trackerId, value }) => trackerId === NOTE.id && (value.due || value.doneOn));
    for (const { kind, toggle } of kinds) {
      toggle.setAttribute('aria-pressed', String(!hidden.has(kind)));
      if (kind === DECISION.id) toggle.hidden = !anyDecision;
      if (kind === NOTE.id) toggle.hidden = !anyTodo;
    }
    const asList = options.view === 'list';
    for (const { view, node } of viewButtons) node.setAttribute('aria-pressed', String(view === options.view));
    historyButton.setAttribute('aria-pressed', String(options.history || Boolean(only)));
    historyButton.disabled = Boolean(only);
    showFold.hidden = Boolean(only);
    sortField.hidden = !asList;
    grid.hidden = asList;
    heading.hidden = asList;
    if (!asList) return select(selected);
    showList();
    useDateInForms(selected);
  }

  async function refresh() {
    records = await entriesOfTrackers(
      [...trackers.map(({ id }) => id), WORKOUT.id, PLAN.id, PROGRAM.id, DECISION.id, EVENT.id, PERSON.id, PEOPLE_DETAILS.id,
        CATEGORY.id, 'spending', NOTE.id]);
    journal = hasJournal ? await entriesOfTrackers([JOURNAL.id]) : [];
    // Time with people already has its own rows, with names.
    history = withHabits(readable.filter(({ id }) => id !== 'people'),
      await entriesWithHabits(readable.map(({ id }) => id)), settings);
    showPeople(element, records);
    render();
    for (const section of sections) section.show(records);
  }

  function selectAdded(id) {
    const [first] = [...byDate].filter(([, items]) => items.some((item) => item.id === id)).map(([date]) => date).sort();
    if (first && options.view === 'month') select(first);
  }

  async function add(tracker, fields, date) {
    const id = crypto.randomUUID();
    const saved = await addDue(tracker, id, fields, date, refresh);
    if (saved) selectAdded(id);
    return saved;
  }

  async function addEvent(value, date) {
    const id = crypto.randomUUID();
    const saved = await act(() => putEntry({ id, trackerId: EVENT.id, date, value }), refresh);
    if (saved) selectAdded(id);
    return saved;
  }

  function folds() {
    const choice = el('select', {}, ...addForms.map(({ id, label }) => el('option', { value: id }, label)));
    choice.onchange = () => {
      for (const { id, form } of addForms) form.hidden = id !== choice.value;
    };
    choice.onchange();
    const addFold = el('details', {}, el('summary', {}, 'Add'), field('Add to', choice), ...addForms.map(({ form }) => form));
    const rest = due.length
      ? el('details', {}, el('summary', {}, 'All dates'), ...sections.map(({ element }) => element))
      : el('p', { className: 'empty' }, 'No due date trackers are on. ', el('a', { href: '#/trackers' }, 'Choose trackers'));
    return [addFold, rest];
  }

  const peopleLink = el('p', {}, el('a', { href: '#/tracker/people' }, 'People'));
  const [addFold, allDates] = folds();
  const element = el('div', {}, controls, nav.element, todayRow, grid, heading, list, empty, showFold, addFold, allDates, peopleLink);

  return {
    element,
    async load() {
      await refresh();
      nav.show(month);
    },
    openAddFold() {
      addFold.open = true;
      addFold.scrollIntoView();
    },
  };
}

export function showCalendarPage({ adding = false } = {}) {
  return enqueue(async () => {
    const host = byId('calendar-content');
    host.replaceChildren();
    const settings = await getSettings();
    const trackers = TRACKERS.filter((tracker) =>
      (tracker.type === 'due' || ['people', 'training'].includes(tracker.id)) && isOn(tracker, settings));
    const view = calendarView(trackers, settings);
    await view.load();
    host.replaceChildren(view.element);
    setPageAdd('Add a date', () => { location.hash = '#/calendar/add'; });
    if (adding) view.openAddFold();
  }, LOAD_FAILED);
}
