import { localDate } from './trackers.js';
import { WORKOUT } from './workout.js';
import {
  UNITS, WEIGHT_UNITS, LENGTH_UNITS, preferenceOf, planUnit, planLength, hasUnlabelledWeights,
} from './units.js';
import { el, button, enqueue, saveThenRefresh } from './ui.js';
import { changeTracker, entriesOfTrackers } from './store.js';

const SAVE_FAILED = "Couldn't save that setting. Try again.";
const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const FIRST_CHOICE = 'Choose the unit you have been using. Earlier weights without a unit take it.';
const LATER_CHOICE = 'Changes how weights are shown. Each one keeps the unit it was logged in.';
const FIRST_LENGTH = 'Choose cm or inches first.';
const LATER_LENGTH = 'Changes how measurements are shown. Each one keeps the unit it was logged in.';
const LENGTH_LABELS = { cm: 'cm', in: 'inches' };

const savePreference = (plan, refresh) =>
  saveThenRefresh(() => changeTracker(UNITS.id, plan), refresh, SAVE_FAILED, LOAD_FAILED);

const unitSection = (name, hint, buttons, ...rest) => el('section', {}, el('h2', {}, 'Units'), hint,
  el('div', { className: 'actions', role: 'group', 'aria-label': name }, ...buttons), ...rest);

const pressUnit = (buttons, units, chosen) =>
  buttons.forEach((node, index) => node.setAttribute('aria-pressed', String(chosen === units[index])));

export function unitsControl(refresh) {
  const hint = el('p', { className: 'hint' });
  const question = el('div', { className: 'actions' });
  let preference = null;
  let busy = false;

  const save = (unit) => savePreference((records) => planUnit(records, unit, localDate()), refresh);

  function confirmFirst(unit, chosen) {
    const close = () => {
      question.replaceChildren();
      chosen.focus();
    };
    const cancel = button('Cancel', close);
    question.replaceChildren(
      el('p', {}, `Take your earlier weights as ${unit}?`),
      button(`Use ${unit}`, () => {
        close();
        save(unit);
      }),
      cancel);
    cancel.focus();
  }

  async function choose(unit, chosen) {
    if (busy) return;
    busy = true;
    question.replaceChildren();
    let unlabelled;
    await enqueue(async () => {
      unlabelled = !preference?.weight && hasUnlabelledWeights(await entriesOfTrackers(['weight', WORKOUT.id]));
    }, LOAD_FAILED);
    if (unlabelled) confirmFirst(unit, chosen);
    else if (unlabelled === false) await save(unit);
    busy = false;
  }

  const buttons = WEIGHT_UNITS.map((unit) =>
    button(unit, ({ currentTarget }) => choose(unit, currentTarget), { 'aria-pressed': 'false' }));

  return {
    element: unitSection('Weight unit', hint, buttons, question),
    show(records) {
      preference = preferenceOf(records);
      hint.textContent = preference?.weight ? LATER_CHOICE : FIRST_CHOICE;
      pressUnit(buttons, WEIGHT_UNITS, preference?.weight);
    },
  };
}

export function lengthControl(refresh) {
  const hint = el('p', { className: 'hint' });
  const buttons = LENGTH_UNITS.map((unit) => button(LENGTH_LABELS[unit],
    () => savePreference((records) => planLength(records, unit, localDate()), refresh), { 'aria-pressed': 'false' }));
  return {
    element: unitSection('Length unit', hint, buttons),
    show(records) {
      const chosen = preferenceOf(records)?.length;
      hint.textContent = chosen ? LATER_LENGTH : FIRST_LENGTH;
      pressUnit(buttons, LENGTH_UNITS, chosen);
    },
  };
}
