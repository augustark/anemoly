import { el, button, field, say, saveChange, saveThenRefresh, saveWithUndo, undoToast, replaceHash } from './ui.js';
import { putEntry, changeLinked, entriesOfTrackers } from './store.js';
import { openMenu } from './menu.js';
import { peopleFold, setPeople } from './peoplepicker.js';
import { iconButton } from './noterow.js';
import { saveEntry } from './journalpage.js';
import { JOURNAL, JOURNAL_LIMIT, entriesAbout, entryText } from './journal.js';
import { doneButton } from './duepage.js';
import { isOpen, dueValue, reminderChoices, REPEATS, DUE_NAME_LIMIT, DUE_NOTE_LIMIT, fullDate } from './due.js';
import { trackerHash } from './trackerpage.js';
import { TRACKERS, AMOUNT_RULES, parseNumber, localDate, shiftDay, dateLabel } from './trackers.js';
import {
  EVENT, EVENT_NAME_LIMIT, PLACE_LIMIT, EVENT_NOTE_LIMIT, EARLIEST_EVENT_DATE,
  eventValue, eventProblem, occurrences, splitEvent,
} from './events.js';

export const CALENDAR_HASH = '#/calendar';
const SAVE_FAILED = "Couldn't save that. Try again.";
const DUE_TYPE_NAMES = {
  checkups: 'Checkup', 'catch-ups': 'Catch-up', 'important-dates': 'Important date', 'home-maintenance': 'Home maintenance',
  bills: 'Bill', cleaning: 'Cleaning', expirations: 'Expiration',
};
const TRACKER_LINK_NAMES = { bills: 'All bills', checkups: 'All checkups', 'catch-ups': 'People', 'important-dates': 'People' };
const TIMED_TRACKERS = ['checkups', 'catch-ups', 'cleaning', 'home-maintenance'];

const dueTrackers = () => TRACKERS.filter((tracker) => tracker.type === 'due');
const typeName = (tracker) => DUE_TYPE_NAMES[tracker.id] ?? tracker.label;
export const dateHash = (id, date) => `${CALENDAR_HASH}/date/${encodeURIComponent(id)}/${date}`;

const group = (title, ...children) => el('div', { className: 'card form-group' }, el('h2', {}, title), ...children);
const input = (type, value = '', more = {}) => el('input', { type, value, ...more });
const textarea = (value, maxLength, rows = 2) => el('textarea', { value: value ?? '', maxLength, rows });
const select = (choices, chosen = '') => {
  const node = el('select', {}, ...choices.map(([value, text]) => el('option', { value }, text)));
  node.value = chosen;
  return node;
};

function reminderSelect(time, chosen) {
  const node = el('select', {});
  const show = (hasTime, value) => {
    node.replaceChildren(...[['', 'No reminder'], ...Object.entries(reminderChoices(hasTime))]
      .map(([key, text]) => el('option', { value: key }, text)));
    node.value = value;
    if (!node.value) node.value = '';
  };
  show(time.value, chosen ?? '');
  time.addEventListener('change', () => show(time.value, node.value));
  return node;
}

