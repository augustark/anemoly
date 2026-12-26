import { localDate } from './trackers.js';
import { fullDate } from './due.js';
import { EVENT } from './events.js';
import { readingsOf, usualWeekdays, lastDate } from './facts.js';
import { weekdaysText } from './workout.js';
import {
  PERSON, PEOPLE_DETAILS, PEOPLE_TRACKERS, PERSON_NAME_LIMIT, personList, namesOf, withText, planPerson,
  planRemovePerson, peopleDays, lastSeen, comingFor, pastFor, nextDate,
} from './people.js';
import { showPeople } from './peoplepicker.js';
import { dueSection } from './duepage.js';
import { el, button, field, say, note, factList, reconcile, replaceHash, twoStep, isOn, saveThenRefresh } from './ui.js';
import { entriesOfTrackers, getSettings, changeTracker } from './store.js';

const SAVE_FAILED = "Couldn't save that. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const PEOPLE_HASH = '#/tracker/people';
const PAST_LIMIT = 20;
const ALL_OFF = 'Time with people, Catch-ups and Important dates are off. ';
const TIME_OFF = 'Time with people is off. ';

const [TIME] = PEOPLE_TRACKERS;

async function load() {
  const settings = await getSettings();
  const on = PEOPLE_TRACKERS.filter((tracker) => isOn(tracker, settings));
  const off = PEOPLE_TRACKERS.filter((tracker) => !on.includes(tracker)).flatMap(({ id, namesId }) => [id, namesId]);
  const records = await entriesOfTrackers([
    PERSON.id, PEOPLE_DETAILS.id, EVENT.id, ...PEOPLE_TRACKERS.map(({ id }) => id),
  ]);
  return { on, records: records.filter(({ trackerId }) => !off.includes(trackerId)) };
}

const offNote = (text) => el('p', { className: 'empty' }, text, el('a', { href: '#/trackers' }, 'Choose trackers'));

const guarded = (view) => {
  const off = offNote(ALL_OFF);
  const element = el('div', {}, off, view.element);
  return {
    element,
    show(data) {
      off.hidden = data.on.length > 0;
      view.element.hidden = !data.on.length;
      if (data.on.length) view.show(data);
    },
  };
};

// Answers true once saved. A refused name is said after the refresh, which would otherwise clear it.
async function savePerson(change, refresh) {
  let problem;
  const saved = await saveThenRefresh(() => changeTracker(PERSON.id, (records) => {
    const planned = planPerson(records, change, localDate(), crypto.randomUUID());
    problem = planned.error;
    return planned.writes ?? [];
  }), refresh, SAVE_FAILED, LOAD_FAILED);
  if (problem) say(problem);
  return saved && !problem;
}

function nameForm(value, buttons, save) {
  const name = el('input', { type: 'text', maxLength: PERSON_NAME_LIMIT, autocomplete: 'off', value });
  const form = el('form', { className: 'due-form', noValidate: true },
    field('Name', name), el('div', { className: 'actions' }, ...buttons));
  let saving = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    await save(name.value, form);
    saving = false;
  };
  return form;
}

const lineItem = (name, ...details) => el('li', {}, name,
  ...details.filter(Boolean).map((detail) => el('span', { className: 'detail' }, detail)));

const itemName = (name) => el('span', { className: 'item-name' }, name);

const lastSeenText = (date) => date && `Last seen ${fullDate(date)}`;

function listView(refresh) {
  const heading = el('h2', { tabIndex: -1 }, 'People');
  const list = el('ul', { className: 'due-items' });
  const empty = note('No people yet.');
  const add = nameForm('', [el('button', { type: 'submit', 'aria-label': 'Add person' }, 'Add')], async (name, form) => {
    if (await savePerson({ name }, refresh) && form.querySelector('input').value === name) form.reset();
  });
  const sections = PEOPLE_TRACKERS.filter(({ type }) => type === 'due')
    .map((tracker) => ({ tracker, ...dueSection(tracker, refresh) }));
  const element = el('div', {}, heading, list, empty,
    el('details', {}, el('summary', { 'aria-label': 'Add a person' }, 'Add'), add),
    ...sections.map((section) => section.element));
  return {
    element,
    show({ on, records }) {
      const today = localDate();
      const people = personList(records);
      empty.hidden = people.length > 0;
      reconcile(list, people.map(({ id, name }) => {
        const seen = lastSeenText(lastSeen(records, id, today));
        const next = nextDate(records, id, today);
        const details = [seen, next && `Next: ${next.label}, ${fullDate(next.date)}`];
        return {
          key: id,
          signature: JSON.stringify([name, details]),
          build: () => lineItem(el('a', { href: `${PEOPLE_HASH}/person/${encodeURIComponent(id)}` }, name), ...details),
        };
      }), heading);
      showPeople(element, records);
      for (const section of sections) {
        section.element.hidden = !on.includes(section.tracker);
        section.show(records);
      }
    },
  };
}

const span = ({ date, end }) => (end && end !== date ? `${fullDate(date)} to ${fullDate(end)}` : fullDate(date));

