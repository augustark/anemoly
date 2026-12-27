import { TRACKERS, localDate, dateLabel } from './trackers.js';
import { monthStart } from './due.js';
import { calendarItems } from './calendar.js';
import { EVENT, eventDetail } from './events.js';
import { DECISION } from './decisions.js';
import { NOTE } from './notes.js';
import { HABITS } from './habits.js';
import { ROUTINE, routineList, routinesOn, runHash } from './routines.js';
import { PERSON, personList, withText } from './people.js';
import { PROJECT } from './interests.js';
import { PLAN, WORKOUT, PROGRAM, plansLeftOn, unfinishedWorkout } from './workout.js';
import { TRAINING_HASH } from './workoutactions.js';
import { dueBlock } from './duepage.js';
import { revisitBlock } from './decisionspage.js';
import { todosBlock } from './notespage.js';
import { runningNow } from './conditionspage.js';
import { byId, el, isOn, note, reconcile } from './ui.js';
import { entriesOfTrackers } from './store.js';

function listBlock(title) {
  const list = el('ul', { className: 'due-list' });
  const element = el('section', { className: 'due', hidden: true }, el('h2', {}, title), list);
  return {
    element,
    show(rows) {
      reconcile(list, rows.map((row) => ({
        key: row.id,
        signature: JSON.stringify(row),
        build: () => el('li', {}, el('span', {}, row.href ? el('a', { href: row.href }, row.name) : row.name,
          ...(row.detail ? [el('span', { className: 'detail' }, row.detail)] : []))),
      })), byId('today-title'));
      element.hidden = !rows.length;
    },
  };
}

function eventsOn(records, today) {
  const people = personList(records);
  return (calendarItems(records, { trackers: [], month: monthStart(today), today }).get(today) ?? [])
    .filter(({ event }) => event)
    .map(({ id, event: { record, start } }) => ({
      id: `${id} ${start}`,
      name: record.value.name,
      detail: [eventDetail(record, start, today), withText(record.value.people, people)].filter(Boolean).join(', '),
    }));
}

// refreshAll also redraws the log, where paying a bill or undoing a cost shows too.
export function todayPanel(settings, refreshAll) {
  const dueTrackers = TRACKERS.filter((tracker) => tracker.type === 'due' && isOn(tracker, settings));
  const hasTraining = isOn(TRACKERS.find(({ id }) => id === 'training'), settings);
  const hasHabits = isOn(HABITS, settings);
  const running = el('div', {});
  const events = listBlock('Events');
  const due = dueBlock(dueTrackers);
  const todos = todosBlock();
  const workouts = listBlock('Planned workout');
  const routines = listBlock('Routines');
  const revisit = revisitBlock();
  const empty = note('Nothing planned for today.');
  const sections = [running, events.element, due.element, todos.element, workouts.element, routines.element, revisit.element];
  const sources = [...dueTrackers.map(({ id }) => id), EVENT.id, PERSON.id, NOTE.id, DECISION.id, ROUTINE.id, PROJECT.id,
    WORKOUT.id, PLAN.id, PROGRAM.id];

  async function refresh() {
    const records = await entriesOfTrackers(sources);
    const today = localDate();
    byId('today-date').textContent = `, ${dateLabel(today, today)}`;
    running.replaceChildren(...runningNow(records));
    events.show(eventsOn(records, today));
    due.show(records, refreshAll);
    todos.show(records, refreshAll);
    workouts.show(hasTraining && !unfinishedWorkout(records)
      ? plansLeftOn(records, today).map(({ id, value }) => ({ id, name: value.name, href: TRAINING_HASH }))
      : []);
    routines.show(hasHabits
      ? routinesOn(routineList(records), today).map(({ id, name, cue }) => ({ id, name, detail: cue, href: runHash(id, today) }))
      : []);
    revisit.show(records);
    empty.hidden = sections.some((section) => !section.hidden && section.childElementCount);
  }
  return { elements: [...sections, empty], refresh };
}
