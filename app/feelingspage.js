import { DAY_TAG, localDate, dayLabel, nearLabel, shiftDay } from './trackers.js';
import {
  FEELINGS, FEELING_NOTE_LIMIT, REASON_LIMIT, feelingDays, matchReason, planClearing, planDetails, reasonChoices,
  sortedReasons,
} from './feelings.js';
import {
  REASON_LEVEL_DAYS, readingsOf, optionCounts, commonLevels, levelsByWeekday, levelsByTag, reasonsByLevel,
} from './facts.js';
import { SLEEP_TIMES } from './sleep.js';
import { entryText } from './journal.js';
import { entryHash } from './journalpage.js';
import {
  el, button, field, note, isOn, say, saveChange, saveWithUndo, offNote,
} from './ui.js';
import { entriesOfTrackers, getSettings, changeTracker, changeTrackers, readingId, savedValue } from './store.js';
import { weekdayOf, startOfWeek } from './workout.js';
import { addMonths, monthStart } from './due.js';
import {
  section, small, historyByWeek, weeklyCycle, findingsSection, comparedWithSleep, facts, monthWord, monthCountsTable, olderStrength, whole,
} from './trackerparts.js';

const PAGE_HASH = '#/tracker/feelings';
const JOURNAL_ID = 'journal';
const STRIP_DAYS = 4 * 7;
const NOT_ENOUGH = 'Not enough readings';

const dayHash = (date) => `${PAGE_HASH}/day/${date}`;
const idsOf = ({ id, detailsId }) => [id, detailsId];

const readingRecords = () => entriesOfTrackers(FEELINGS.flatMap(idsOf));

const load = async () => ({
  settings: await getSettings(),
  records: await entriesOfTrackers([...FEELINGS.flatMap(idsOf), DAY_TAG.id, JOURNAL_ID, 'sleep', SLEEP_TIMES.id]),
});

const journalLines = ({ settings, records }) => Map.groupBy(
  settings.get(JOURNAL_ID)?.on
    ? records.filter(({ trackerId, deleted }) => trackerId === JOURNAL_ID && !deleted)
      .sort((a, b) => a.editedAt.localeCompare(b.editedAt))
    : [],
  ({ date }) => date);

// ---------------------------------------------------------------- One day

// Built once and updated in place, so a half-typed note and the focus survive a save.
function feelingCard(tracker, date, refresh) {
  const name = tracker.label;
  const lower = name.toLowerCase();
  const load = () => entriesOfTrackers(idsOf(tracker));
  const hasLevel = async () => await savedValue(tracker, date) !== null;

  const writeDetails = (change) => saveChange(async () => {
    // A queued tap can arrive after the level was cleared.
    if (await hasLevel()) await changeTracker(tracker.detailsId, (records) => planDetails(tracker, date, records, change));
  }, refresh);

  const choose = async (option) => {
    if (await savedValue(tracker, date) === option) {
      return saveWithUndo(`${name} cleared.`, async () => {
        await changeTrackers(idsOf(tracker), (records) => planClearing(tracker, date, records));
      }, load, refresh);
    }
    return saveChange(async () => {
      await changeTracker(tracker.id, () => [{ id: readingId(tracker, date), trackerId: tracker.id, date, value: option }]);
    }, refresh);
  };

  const levels = tracker.options.map((option) => button(option, () => choose(option)));
  const reasons = el('div', { className: 'chips', role: 'group', 'aria-label': `${name} reasons` });
  const chips = new Map();
  const toggle = (reason) => writeDetails(({ reasons: chosen = [], note: text }) => ({
    reasons: chosen.includes(reason) ? chosen.filter((other) => other !== reason) : [...chosen, reason],
    note: text,
  }));

  const own = el('input', { type: 'text', maxLength: REASON_LIMIT, autocomplete: 'off', placeholder: 'Your own reason', 'aria-label': `Your own ${lower} reason` });
  const form = el('form', { className: 'own-reason', noValidate: true }, own, el('button', { type: 'submit' }, 'Add'));
  form.onsubmit = async (event) => {
    event.preventDefault();
    const typed = own.value;
    const reason = matchReason(chips.keys(), typed);
    if (!reason) return say('Enter a reason.');
    const added = await writeDetails(({ reasons: chosen = [], note: text }) => ({ reasons: [...new Set([...chosen, reason])], note: text }));
    if (added && own.value === typed) own.value = '';
  };

  const remark = el('input', { type: 'text', maxLength: FEELING_NOTE_LIMIT, autocomplete: 'off' });
  remark.onchange = () => {
    const text = remark.value;
    writeDetails(({ reasons: chosen }) => ({ reasons: chosen, note: text }));
  };

  const details = el('div', { className: 'feeling-details' },
    el('p', { className: 'muted small' }, 'Reasons'), reasons, form, field('Note (optional)', remark));
  const element = el('section', { className: 'card' }, el('h2', {}, name),
    el('div', { className: tracker.options.length > 4 ? 'chips' : 'switch', role: 'group', 'aria-label': name }, ...levels),
    details);

  let savedNote = '';
  return {
    element,
    show(day, choices) {
      levels.forEach((level) => level.setAttribute('aria-pressed', String(level.textContent === day?.level)));
      details.hidden = !day;
      if ((day?.note ?? '') !== savedNote) remark.value = day?.note ?? '';
      savedNote = day?.note ?? '';
      sortedReasons([...choices, ...chips.keys()]).forEach((reason, index) => {
        if (!chips.has(reason)) chips.set(reason, button(reason, () => toggle(reason)));
        const chip = chips.get(reason);
        chip.setAttribute('aria-pressed', String(Boolean(day?.reasons.includes(reason))));
        if (reasons.children[index] !== chip) reasons.insertBefore(chip, reasons.children[index] ?? null);
      });
    },
  };
}

