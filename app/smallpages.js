// The one-page trackers: a month of ticks or choices, and the hours worked.
import { TRACKERS, DAY_DETAILS, localDate, shiftDay, dayLabel, nearLabel, parseNumber } from './trackers.js';
import { monthStart, addMonths, dayAndMonth } from './due.js';
import { WEEKDAYS, weekdaysText, inWeekOrder, startOfWeek } from './workout.js';
import { readingsOf, monthCounts, lastDate, usualWeekdays, usualValue, usualByWeekday, weekTotals } from './facts.js';
import { usualRange } from './daily.js';
import { measured } from './compare.js';
import { NOTED, detailsOn, minuteSums, planDayReading } from './daydetails.js';
import { detailFields, saveDayDetails } from './daypanel.js';
import { el, button, field, note, isOn, saveChange, setPageAdd, say, offNote, isRepeatTap } from './ui.js';
import { entriesOfTrackers, getSettings, changeTracker, saveValue } from './store.js';
import { openSheet } from './sheet.js';
import { textInput } from './planspage.js';
import {
  section, small, historyByWeek, monthWord, facts, inlineReading, foldRow, doneToggle, monthCountsTable, weekdayName, usualBand,
  weeklyCycle, comparisonBars, whole,
} from './trackerparts.js';

export const HOURS_PAGE = 'work';
export const SMALL_PAGE_IDS = ['meditation', 'medication', 'spiritual', 'helping', 'food', 'water', 'symptoms', 'leisure', HOURS_PAGE];
const FEWEST_WEEKS_FOR_USUAL = 4;
const WEEKS_COMPARED = 12;
const BAND_HOURS = 60;

const days = (count) => `${count} ${count === 1 ? 'day' : 'days'}`;

const loadFor = (tracker) => async () => ({
  records: await entriesOfTrackers([tracker.id, DAY_DETAILS.id]),
  on: isOn(tracker, await getSettings()),
});

const writeValue = (tracker, date, value, refresh) => saveChange(async () => {
  if (NOTED.includes(tracker.id)) {
    await changeTracker(DAY_DETAILS.id, (records) => planDayReading(tracker, date, value, records));
  } else await saveValue(tracker, date, value);
}, refresh);

// The control that sets one day's reading. show(value) draws what is saved.
function readingControl(tracker, save) {
  if (tracker.type === 'number') {
    const input = textInput({ inputMode: 'numeric', 'aria-label': `${tracker.label}, ${tracker.unit}` });
    input.onchange = () => {
      const { value, error } = parseNumber(input.value, tracker);
      if (error) return say(`${tracker.label}: ${error}`);
      return save(value);
    };
    return { element: field(`${tracker.label}, ${tracker.unit}`, input), show: (value) => { input.value = value ?? ''; } };
  }
  const isMany = tracker.type === 'multi';
  let saved;
  const choices = tracker.options ?? ['Done'];
  const next = (choice) => {
    if (!tracker.options) return saved ? null : true;
    if (!isMany) return saved === choice ? null : choice;
    const chosen = choices.filter((other) => (other === choice) !== Boolean(saved?.includes(other)));
    return chosen.length ? chosen : null;
  };
  const buttons = choices.map((choice) => button(choice, () => {
    if (!isRepeatTap(`${tracker.id} ${choice}`)) save(next(choice));
  }, { 'aria-label': tracker.options ? choice : `${tracker.label}: done` }));
  const isPressed = (choice) => {
    if (!tracker.options) return Boolean(saved);
    return isMany ? Boolean(saved?.includes(choice)) : saved === choice;
  };
  // A plain tick is a row with its Done; choices are chips.
  const element = tracker.options
    ? el('div', { className: 'chips', role: 'group', 'aria-label': tracker.label }, ...buttons)
    : el('ul', { className: 'entry-rows' }, el('li', {},
      el('div', { className: 'what' }, el('span', {}, tracker.label)), doneToggle(Object.assign(buttons[0], { ariaLabel: `${tracker.label}: done` }))));
  return {
    element,
    show(value) {
      saved = value;
      buttons.forEach((node, index) => node.setAttribute('aria-pressed', String(isPressed(choices[index]))));
    },
  };
}