function eventFields({ record, date, lastDay, time, endTime, people }) {
  const value = record?.value ?? {};
  const first = input('date', record?.date ?? date, { min: EARLIEST_EVENT_DATE });
  const last = input('date', value.endDate ?? (lastDay > date ? lastDay : ''), { min: EARLIEST_EVENT_DATE });
  const name = textarea(value.name, EVENT_NAME_LIMIT);
  const start = input('time', value.time ?? time ?? '');
  const end = input('time', value.endTime ?? endTime ?? '');
  const repeat = select([['', "Doesn't repeat"], ...Object.keys(REPEATS).map((key) => [key, `Every ${key}`])], value.repeat);
  const until = input('date', value.until ?? '');
  const reminder = reminderSelect(start, value.reminder);
  const place = input('text', value.place ?? '', { maxLength: PLACE_LIMIT });
  const note = textarea(value.note, EVENT_NOTE_LIMIT);
  const who = peopleFold('People', 'People');
  const untilField = field('Until', until);
  const showUntil = () => { untilField.hidden = !repeat.value; };
  repeat.addEventListener('change', showUntil);
  showUntil();
  who.show(value.people ?? people);
  return {
    who,
    nodes: [
      field('What is happening?', name),
      group('When', field(repeat.value ? 'First date' : 'Date', first), field('Last day (optional)', last),
        field('Time', start), field('Ends', end), field('Repeat', repeat), untilField, field('Reminder', reminder)),
      who.element,
      group('Details', field('Place (optional)', place), field('Note (optional)', note)),
    ],
    read() {
      const day = first.value;
      const overnight = start.value && end.value && end.value <= start.value && !last.value && day;
      const next = eventValue({
        name: name.value,
        endDate: overnight ? shiftDay(day, 1) : last.value,
        time: start.value,
        endTime: end.value,
        repeat: repeat.value,
        until: repeat.value ? until.value : '',
        people: who.chosen(),
        place: place.value,
        note: note.value,
        reminder: reminder.value,
        skipped: value.skipped,
      }, day);
      const problem = !name.value.trim() ? 'Write a name first.' : !day ? 'Choose a date.' : eventProblem(next, day);
      return { problem, date: day, value: next };
    },
  };
}

function dueFields(tracker, { record, date, time: startTime, people }) {
  const value = record?.value ?? {};
  const name = textarea(value.name, DUE_NAME_LIMIT);
  const when = input('date', record?.date ?? date, { min: EARLIEST_EVENT_DATE });
  const hasTime = TIMED_TRACKERS.includes(tracker.id);
  const time = input('time', value.time ?? (hasTime ? startTime ?? '' : ''));
  const repeat = select([['', "Doesn't repeat"], ...Object.keys(REPEATS).map((key) => [key, `Every ${key}`])], value.repeat);
  const reminder = reminderSelect(time, value.reminder);
  const amount = input('text', value.amount ?? '', { inputMode: 'decimal' });
  const note = textarea(value.note, DUE_NOTE_LIMIT);
  const cost = input('text', value.cost ?? '', { inputMode: 'decimal' });
  const who = peopleFold('People', 'People');
  who.show(value.people ?? people);
  return {
    who,
    nodes: [
      field('What is it?', name),
      group('When', field(tracker.yearly ? 'Date' : 'Due', when),
        ...(tracker.yearly ? [el('p', { className: 'muted' }, 'It comes back every year.')] : []),
        ...(hasTime ? [field('Time', time)] : []),
        ...(tracker.yearly || tracker.noRepeat ? [] : [field('Repeat', repeat)]),
        field('Reminder', reminder)),
      ...(tracker.hasAmount ? [field('Amount', amount)] : []),
      ...(tracker.hasPeople ? [who.element] : []),
      ...(tracker.hasNote ? [field('Note (optional)', note)] : []),
      ...(tracker.hasCost ? [field('Cost (optional)', cost)] : []),
    ],
    read() {
      const fallback = tracker.phrase === 'catchUp' ? who.chosenNames().join(', ') : '';
      const text = name.value.trim() || (fallback.length <= DUE_NAME_LIMIT ? fallback : '');
      const money = amount.value.trim() ? parseNumber(amount.value, AMOUNT_RULES) : {};
      const spent = cost.value.trim() ? parseNumber(cost.value, AMOUNT_RULES) : {};
      const problem = !text ? 'Write a name first.' : !when.value ? 'Choose a date.' : money.error ?? spent.error;
      return {
        problem,
        date: when.value,
        fields: {
          name: text, repeat: repeat.value, amount: money.value, people: who.chosen(),
          note: note.value, time: time.value, reminder: reminder.value, cost: spent.value ?? '',
        },
      };
    },
  };
}

function formElement(fields, buttonText, submit) {
  const form = el('form', { noValidate: true }, ...fields.nodes, el('button', { className: 'main', type: 'submit' }, buttonText));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if ([...form.querySelectorAll('input')].some((node) => node.validity.badInput)) {
      say('Finish or clear the date or time.');
      return;
    }
    const result = fields.read();
    if (result.problem) say(result.problem);
    else submit(result);
  });
  return form;
}