function dayView(date, refresh) {
  const today = localDate();
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;
  const intro = el('p', { className: 'muted small subtitle' });
  const off = offNote('Mood, Energy and Stress are off. ');
  const journal = el('div', {});
  const cards = isDay ? FEELINGS.map((tracker) => ({ tracker, ...feelingCard(tracker, date, refresh) })) : [];
  const element = el('div', {}, intro, off, ...cards.map((card) => card.element), journal);
  return {
    element,
    show(data) {
      const { settings, records } = data;
      if (!isDay) return intro.replaceChildren('There is no day to show here.');
      document.getElementById('tracker-title').textContent = date === today ? 'How you are' : nearLabel(date, today);
      const tag = readingsOf(records, DAY_TAG.id, today).get(date);
      intro.textContent = date === today
        ? 'Today. It saves as you tap.'
        : `It saves as you tap${tag ? `, tagged ${tag}` : ''}.`;
      off.hidden = cards.some(({ tracker }) => isOn(tracker, settings));
      const choices = reasonChoices(records, today);
      for (const card of cards) {
        card.element.hidden = !isOn(card.tracker, settings);
        card.show(feelingDays(records, card.tracker, today).get(date), choices);
      }
      const written = journalLines(data).get(date) ?? [];
      journal.replaceChildren(...(written.length
        ? [section('Journal', ...written.map(({ id, value }) => el('a', { className: 'card answer journal-line', href: entryHash(id) }, entryText(value))))]
        : []));
    },
  };
}

// ---------------------------------------------------------------- Overview

function todayRows(trackers, records, today) {
  return el('ul', { className: 'entry-rows' }, ...trackers.map((tracker) => {
    const day = feelingDays(records, tracker, today).get(today);
    const open = () => { location.hash = dayHash(today); };
    return el('li', {},
      el('div', { className: 'what' },
        day ? button(tracker.label, open, { className: 'open-row' }) : el('span', {}, tracker.label),
        ...(day ? [day.reasons.join(', '), day.note] : []).filter(Boolean).map((line) => el('span', { className: 'detail' }, line))),
      day ? el('strong', { className: 'value' }, day.level)
        : button('Log', open, { 'aria-label': `Log ${tracker.label.toLowerCase()}` }));
  }));
}

function levelStrip(tracker, readings, today, hasEnds) {
  const first = shiftDay(startOfWeek(today), 7 - STRIP_DAYS);
  const dates = Array.from({ length: STRIP_DAYS }, (_, index) => shiftDay(first, index));
  const weekGap = (index) => (index && index % 7 === 0 ? [el('span', {})] : []);
  const rows = [...tracker.options].reverse().flatMap((option) => [
    el('span', {}, option),
    ...dates.flatMap((date, index) => [...weekGap(index), readings.get(date) === option
      ? el('i', { className: 'on', style: `opacity: ${olderStrength(Math.floor(index / 7), STRIP_DAYS / 7)}` }) : el('i', {})]),
  ]);
  const counted = dates.filter((date) => readings.has(date)).length;
  return el('div', { className: 'level-strip', role: 'img', 'aria-label': `${tracker.label} by day, past 4 weeks, ${counted} days logged` },
    ...rows, ...(hasEnds ? [el('span', {}), el('span', { className: 'ends' }, el('span', {}, dayLabel(first, today)), el('span', {}, 'Today'))] : []));
}