// The reading, minutes and note of one day, updated in place.
function dayFields(tracker, date, current, refresh) {
  const control = readingControl(tracker, (value) => writeValue(tracker, date, value, refresh));
  const fields = NOTED.includes(tracker.id) && detailFields({ of: tracker.id, name: tracker.label },
    (patch) => saveChange(() => saveDayDetails(tracker.id, date, patch), refresh));
  const element = el('div', {}, control.element, ...(fields ? [fields.element] : []));
  return {
    element,
    show() {
      const { records, readings } = current();
      control.show(readings.get(date));
      if (!fields) return;
      fields.element.hidden = !readings.has(date);
      fields.show(readings.has(date) ? detailsOn(records, date, tracker.id) ?? {} : undefined);
    },
  };
}

function monthView(tracker, { calendar }) {
  return (refresh) => {
    const head = el('div', {});
    const todayHost = el('div', {});
    const foot = el('div', {});
    const monthHost = el('div', {});
    const marked = new Map();
    let records = [];
    let month;
    let todayFields;
    let sheet;

    const current = () => ({ records, readings: marked });

    function openDay(date) {
      const fields = dayFields(tracker, date, current, refresh);
      const dialog = openSheet({
        title: `${tracker.label}, ${dayLabel(date, localDate())}`,
        content: [fields.element],
        actions: [button('Close', () => dialog.close())],
      });
      sheet = fields;
      dialog.addEventListener('close', () => { sheet = undefined; });
      fields.show();
    }

    const element = el('div', {}, head, monthHost, todayHost, foot);
    return {
      element,
      parts: { head, monthHost, todayHost, foot },
      openDay,
      show(data) {
        setPageAdd();
        if (!data.on) return element.replaceChildren(offNote(`${tracker.label} is off. `));
        records = data.records;
        const today = localDate();
        const readings = readingsOf(records, tracker.id, today);
        marked.clear();
        for (const [date, value] of readings) marked.set(date, value);
        const { thisMonth, lastMonth } = monthCounts(readings, today);
        const last = lastDate(readings);
        const usual = usualWeekdays(readings, today);
        const usualAmount = tracker.type === 'number' ? usualValue(readings, today) : null;
        const lastDay = last ? dayLabel(last, today).replace(/^(Today|Yesterday)$/, (word) => word.toLowerCase()) : 'not yet';
        head.replaceChildren(inlineReading(days(thisMonth), `in ${monthWord(today)}`), ...[
          [`Last time: ${lastDay}.`, usual && (weekdaysText(usual) ? `Usually ${weekdaysText(usual)}.` : 'No usual days.')]
            .filter(Boolean).join(' '),
          usualAmount !== null && `Usually ${measured(usualAmount, tracker.unit)} on a logged day.`,
        ].filter(Boolean).map((line) => el('p', { className: 'muted' }, line)));
        if (!month) {
          month = calendar(tracker, marked, today, (date) => detailsOn(records, date, tracker.id)?.note ?? '', undefined, openDay);
          monthHost.replaceChildren(...month, small(NOTED.includes(tracker.id) ? 'Tap a day to change it, or to add minutes or a note.' : 'Tap a day to change it.'));
          todayFields = dayFields(tracker, today, current, refresh);
          todayHost.replaceChildren(section('Today', todayFields.element));
        } else month.redraw();
        todayFields.show();
        sheet?.show();
        const sums = NOTED.includes(tracker.id) ? minuteSums(records, tracker.id, readings, today) : null;
        const lastMonthStart = addMonths(monthStart(today), -1);
        foot.replaceChildren(
          section('By month', facts([
            [monthWord(today), days(thisMonth), sums?.thisMonth ? `${sums.thisMonth} min` : ''],
            [monthWord(lastMonthStart), days(lastMonth), sums?.lastMonth ? `${sums.lastMonth} min` : ''],
          ])),
          ...(tracker.options ? [section('By option', monthCountsTable(tracker, readings, today))] : []));
        return undefined;
      },
    };
  };
}