function showHead(ctx, title, actions = []) {
  ctx.header({ title, back: true, actions });
}

export function addPage(ctx, prefill) {
  setPeople(ctx.data.records);
  showHead(ctx, 'Add a date');
  const date = prefill.date ?? ctx.day;
  const lastDay = prefill.lastDay ?? ctx.lastDay;
  const kind = select([[EVENT.id, EVENT.label], ...dueTrackers().map((tracker) => [tracker.id, typeName(tracker)])], EVENT.id);
  const slot = el('div', {});
  const paint = () => {
    const tracker = dueTrackers().find(({ id }) => id === kind.value);
    const fields = tracker
      ? dueFields(tracker, { date, time: prefill.time, people: prefill.people })
      : eventFields({ date, lastDay, time: prefill.time, endTime: prefill.endTime, people: prefill.people });
    slot.replaceChildren(formElement(fields, 'Add', (result) => add(ctx, tracker, result)));
  };
  kind.addEventListener('change', paint);
  paint();
  ctx.host.replaceChildren(group('What kind', field('Add to', kind)), slot);
}

async function add(ctx, tracker, { date, value, fields }) {
  const id = crypto.randomUUID();
  const back = () => {
    ctx.select(date, date);
    replaceHash(CALENDAR_HASH);
  };
  const record = tracker
    ? { id, trackerId: tracker.id, date, value: dueValue(fields, date) }
    : { id, trackerId: EVENT.id, date, value };
  if (!await saveChange(() => putEntry(record), back)) return;
  undoToast(`Added for ${dateLabel(date, ctx.today)}.`, () => saveThenRefresh(
    () => changeLinked(id, (current) => (current ? [{ ...current, value: null, deleted: true }] : [])),
    () => ctx.refresh(), SAVE_FAILED, SAVE_FAILED));
}

const loadRecords = (trackerId) => () => entriesOfTrackers([trackerId]);

function removeRecord(ctx, record, message) {
  saveWithUndo(message, () => changeLinked(record.id, (current) => (current && !current.deleted
    ? [{ ...current, value: null, deleted: true }]
    : [])), loadRecords(record.trackerId), () => ctx.refresh(), () => replaceHash(CALENDAR_HASH));
}

function occurrenceOf(record, routeDate, today) {
  if (!record.value.repeat) return record.date;
  const all = occurrences(record, record.date, shiftDay(today > routeDate ? today : routeDate, 800)).map(({ start }) => start);
  return all.find((start) => start === routeDate) ?? all.find((start) => start >= today) ?? all.at(-1) ?? record.date;
}

function splitAt(ctx, record, start, later) {
  const newId = crypto.randomUUID();
  const write = () => changeLinked(record.id, (current) => (current && !current.deleted
    ? splitEvent(current, start, { later }, newId)
    : []));
  saveThenRefresh(write, () => {
    say(later ? 'Only this and later dates change now.' : `Only ${dateLabel(start, ctx.today)} changes now.`);
    location.hash = dateHash(newId, start);
  }, SAVE_FAILED, SAVE_FAILED);
}

function dropDates(ctx, record, start, later, message) {
  saveWithUndo(message, () => changeLinked(record.id, (current) => (current && !current.deleted
    ? [splitEvent(current, start, { later })[0]]
    : [])), loadRecords(record.trackerId), () => ctx.refresh(), () => replaceHash(CALENDAR_HASH));
}

function menuItems(ctx, record, start) {
  if (record.trackerId !== EVENT.id || !record.value.repeat) {
    const message = record.value.repeat ? 'Removed, with all its dates.' : 'Removed.';
    return [{ name: 'Remove', isDanger: true, run: () => removeRecord(ctx, record, message) }];
  }
  const day = dateLabel(start, ctx.today);
  return [
    { name: `Change only ${day}`, run: () => splitAt(ctx, record, start, false) },
    { name: `Remove only ${day}`, isDanger: true, run: () => dropDates(ctx, record, start, false, 'Removed for that day.') },
    { name: 'Remove it and later ones', isDanger: true, run: () => dropDates(ctx, record, start, true, 'Removed, with the later ones.') },
    { name: 'Remove all', isDanger: true, run: () => removeRecord(ctx, record, 'Removed, with all its dates.') },
  ];
}

