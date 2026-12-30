import { localDate, shiftDay, dayLabel, nearLabel } from './trackers.js';
import { addMonths, monthStart, nextAnniversary, isOpen } from './due.js';
import { EVENT, occurrences } from './events.js';
import { readingsOf, usualWeekdays, daysPerWeek, lastDate } from './facts.js';
import { WEEKDAYS, weekOrder, startOfWeek } from './workout.js';
import {
  PERSON, PEOPLE_DETAILS, PEOPLE_TRACKERS, PERSON_NAME_LIMIT, personList, planPerson, planRemovePerson, peopleDays,
  planNames, planClearingGroups, toggled, lastSeen, comingFor, pastFor,
} from './people.js';
import { doneButton } from './duepage.js';
import { dateHash } from './calendardate.js';
import { prefillDate } from './calendarpage.js';
import {
  el, button, note, isOn, saveChange, saveWithUndo, setPageAdd, replaceHash, redrawPage, offNote, guarded, paneLink,
} from './ui.js';
import { entriesOfTrackers, getSettings, changeTracker, changeTrackers, readingId } from './store.js';
import { textInput } from './planspage.js';
import { moreButton } from './habitparts.js';
import {
  section, small, monthWord, facts, inlineReading, foldRow, doneToggle, titleAction, monthCountsTable,
} from './trackerparts.js';

const PEOPLE_HASH = '#/tracker/people';
const PAST_LIMIT = 20;
// Long enough to hold the next date of a yearly repeat.
const MONTHS_AHEAD = 13;
const ALL_OFF = 'Time with people, Catch-ups and Important dates are off. ';
const TIME_OFF = 'Time with people is off. ';

const [TIME] = PEOPLE_TRACKERS;

const personHash = (id) => `${PEOPLE_HASH}/person/${encodeURIComponent(id)}`;
const offersPerson = () => setPageAdd('Add a person', () => { location.hash = personHash('new'); });
const dayCount = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;

async function load() {
  const settings = await getSettings();
  const on = PEOPLE_TRACKERS.filter((tracker) => isOn(tracker, settings));
  const off = PEOPLE_TRACKERS.filter((tracker) => !on.includes(tracker)).flatMap(({ id, namesId }) => [id, namesId]);
  const records = await entriesOfTrackers([
    PERSON.id, PEOPLE_DETAILS.id, EVENT.id, ...PEOPLE_TRACKERS.map(({ id }) => id),
  ]);
  return { on, records: records.filter(({ trackerId }) => !off.includes(trackerId)) };
}

// Resolves to whether it was saved. A refused name is said after the refresh, which would otherwise clear it.
async function savePerson(change, newId, refresh) {
  return saveChange(async () => {
    let problem;
    await changeTracker(PERSON.id, (records) => {
      const planned = planPerson(records, change, localDate(), newId);
      problem = planned.error;
      return planned.writes ?? [];
    });
    return problem;
  }, refresh);
}

function seenText(records, id, today) {
  const date = lastSeen(records, id, today);
  if (!date) return 'Not seen yet';
  const label = dayLabel(date, today);
  return `Seen ${['Today', 'Yesterday'].includes(label) ? label.toLowerCase() : label}`;
}

const rows = (items) => el('ul', { className: 'entry-rows' }, ...items);

const row = (name, details, side) => el('li', {},
  el('div', { className: 'what' }, name, ...details.filter(Boolean).map((line) => el('span', { className: 'detail' }, line))),
  ...(side ? [side] : []));

const trackerOf = (record) => PEOPLE_TRACKERS.find(({ id }) => id === record.trackerId);
const KINDS = { [EVENT.id]: 'Event', 'catch-ups': 'Catch-up', 'important-dates': 'Important date' };
const kindOf = (record) => KINDS[record.trackerId];

// A date as a row that opens it. A catch-up that is due has Done.
const side = (text) => el('span', { className: 'row-side' }, text);

