import { localDate } from './trackers.js';
import { fullDate } from './due.js';
import { exerciseCharts } from './charts.js';
import { figure, forgetFigures } from './chartspage.js';
import {
  WORKOUT, setsText, historyByDate, historyExercises, historyOf, planReopen, planRemoveWorkout,
} from './workout.js';
import { byId, el, button, field, say, enqueue, isRepeatTap, twoStep } from './ui.js';
import { entriesOfTrackers } from './store.js';
import { change } from './workoutactions.js';

const LOAD_FAILED = "Couldn't open your workout history. Close the app and open it again.";
const STILL_UNFINISHED = 'Finish or discard your current workout first.';

const nothingYet = () => el('p', { className: 'empty' }, 'No finished workouts yet.');

const exerciseLine = (name, sets, kind) => el('li', {},
  el('span', { className: 'item-name' }, name),
  el('span', { className: 'detail' }, setsText(sets, kind)));

function dateEntry({ id, date, value }, reload, removed) {
  const day = value.planName ? `${fullDate(date)}, ${value.planName}` : fullDate(date);
  const summary = el('summary', {}, day);
  const item = el('li', {});

  const reopen = button('Reopen', async () => {
    if (isRepeatTap('reopen')) return;
    const written = await change(WORKOUT, (records) => planReopen(records, id), reload);
    if (!written) return;
    if (!written.length) return say(STILL_UNFINISHED);
    location.hash = '#/workout';
  }, { 'aria-label': `Reopen: ${day}` });
  const remove = twoStep({
    action: `remove workout ${id}`, trigger: 'Remove', question: 'Remove this workout?', confirm: 'Remove',
    className: 'remove', 'aria-label': `Remove: ${day}`,
    async run() {
      const written = await change(WORKOUT, (records) => planRemoveWorkout(records, id), reload);
      if (written?.length) removed(item);
    },
  });

  item.append(el('details', {}, summary,
    el('ul', {}, ...value.exercises.map(({ name, sets, kind }) => exerciseLine(name, sets, kind))),
    el('div', { className: 'actions' }, reopen, remove)));
  return item;
}

function byDate(records, reload, fallback) {
  const workouts = historyByDate(records);
  if (!workouts.length) return nothingYet();
  const list = el('ul', { className: 'due-items' });
  const removed = (item) => {
    const neighbour = item.nextElementSibling ?? item.previousElementSibling;
    item.remove();
    if (!neighbour) list.replaceWith(nothingYet());
    (neighbour?.querySelector('summary') ?? fallback).focus();
  };
  list.append(...workouts.map((workout) => dateEntry(workout, reload, removed)));
  return list;
}

function byExercise(records) {
  const exercises = historyExercises(records);
  if (!exercises.length) return nothingYet();
  const select = el('select', {}, ...exercises.map(({ exerciseId, name }) => el('option', { value: exerciseId }, name)));
  const list = el('ul', { className: 'due-items' });
  const figures = el('div', {});
  select.onchange = () => {
    forgetFigures();
    figures.replaceChildren(...exerciseCharts(records, select.value, localDate()).map(({ name, chart }) => figure(name, chart)));
    list.replaceChildren(...historyOf(records, select.value)
      .map(({ date, sets, kind }) => exerciseLine(fullDate(date), sets, kind)));
  };
  select.onchange();
  return el('div', {}, field('Exercise', select), figures, list);
}

export function showHistoryPage() {
  return enqueue(async () => {
    const host = byId('history-content');
    host.replaceChildren();
    let records;
    const reload = async () => {
      records = await entriesOfTrackers([WORKOUT.id]);
    };
    await reload();

    const content = el('div', {});
    const views = [['By date', () => byDate(records, reload, buttons[0])], ['By exercise', () => byExercise(records)]];
    const choose = (chosen) => {
      for (const [index, node] of buttons.entries()) node.setAttribute('aria-pressed', String(index === chosen));
      content.replaceChildren(views[chosen][1]());
    };
    const buttons = views.map(([label], index) => button(label, () => choose(index)));
    host.append(el('div', { className: 'range', role: 'group', 'aria-label': 'View' }, ...buttons), content);
    choose(0);
  }, LOAD_FAILED);
}