function journalGroup(ctx, record, start) {
  const entries = entriesAbout(ctx.data.journal, record, start);
  const text = textarea('', JOURNAL_LIMIT, 4);
  const writing = el('form', { hidden: true }, field(`About ${dateLabel(start, ctx.today)}`, text),
    el('button', { type: 'submit' }, 'Save'));
  const open = button('Write in Journal', () => {
    writing.hidden = false;
    open.hidden = true;
    text.focus();
  });
  writing.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!text.value.trim()) {
      say('Write something first.');
      return;
    }
    let problem;
    saveThenRefresh(
      async () => { problem = await saveEntry({ date: start, text: text.value, event: record.id }, crypto.randomUUID()); },
      () => { if (!problem) ctx.refresh(); say(problem ?? 'Saved to Journal.'); }, SAVE_FAILED, SAVE_FAILED);
  });
  return group(JOURNAL.label,
    ...(entries.length
      ? entries.map((entry) => el('p', { className: 'journal-text' }, entryText(entry.value)))
      : [el('p', { className: 'muted' }, `Nothing written about ${dateLabel(start, ctx.today)} yet.`)]),
    open, writing);
}

export function itemPage(ctx, { id, date }) {
  setPeople(ctx.data.records);
  const record = ctx.data.records.find((entry) => entry.id === id && !entry.deleted);
  const tracker = dueTrackers().find((entry) => entry.id === record?.trackerId);
  if (!record || (!tracker && record.trackerId !== EVENT.id)) {
    replaceHash(CALENDAR_HASH);
    return;
  }
  const start = tracker ? record.date : occurrenceOf(record, date, ctx.today);
  const more = iconButton('more', 'More', () => openMenu(more, { label: 'More', groups: [menuItems(ctx, record, start)] }));
  showHead(ctx, tracker ? typeName(tracker) : EVENT.label, [more]);

  const fields = tracker ? dueFields(tracker, { record }) : eventFields({ record, date: record.date, lastDay: record.date });
  const form = formElement(fields, 'Save', (result) => saveThenRefresh(
    () => changeLinked(record.id, (current) => (current && !current.deleted
      ? [{ ...current, date: result.date, value: tracker ? dueValue(result.fields, result.date, current.value) : result.value }]
      : [])),
    () => { ctx.select(result.date, result.date); replaceHash(CALENDAR_HASH); say('Saved.'); },
    SAVE_FAILED, SAVE_FAILED));

  const canFinish = tracker && !tracker.yearly && isOpen(record);
  const page = [];
  if (!tracker && record.value.repeat) page.push(el('p', { className: 'muted' }, 'Changes here apply to every date of this event.'));
  const before = tracker && ctx.data.records.find((other) => !other.deleted && other.value?.nextId === record.id && other.value.doneOn);
  if (before) {
    page.push(el('p', { className: 'muted' }, `Last ${tracker.id === 'bills' ? 'paid' : 'done'} ${fullDate(before.value.doneOn)}`));
  }
  if (canFinish) {
    page.push(el('p', {}, doneButton({ record, tracker, date: record.date }, () => { replaceHash(CALENDAR_HASH); say('Done.'); })));
  }
  page.push(form);
  if (!tracker && ctx.data.hasJournal && start <= localDate()) page.push(journalGroup(ctx, record, start));
  if (tracker && TRACKER_LINK_NAMES[tracker.id]) {
    page.push(el('div', { className: 'set-apart' }, el('a', { href: trackerHash(tracker.id) }, TRACKER_LINK_NAMES[tracker.id])));
  }
  ctx.host.replaceChildren(...page);
}