// With a kind the day sits at the right and the kind under the name.
function dateRow({ record, date }, today, refresh, kind) {
  const link = el('a', { className: 'open-row', href: dateHash(record.id, date) }, record.value.name);
  const isDue = record.trackerId === 'catch-ups' && !record.value.doneOn && date <= today;
  const day = nearLabel(date, today);
  if (isDue) return row(link, [day], doneButton({ record, tracker: trackerOf(record) }, refresh));
  return row(link, [kind ?? day], kind ? side(day) : null);
}

function comingUp(records, today) {
  const live = (trackerId) => records.filter((record) => record.trackerId === trackerId && !record.deleted);
  return [
    ...live('catch-ups').filter(isOpen).map((record) => ({ record, date: record.date })),
    ...live('important-dates').map((record) => ({ record, date: nextAnniversary(record.date, today) })),
    ...live(EVENT.id).filter(({ value }) => value.people?.length).flatMap((record) => {
      const until = addMonths(record.date > today ? record.date : today, MONTHS_AHEAD);
      const [next] = occurrences(record, today, until);
      return next ? [{ record, date: next.start }] : [];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.record.value.name.localeCompare(b.record.value.name));
}

function listView(refresh) {
  const element = el('div', {});
  return {
    element,
    show({ records }) {
      offersPerson();
      const today = localDate();
      const people = personList(records);
      const coming = comingUp(records, today);
      element.replaceChildren(
        ...(coming.length ? [section('Coming up', rows(coming.map((item) => dateRow(item, today, refresh, kindOf(item.record)))))] : []),
        section('Everyone', people.length
          ? rows(people.map(({ id, name }) => row(el('a', { className: 'open-row', href: personHash(id) }, name), [], side(seenText(records, id, today)))))
          : note('No people yet. The + button adds one.')));
    },
  };
}

function personDates(records, personId, today, refresh) {
  const { catchUps, dates, events } = comingFor(records, personId, today);
  const past = pastFor(records, personId, today);
  const block = (title, items) => (items.length ? [section(title, rows(items))] : []);
  const blocks = [
    ...block('Next catch-up', catchUps.slice(0, 1).map((item) => dateRow(item, today, refresh))),
    ...block('Important dates', dates.map((item) => dateRow(item, today, refresh))),
    ...block('Coming events', events.map((item) => dateRow(item, today, refresh))),
    ...block('Past events and catch-ups', past.slice(0, PAST_LIMIT).map((item) => dateRow(item, today, refresh))),
  ];
  return [
    ...(blocks.length ? blocks : [note('No dates yet. The + button adds one.')]),
    ...(past.length > PAST_LIMIT ? [small(`Only the newest ${PAST_LIMIT} are shown.`)] : []),
  ];
}

// The name saves as it is changed. A new person is kept once there is one.
function personView(itemId, refresh) {
  let id = itemId === 'new' ? null : decodeURIComponent(itemId);
  const name = textInput({ maxLength: PERSON_NAME_LIMIT, placeholder: 'Name', 'aria-label': 'Name', className: 'name-title' });
  const seen = el('p', { className: 'muted small' });
  const body = el('div', {});
  let more;
  const element = el('div', {}, name, seen, body);
  let shownName = '';

  name.onchange = async () => {
    const newId = id ?? crypto.randomUUID();
    if (await savePerson({ ...(id && { id }), name: name.value }, newId, async () => {
      if (!id) id = newId;
      await refresh();
    })) return;
    name.value = shownName;
  };

  const groups = () => [[{
    name: 'Remove',
    isDanger: true,
    run: () => saveWithUndo(`${shownName} removed. Their dates stay.`,
      () => changeTracker(PERSON.id, (records) => planRemovePerson(records, id)).then(() => {}),
      () => entriesOfTrackers([PERSON.id]), redrawPage),
  }]];

  return {
    element,
    show({ records }) {
      const today = localDate();
      const person = personList(records).find((candidate) => candidate.id === id);
      document.getElementById('tracker-title').textContent = person ? 'Person' : 'Add a person';
      // Removed, or an address that leads nowhere. A new person not yet saved has no record either.
      if (!person && id && (shownName || itemId !== 'new')) return replaceHash(PEOPLE_HASH);
      seen.hidden = !person;
      body.hidden = !person;
      if (!person) {
        offersPerson();
        return undefined;
      }
      if (name.value === shownName) name.value = person.name;
      shownName = person.name;
      more ??= titleAction(moreButton(person.name, groups)) ?? true;
      setPageAdd('Add a date', () => {
        prefillDate({ people: [id] });
        location.hash = '#/calendar/add';
      });
      seen.textContent = seenText(records, id, today).replace(/^Seen/, 'Last seen');
      body.replaceChildren(...personDates(records, id, today, refresh));
      return undefined;
    },
  };
}

function weekGrid(readings, today) {
  const first = startOfWeek(today);
  const week = Array.from({ length: 7 }, (_, index) => shiftDay(first, index));
  const count = week.filter((date) => readings.has(date)).length;
  return el('div', { className: 'day-grid habit-grid', role: 'img', 'aria-label': `Days with each group this week, ${count} with time together` },
    el('span', {}), ...weekOrder().map((day) => el('b', {}, WEEKDAYS[day][0])),
    ...TIME.options.flatMap((group) => [el('span', {}, group),
      ...week.map((date) => el('i', { className: readings.get(date)?.includes(group) ? 'yes' : '' }))]));
}

function timeView({ monthCalendar }, refresh) {
  const element = el('div', {});
  let month;

  const toggleGroup = (group, today) => saveChange(async () => {
    await changeTrackers([TIME.id, PEOPLE_DETAILS.id], (records) => {
      const id = readingId(TIME, today);
      const chosen = toggled(records.find((record) => record.id === id && !record.deleted)?.value ?? [], group);
      const value = TIME.options.filter((option) => chosen.includes(option));
      return value.length ? [{ id, trackerId: TIME.id, date: today, value }] : planClearingGroups(TIME, today, records);
    });
  }, refresh);

  const toggleName = (personId, today) => saveChange(async () => {
    await changeTracker(PEOPLE_DETAILS.id, (records) => planNames(today, records, (ids) => toggled(ids, personId)));
  }, refresh);

  const pressed = (text, isPressed, run, label) => {
    const node = button(text, run, { 'aria-pressed': String(isPressed), 'aria-label': label ?? text });
    node.dataset.key = label ?? text;
    return node;
  };

  return {
    element,
    show({ on, records }) {
      offersPerson();
      if (!on.includes(TIME)) return element.replaceChildren(offNote(TIME_OFF));
      const today = localDate();
      const people = personList(records);
      const readings = readingsOf(records, TIME.id, today);
      const days = peopleDays(records, today);
      const groups = readings.get(today) ?? [];
      const inMonth = [...readings.keys()].filter((date) => monthStart(date) === monthStart(today)).length;
      const focused = element.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      month ??= foldRow('Earlier days');
      month.replaceChildren(month.firstChild, ...monthCalendar(TIME, readings, today,
        (date) => personList(records).filter(({ id }) => days.get(date)?.ids.includes(id)).map(({ name }) => name).join(', ')));
      element.replaceChildren(
        inlineReading(dayCount(inMonth), `in ${monthWord(today)}`),
        section('Today', rows(TIME.options.map((group) => row(el('span', {}, group), [],
          doneToggle(pressed('Done', groups.includes(group), () => toggleGroup(group, today), `${group}: done`)))))),
        ...(groups.length && people.length ? [el('section', { className: 'card' }, el('h2', {}, 'With (optional)'),
          el('div', { className: 'chips', role: 'group', 'aria-label': 'With' },
            ...people.map(({ id, name }) => pressed(name, Boolean(days.get(today)?.ids.includes(id)), () => toggleName(id, today)))))] : []),
        section('This week', weekGrid(readings, today), small('Filled: time together.')),
        month);
      if (focused) element.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
      return undefined;
    },
  };
}

function groupBlocks(records, today) {
  const readings = readingsOf(records, TIME.id, today);
  const hasGroup = (group) => (date) => Boolean(readings.get(date)?.includes(group));
  const daysWith = (group) => new Map([...readings].filter(([, groups]) => groups.includes(group)));
  const usual = (group) => {
    const weekdays = usualWeekdays(readings, today, hasGroup(group));
    if (!weekdays) return [group, '', 'After 4 weeks of readings'];
    const perWeek = Math.round(daysPerWeek(daysWith(group), today) ?? 0);
    const often = weekdays.map((day) => WEEKDAYS[day]).join(', ');
    return [group, perWeek ? `${dayCount(perWeek)} a week` : 'Under 1 day a week', often ? `Most often ${often}` : 'No usual weekday'];
  };
  const last = (group) => {
    const date = lastDate(daysWith(group));
    return date ? nearLabel(date, today) : 'Not yet';
  };
  return [
    section('Days by group', monthCountsTable(TIME, readings, today)),
    section('Usual days', facts(TIME.options.map(usual))),
    section('Last seen, by group', facts(TIME.options.map((group) => [group, last(group)]))),
  ];
}

function patternsView() {
  const element = el('div', {});
  return {
    element,
    show({ on, records }) {
      offersPerson();
      const today = localDate();
      const people = personList(records);
      const seen = (id) => {
        const date = lastSeen(records, id, today);
        return date ? nearLabel(date, today) : 'Not yet';
      };
      element.replaceChildren(
        ...(on.includes(TIME) ? groupBlocks(records, today) : [offNote(TIME_OFF)]),
        section('Last seen, by person', people.length
          ? facts(people.map(({ id, name }) => [name, seen(id)])) : note('No people yet.')));
    },
  };
}

// Everyone at the left, one of them in the middle and the time with people at the right.
const widePage = (shared) => (refresh, itemId) => {
  const time = timeView(shared, refresh);
  const patterns = el('div', {});
  const timeCard = section('Time with people', time.element, patterns);
  const coming = el('section', {});
  let person;
  let shownId;
  return (data) => {
    if (!data.on.length) return { list: [], main: [offNote(ALL_OFF)] };
    const { on, records } = data;
    const today = localDate();
    const people = personList(records);
    const chosen = itemId ?? people[0]?.id;
    if (chosen !== undefined && !person) {
      shownId = chosen === 'new' ? undefined : decodeURIComponent(chosen);
      person = personView(chosen, refresh);
    }
    time.show(data);
    patterns.replaceChildren(...(on.includes(TIME) ? groupBlocks(records, today) : []));
    person?.show(data);
    document.getElementById('tracker-title').textContent = 'People';
    const next = comingUp(records, today);
    coming.replaceChildren(...(next.length ? [el('h2', {}, 'Coming up'), rows(next.map((item) => dateRow(item, today, refresh, kindOf(item.record))))] : []));
    return {
      list: [
        ...people.map(({ id, name }) => paneLink(personHash(id), name, [seenText(records, id, today)], id === shownId)),
        el('a', { className: 'button', href: personHash('new') }, 'Add a person'),
      ],
      main: [person ? person.element : note('No people yet.'), coming],
      side: [timeCard],
    };
  };
};

// The month calendar is handed in, because trackerpage.js imports this module.
export const peoplePages = (shared) => ({
  load,
  wide: widePage(shared),
  items: 'People',
  pages: [
    { path: '', label: 'People', view: (refresh) => guarded(listView(refresh), ALL_OFF) },
    { path: 'time', label: 'Time', view: (refresh) => guarded(timeView(shared, refresh), ALL_OFF) },
    { path: 'patterns', label: 'Patterns', view: () => guarded(patternsView(), ALL_OFF) },
    { path: 'person', backPath: '', itemView: (itemId, refresh) => guarded(personView(itemId, refresh), ALL_OFF) },
  ],
});