const valueText = (tracker, value) => {
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'number') return measured(value, tracker.unit);
  return value === true ? 'Done' : value;
};

function monthPage(tracker, shared) {
  return (refresh) => {
    const view = monthView(tracker, shared)(refresh);
    const { head, monthHost, todayHost, foot } = view.parts;
    const now = el('section', { className: 'now-card' }, head, todayHost);
    const month = el('section', {}, el('h2', {}, 'Days'), monthHost);
    return (data) => {
      view.show(data);
      if (!data.on) return { main: [whole(offNote(`${tracker.label} is off. `))] };
      const today = localDate();
      const items = [...readingsOf(data.records, tracker.id, today)].reverse().map(([date, value]) => {
        const { minutes, note: remark } = detailsOn(data.records, date, tracker.id) ?? {};
        return {
          date, key: date, name: dayLabel(date, today), detail: minutes && `${minutes} min`, note: remark,
          value: valueText(tracker, value), onOpen: () => view.openDay(date),
        };
      });
      return {
        main: [now, foot, month],
        side: [section('History', ...(items.length ? historyByWeek(items, (week) => days(week.length), today) : [note('No readings yet.')]))],
      };
    };
  };
}

const weekSum = (readings, start) => Array.from({ length: 7 }, (_, index) => readings.get(shiftDay(start, index)) ?? 0)
  .reduce((total, hours) => total + hours, 0);

const WEEKS_CHARTED = 4;

// The hours page in its parts, which a phone puts under each other and a wide window in cards.
function hoursParts(tracker, refresh) {
  const hoursText = (hours) => measured(hours, tracker.unit);

  function ask(date, value) {
    const input = textInput({ inputMode: 'decimal', value: value ?? '' });
    const dialog = openSheet({
      title: `${tracker.label}, ${dayLabel(date, localDate())}`,
      content: [field('Hours', input), small('Leave it empty to remove the reading.')],
      actions: [button('Save', () => {
        const parsed = parseNumber(input.value, tracker);
        if (parsed.error) return say(`${tracker.label}: ${parsed.error}`);
        dialog.close();
        return writeValue(tracker, date, parsed.value, refresh);
      }, { className: 'main' }), button('Close', () => dialog.close())],
    });
    input.focus();
  }

  function weekBand(readings, total, today) {
    const thisWeek = startOfWeek(today);
    const past = Array.from({ length: WEEKS_COMPARED }, (_, index) => weekSum(readings, shiftDay(thisWeek, -7 * (index + 1))))
      .filter(Boolean);
    const range = usualRange(past, FEWEST_WEEKS_FOR_USUAL);
    if (!range) return [];
    const to = Math.ceil(Math.max(range.high, total, BAND_HOURS) / 10) * 10;
    return [usualBand({
      to, low: range.low, high: range.high, now: total,
      text: `Usual for you: ${[...new Set([Math.round(range.low), Math.round(range.high)])].join(' to ')} hours a week`,
    })];
  }

  return ({ records }) => {
      const today = localDate();
      const readings = readingsOf(records, tracker.id, today);
      setPageAdd('Log today’s hours', () => ask(today, readings.get(today)));
      const { thisWeek, lastWeek } = weekTotals(readings, today);
      const start = startOfWeek(today);
      const week = Array.from({ length: 7 }, (_, index) => shiftDay(start, index)).filter((date) => date <= today).reverse();
      const usual = usualByWeekday(readings, today);
      const earlier = [...readings].filter(([date]) => date < start).reverse();
      const row = (date) => {
        const hours = readings.get(date);
        const label = hours === undefined ? 'Log' : 'Change';
        const control = button(label, () => ask(date, hours), { 'aria-label': `${label} hours on ${dayLabel(date, today)}` });
        return el('li', {}, el('div', { className: 'what' }, el('span', {}, nearLabel(date, today)),
          el('span', { className: 'detail' }, hours === undefined ? 'No reading' : hoursText(hours))), control);
      };
      const weeksOf = (dates) => historyByWeek(
        dates.map(([date, hours]) => ({
          date, key: date, name: dayLabel(date, today), value: hoursText(hours), onOpen: () => ask(date, hours),
        })), (items) => hoursText(items.reduce((total, { date }) => total + readings.get(date), 0)), today);
      const averages = usual?.length ? WEEKDAYS.map((name, day) => Math.round((usual.find((one) => one.day === day)?.average ?? 0) * 10) / 10) : null;
      const recent = Array.from({ length: WEEKS_CHARTED }, (_, index) => shiftDay(start, -7 * index));
      const sums = recent.map((from) => weekSum(readings, from));
      return {
        now: [
          inlineReading(hoursText(thisWeek ?? 0), 'this week'),
          ...weekBand(readings, thisWeek ?? 0, today),
          facts([['Last week', lastWeek === null ? 'No readings' : hoursText(lastWeek)]], { hasSmallUnits: true }),
        ],
        week: el('ul', { className: 'entry-rows' }, ...week.map(row)),
        usual: averages && inWeekOrder(usual.map(({ day }) => day)).map((day) => [weekdayName(day), hoursText(averages[day])]),
        usualNote: usual ? 'No usual hours yet.' : 'Usual hours appear after 4 weeks of readings.',
        usualColumns: () => weeklyCycle({
          statement: 'Your usual hours on each weekday.', values: averages, words: hoursText,
          peak: averages.indexOf(Math.max(...averages)), caption: 'The average of the last 8 weeks.',
        }),
        weeks: comparisonBars({
          from: 0, to: Math.max(...sums, 1),
          rows: recent.map((from, index) => ({ name: index ? `Week of ${dayAndMonth(from)}` : 'This week', value: sums[index], text: hoursText(sums[index]) })),
        }),
        earlier: earlier.length ? weeksOf(earlier) : null,
        all: weeksOf([...readings].reverse()),
      };
  };
}

