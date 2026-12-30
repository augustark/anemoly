import { WEEKDAYS, weekOrder } from './workout.js';
import { openMenu } from './menu.js';
import { el, button } from './ui.js';
import { icon } from './trackerparts.js';

const WEEKDAYS_ONLY = '01234';
const SHORTEST_FIRST_WORD = 3;

export function shortHabitName({ name }) {
  const [first, second] = name.split(' ');
  return first.length < SHORTEST_FIRST_WORD && second ? `${first} ${second}` : first;
}

// "Every day" reads "every day" after a comma; weekday names keep their capital.
export const inSentence = (days) => (days.startsWith('Every') || days.startsWith('No ') || days === 'Weekdays' ? days.toLowerCase() : days);

export function daysText(days = []) {
  if (!days.length) return 'No days';
  if (days.length === WEEKDAYS.length) return 'Every day';
  if (days.join('') === WEEKDAYS_ONLY) return 'Weekdays';
  return weekOrder().filter((day) => days.includes(day)).map((day) => WEEKDAYS[day]).join(', ');
}

export function choiceSwitch(label, choices, chosen, onChoose) {
  const buttons = choices.map((choice) => button(choice, () => {
    press(choice);
    onChoose(choice);
  }));
  const press = (choice) => buttons.forEach((node) => node.setAttribute('aria-pressed', String(node.textContent === choice)));
  press(chosen);
  return el('div', { className: 'switch', role: 'group', 'aria-label': label }, ...buttons);
}

// groups is read on each opening, so it names what is true then.
export function moreButton(about, groups) {
  const node = button('', () => openMenu(node, { label: `More for ${about}`, groups: groups() }),
    { className: 'more', 'aria-label': `More for ${about}`, 'aria-haspopup': 'menu' });
  node.append(icon('more'));
  return node;
}