function personDetails(records, personId, today) {
  const people = personList(records);
  const row = (item, kind) => lineItem(itemName(item.record.value.name),
    [kind, span(item), withText(item.record.value.people, people)].filter(Boolean).join(', '));
  const block = (title, rows) => (rows.length ? [el('h2', {}, title), el('ul', { className: 'due-items' }, ...rows)] : []);
  const seen = lastSeenText(lastSeen(records, personId, today));
  const { catchUps, dates, events } = comingFor(records, personId, today);
  const past = pastFor(records, personId, today);
  return [
    ...(seen ? [el('p', {}, seen)] : []),
    ...block('Next catch-up', catchUps.slice(0, 1).map((item) => row(item))),
    ...block('Important dates', dates.map((item) => row(item))),
    ...block('Coming events', events.map((item) => row(item))),
    ...block('Past events and catch-ups', past.slice(0, PAST_LIMIT)
      .map((item) => row(item, item.record.trackerId === EVENT.id ? 'Event' : 'Catch-up'))),
    ...(past.length > PAST_LIMIT ? [el('p', { className: 'hint' }, `Only the newest ${PAST_LIMIT} are shown.`)] : []),
  ];
}

function personView(itemId, refresh) {
  let person;
  const title = el('h2', { className: 'person-name' });
  const edit = button('Edit', showForm);
  const remove = twoStep({
    action: 'remove person', trigger: 'Remove', confirm: 'Remove', className: 'remove',
    question: 'Remove this person? Their dates and events stay.',
    run: () => saveThenRefresh(() => changeTracker(PERSON.id, (records) => planRemovePerson(records, person.id)),
      refresh, SAVE_FAILED, LOAD_FAILED),
  });
  const actions = el('div', { className: 'actions' }, edit, remove);
  const body = el('div', {});

  function showForm() {
    const close = () => {
      form.replaceWith(actions);
      edit.focus();
    };
    const form = nameForm(person.name, [
      el('button', { type: 'submit', 'aria-label': `Save ${person.name}` }, 'Save'),
      button('Cancel', close, { 'aria-label': `Cancel editing ${person.name}` }),
    ], async (name) => {
      if (await savePerson({ id: person.id, name }, refresh) && form.isConnected) close();
    });
    actions.replaceWith(form);
    form.querySelector('input').focus();
  }

  return {
    element: el('div', {}, title, actions, body),
    show({ records }) {
      person = personList(records).find(({ id }) => encodeURIComponent(id) === itemId);
      if (!person) return replaceHash(PEOPLE_HASH);
      title.textContent = person.name;
      edit.setAttribute('aria-label', `Edit ${person.name}`);
      remove.querySelector('button').setAttribute('aria-label', `Remove ${person.name}`);
      body.replaceChildren(...personDetails(records, person.id, localDate()));
    },
  };
}

function timeView({ monthCalendar }) {
  const element = el('div', {});
  return {
    element,
    show({ on, records }) {
      if (!on.includes(TIME)) return element.replaceChildren(offNote(TIME_OFF));
      const today = localDate();
      const people = personList(records);
      const days = peopleDays(records, today);
      const namesOn = (date) => namesOf(days.get(date)?.ids, people).join(', ');
      element.replaceChildren(...monthCalendar(TIME, readingsOf(records, TIME.id, today), today, namesOn));
    },
  };
}

function groupBlocks(records, today, optionTable) {
  const readings = readingsOf(records, TIME.id, today);
  const hasGroup = (group) => (date) => Boolean(readings.get(date)?.includes(group));
  const usual = (group) => {
    const weekdays = usualWeekdays(readings, today, hasGroup(group));
    if (!weekdays) return 'Usual days appear after 4 weeks of readings.';
    return weekdaysText(weekdays) || 'No usual days';
  };
  const last = (group) => {
    const date = lastDate(new Map([...readings].filter(([, groups]) => groups.includes(group))));
    return date ? fullDate(date) : 'No readings yet';
  };
  return [
    el('h2', {}, 'Days by group'), optionTable(TIME, readings, today),
    el('h2', {}, 'Usual days'), factList(TIME.options.map((group) => [group, usual(group)])),
    el('h2', {}, 'Last time by group'), factList(TIME.options.map((group) => [group, last(group)])),
  ];
}

function patternsView({ optionTable }) {
  const element = el('div', {});
  return {
    element,
    show({ on, records }) {
      const today = localDate();
      const people = personList(records);
      const seen = (id) => {
        const date = lastSeen(records, id, today);
        return date ? fullDate(date) : 'No date yet';
      };
      element.replaceChildren(
        ...(on.includes(TIME) ? groupBlocks(records, today, optionTable) : [offNote(TIME_OFF)]),
        el('h2', {}, 'Last time by person'),
        people.length ? factList(people.map(({ id, name }) => [name, seen(id)])) : note('No people yet.'));
    },
  };
}

// The month calendar and option table are handed in, because trackerpage.js imports this module.
export const peoplePages = (shared) => ({
  load,
  pages: [
    { path: '', label: 'People', view: (refresh) => guarded(listView(refresh)) },
    { path: 'time', label: 'Time', view: () => guarded(timeView(shared)) },
    { path: 'patterns', label: 'Patterns', view: () => guarded(patternsView(shared)) },
    { path: 'person', backPath: '', itemView: (itemId, refresh) => guarded(personView(itemId, refresh)) },
  ],
});