function hoursView(tracker) {
  return (refresh) => {
    const element = el('div', {});
    const partsOf = hoursParts(tracker, refresh);
    return {
      element,
      show(data) {
        if (!data.on) return element.replaceChildren(offNote(`${tracker.label} is off. `));
        const { now, week, usual, usualNote, earlier } = partsOf(data);
        element.replaceChildren(
          ...now,
          section('This week', week),
          section('Usual by weekday', usual ? facts(usual, { hasSmallUnits: true }) : note(usualNote)),
          ...(earlier ? [foldRow('Earlier weeks', ...earlier)] : []));
        return undefined;
      },
    };
  };
}

const hoursPage = (tracker) => (refresh) => {
  const partsOf = hoursParts(tracker, refresh);
  return (data) => {
    if (!data.on) return { main: [whole(offNote(`${tracker.label} is off. `))] };
    const { now, week, usual, usualNote, usualColumns, weeks, all } = partsOf(data);
    return {
      main: [
        section('This week', ...now, week),
        section('Usual by weekday', ...(usual ? usualColumns() : [note(usualNote)])),
        whole(section('Last 4 weeks', weeks)),
      ],
      side: [section('History', ...(all.length ? all : [note('No readings yet.')]))],
    };
  };
};

export const smallTrackerPages = (shared) => Object.fromEntries(SMALL_PAGE_IDS.map((id) => {
  const tracker = TRACKERS.find((candidate) => candidate.id === id);
  const view = id === HOURS_PAGE ? hoursView(tracker) : monthView(tracker, shared);
  return [id, { title: tracker.label, trackerIds: [id], load: loadFor(tracker), wide: id === HOURS_PAGE ? hoursPage(tracker) : monthPage(tracker, shared), pages: [{ path: '', label: tracker.label, view }] }];
}));