function overview({ trackers, records, today }) {
  return [
    section('Today', todayRows(trackers, records, today)),
    ...trackers.map((tracker, index) => section(`${tracker.label}, past 4 weeks`,
      levelStrip(tracker, readingsOf(records, tracker.id, today), today, index === trackers.length - 1))),
  ];
}

// ---------------------------------------------------------------- History

function history({ trackers, settings, records, today }) {
  const columns = trackers.map((tracker) => ({ name: tracker.label, days: feelingDays(records, tracker, today) }));
  const tags = readingsOf(records, DAY_TAG.id, today);
  const journal = journalLines({ settings, records });
  const dates = [...new Set(columns.flatMap(({ days }) => [...days.keys()]))].sort().reverse();
  if (!dates.length) return [note('No readings yet.')];
  const [first, ...others] = columns;
  const items = dates.map((date) => {
    const lines = [
      ...columns.flatMap(({ name, days }) => {
        const { reasons = [], note: text = '' } = days.get(date) ?? {};
        return reasons.length || text ? [`${name}: ${[reasons.join(', '), text].filter(Boolean).join('. ')}`] : [];
      }),
      ...(tags.has(date) ? [`Tag: ${tags.get(date)}`] : []),
      ...(journal.get(date) ?? []).map(({ value }) => `Journal: ${entryText(value)}`),
    ];
    return {
      date,
      key: date,
      name: nearLabel(date, today),
      detail: others.filter(({ days }) => days.has(date))
        .map(({ name, days }, index) => `${index ? name.toLowerCase() : name} ${days.get(date).level.toLowerCase()}`).join(', '),
      note: lines.join('\n'),
      value: first.days.get(date)?.level ?? 'Not logged',
      onOpen: () => { location.hash = dayHash(date); },
    };
  });
  return historyByWeek(items, (week) => `${week.length} ${week.length === 1 ? 'day' : 'days'}`, today);
}

// ---------------------------------------------------------------- Patterns

function reasonsBlock(tracker, records, today) {
  const levels = reasonsByLevel(tracker, feelingDays(records, tracker, today));
  return section('Reasons', small('Only days with a reason are counted.'), ...(levels.length
    ? levels.flatMap(({ level, days: total, reasons }) => [
      el('p', { className: 'muted small' }, `${level} ${tracker.label.toLowerCase()} days`),
      facts(reasons.map(({ reason, count }) => [reason, `${count} of ${total} days`])),
    ])
    : [note(`A level appears here once it has ${REASON_LEVEL_DAYS} days with reasons.`)]));
}

function cycleBlock(tracker, readings, today) {
  if (!levelsByWeekday(tracker, readings, today)) return section('Weekly cycle', note('This appears after 4 weeks of readings.'));
  const values = [0, 0, 0, 0, 0, 0, 0];
  for (let ago = 0; ago < STRIP_DAYS; ago += 1) {
    const date = shiftDay(today, -ago);
    if (tracker.counted.includes(readings.get(date))) values[weekdayOf(date)] += 1;
  }
  const says = tracker.counted.join(' or ');
  const highest = Math.max(...values);
  return section('Weekly cycle', ...weeklyCycle({
    statement: highest ? `${says} days by weekday.` : `No ${says} days in the last 4 weeks.`,
    values,
    peak: highest ? values.indexOf(highest) : -1,
    words: (count) => `${count} of ${STRIP_DAYS / 7}`,
    caption: `Each column: ${says} ${tracker.label.toLowerCase()}, over the last 4 weeks.`,
  }));
}

function pattern(tracker, settings, records, today) {
  const name = tracker.label;
  const readings = readingsOf(records, tracker.id, today);
  const tags = readingsOf(records, DAY_TAG.id, today);
  const { thisMonth, lastMonth } = commonLevels(tracker, readings, today);
  const counts = optionCounts(tracker, readings, today).reverse();
  const tagged = levelsByTag(tracker, readings, tags);
  const says = tracker.counted.join(' or ');
  const sleepOn = isOn({ id: 'sleep', defaultOn: true }, settings);
  return [
    section('What is usual', facts([
      [monthWord(today), thisMonth?.join(', ') ?? NOT_ENOUGH],
      [monthWord(addMonths(monthStart(today), -1)), lastMonth?.join(', ') ?? NOT_ENOUGH]])),
    section('Days at each level', monthCountsTable(tracker, readings, today, counts)),
    cycleBlock(tracker, readings, today),
    reasonsBlock(tracker, records, today),
    section('On tagged days', tagged.length
      ? facts(tagged.map(({ tag, counts: levels }) => [tag, '', tracker.options
        .map((option, index) => (levels[index] ? `${option} ${levels[index]}` : '')).filter(Boolean).reverse().join(', ')]))
      : note('No readings on tagged days yet.')),
    findingsSection([tracker.id], name),
    ...(sleepOn ? [section('Compare with Sleep', ...comparedWithSleep(records, today, [{
      name, what: `${says} ${name.toLowerCase()}`,
      marked: new Set([...readings].filter(([, level]) => tracker.counted.includes(level)).map(([date]) => date)),
    }]))] : []),
  ];
}

const isOff = ({ settings }) => !FEELINGS.some((tracker) => isOn(tracker, settings));

function widePage(refresh) {
  let day;
  let cards = [];
  const how = el('div', { className: 'side-by-side' });
  const howCard = whole(section('How you are', el('p', { className: 'muted small' }, 'Today. It saves as you tap.'), how));
  return (data) => {
    if (isOff(data)) return { main: [whole(offNote('Mood, Energy and Stress are off. '))] };
    const { settings, records } = data;
    const today = localDate();
    if (day !== today) {
      day = today;
      cards = FEELINGS.map((tracker) => ({ tracker, ...feelingCard(tracker, today, refresh) }));
      how.replaceChildren(...cards.map(({ element }) => element));
    }
    const choices = reasonChoices(records, today);
    for (const card of cards) {
      card.element.hidden = !isOn(card.tracker, settings);
      card.show(feelingDays(records, card.tracker, today).get(today), choices);
    }
    const shown = { trackers: FEELINGS.filter((tracker) => isOn(tracker, settings)), settings, records, today };
    return {
      main: [
        howCard,
        whole(section('Past 4 weeks', ...shown.trackers.flatMap((tracker, index) => [el('h3', {}, tracker.label),
          levelStrip(tracker, readingsOf(records, tracker.id, today), today, index === shown.trackers.length - 1)]))),
        whole(el('section', { className: 'patterns-card' }, el('h2', {}, 'Patterns'), ...patterns(shown))),
      ],
      side: [section('History', ...history(shown))],
    };
  };
}

// Kept outside the view, so the chosen reading stays after a visit to a day.
let patternOf = FEELINGS[0].id;

function patterns({ trackers, settings, records, today }) {
  const panel = el('div', {});
  const tabs = trackers.map((tracker) => button(tracker.label, () => show(tracker)));
  function show(chosen) {
    patternOf = chosen.id;
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(trackers[index] === chosen)));
    panel.className = 'pattern-parts';
    panel.replaceChildren(...pattern(chosen, settings, records, today));
  }
  show(trackers.find(({ id }) => id === patternOf) ?? trackers[0]);
  return [
    ...(tabs.length > 1 ? [el('div', { className: 'switch', role: 'group', 'aria-label': 'Reading' }, ...tabs)] : []),
    panel,
  ];
}

const view = (render) => () => {
  const element = el('div', {});
  return {
    element,
    show({ settings, records }) {
      const trackers = FEELINGS.filter((tracker) => isOn(tracker, settings));
      element.replaceChildren(...(trackers.length
        ? render({ trackers, settings, records, today: localDate() })
        : [offNote('Mood, Energy and Stress are off. ')]));
    },
  };
};

export const FEELING_PAGES = {
  load,
  wide: widePage,
  pages: [
    { path: '', label: 'Overview', view: view(overview) },
    { path: 'history', label: 'History', view: view(history) },
    { path: 'patterns', label: 'Patterns', view: view(patterns) },
    { path: 'day', backPath: '', full: 'plain', itemView: dayView },
  ],
};
