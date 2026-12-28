import { el, button, monthNav, fillMonth } from './ui.js';
import { openSheet } from './sheet.js';
import { localDate, shiftDay, dayLabel, nearLabel } from './trackers.js';
import { monthStart, daysUntil, addMonths } from './due.js';

const DAYS_IN_WEEK = 7;
const NOON = 12;
const MINUTES_A_DAY = 24 * 60;
const MINUTE_STEP = 5;
const HOURS_ON_WHEEL = [NOON, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
// The numbers repeat so a wheel turns without an end, and goes back to the middle turn when it rests.
const TURNS = 9;
const MIDDLE_TURN = 4;
const DRAG_SLOP_PX = 4;

const twoDigits = (number) => String(number).padStart(2, '0');

export function timeParts(time) {
  const [hour, minute] = time.split(':').map(Number);
  return { hour: hour % NOON || NOON, minute, half: hour < NOON ? 'AM' : 'PM' };
}

export const timeOf = ({ hour, minute, half }) => `${twoDigits(hour % NOON + (half === 'PM' ? NOON : 0))}:${twoDigits(minute)}`;

const minutesOf = (time) => time.split(':').reduce((hours, minutes) => Number(hours) * 60 + Number(minutes));
const timeAt = (minutes) => {
  const inDay = (minutes + MINUTES_A_DAY) % MINUTES_A_DAY;
  return timeOf(timeParts(`${Math.floor(inDay / 60)}:${inDay % 60}`));
};

// Moving the start keeps the length, as calendars do.
export const movedEnd = (start, end, newStart) => timeAt(minutesOf(end) + minutesOf(newStart) - minutesOf(start));

export const timeText = (time) => {
  const { hour, minute, half } = timeParts(time);
  return `${hour}:${twoDigits(minute)} ${half}`;
};

export const fieldText = (type, value, today) => {
  if (!value) return type === 'time' ? 'Choose a time' : 'Choose a date';
  return type === 'time' ? timeText(value) : nearLabel(value, today);
};

const pressed = (node, on) => node.setAttribute('aria-pressed', String(on));

function endsSwitch(onChoose) {
  const ends = ['start', 'end'].map((end) => button('', () => onChoose(end)));
  return {
    element: el('div', { className: 'switch two-lines', role: 'group', 'aria-label': 'Start or end' }, ...ends),
    show(active, texts) {
      ends.forEach((node, index) => {
        node.replaceChildren(el('small', {}, ['Starts', 'Ends'][index]), el('span', {}, texts[index]));
        pressed(node, active === ['start', 'end'][index]);
      });
    },
  };
}

function sheet({ title, content, isReady, done, clearable }) {
  // Done reads the wheels, which have no height once the sheet is closed.
  const doneButton = button('Done', () => {
    done();
    dialog.close();
  }, { className: 'main', disabled: !isReady });
  const clear = clearable && button('Clear', () => {
    clearable();
    dialog.close();
  });
  const dialog = openSheet({ title, content, actions: [doneButton, ...(clear ? [clear] : [])] });
  return { dialog, doneButton };
}

// done(start, end) gets ISO dates; end is '' for one day.
export function dateSheet({ title, start = '', end = '', range = false, min = '', max = '', clearable = false }, done) {
  const today = localDate();
  const isAllowed = (date) => (!min || date >= min) && (!max || date <= max);
  let active = 'start';
  let sweep = null;

  const ends = range ? endsSwitch((chosen) => {
    active = chosen;
    nav.show(monthStart((chosen === 'end' && end) || start || today));
  }) : null;
  const grid = el('div', { className: `calendar month-grid${range ? ' draggable' : ''}` });
  const nav = monthNav(today, (month) => {
    fillMonth(grid, month, (date) => {
      const node = button(String(Number(date.slice(8))), () => choose(date),
        { value: date, disabled: !isAllowed(date), 'aria-label': dayLabel(date, today) });
      if (date === today) node.setAttribute('aria-current', 'date');
      return node;
    });
    paint();
  }, { future: true });
  const near = [['Today', today], ['Tomorrow', shiftDay(today, 1)], ['In a week', shiftDay(today, DAYS_IN_WEEK)], ['In a month', addMonths(today, 1)]]
    .filter(([, date]) => !range && isAllowed(date))
    .map(([name, date]) => button(name, () => choose(date), { value: date }));

  function paint() {
    const last = end || start;
    for (const node of [...grid.querySelectorAll('button'), ...near]) {
      pressed(node, node.value === start || node.value === last);
      node.classList.toggle('within', node.value > start && node.value < last);
    }
    ends?.show(active, [start ? dayLabel(start, today) : 'Not chosen', end ? dayLabel(end, today) : 'Same day']);
    if (doneButton) doneButton.disabled = !start;
  }

  function span(first, second) {
    [start, end] = [first, second].sort();
    if (start === end) end = '';
    paint();
  }

  function choose(date) {
    if (active === 'end' && start) return span(start, date);
    const length = start && end ? daysUntil(end, start) : 0;
    start = date;
    end = length ? shiftDay(date, length) : '';
    if (monthStart(date) === monthStart(grid.querySelector('button').value)) return paint();
    nav.show(monthStart(date));
    grid.querySelector(`button[value="${date}"]`).focus({ preventScroll: true });
  }

  // Sliding over the days chooses the first and the last. Starting on one end moves that end.
  if (range) {
    grid.addEventListener('pointerdown', (event) => {
      const { target, pointerId } = event;
      const date = target.closest('button')?.value;
      if (!date) return;
      const fixed = end && date === start ? end : end && date === end ? start : date;
      // Touch keeps sending moves to the first day unless it is let go.
      target.releasePointerCapture?.(pointerId);
      sweep = { fixed, at: date };
    });
    grid.addEventListener('pointermove', ({ clientX, clientY }) => {
      const date = sweep && document.elementFromPoint(clientX, clientY)?.closest('.month-grid button:not(:disabled)')?.value;
      if (!date || date === sweep.at) return;
      sweep.at = date;
      span(sweep.fixed, date);
    });
    for (const type of ['pointerup', 'pointercancel']) grid.addEventListener(type, () => { sweep = null; });
  }

  let doneButton;
  nav.show(monthStart(start || (isAllowed(today) ? today : min || max)));
  ({ doneButton } = sheet({
    title,
    content: [...(ends ? [ends.element] : []), ...(near.length ? [el('div', { className: 'near-days' }, ...near)] : []), nav.element, grid],
    isReady: Boolean(start),
    done: () => done(start, end),
    clearable: clearable && (() => done('', '')),
  }));
}

function wheel(label, numbers, chosen, text, onTurn) {
  const element = el('div', { className: 'wheel', role: 'spinbutton', tabIndex: 0, 'aria-label': label },
    ...Array.from({ length: TURNS }, () => numbers).flat().map((number) => el('span', {}, text(number))));
  const count = numbers.length;
  let row = 0;
  let drag = null;
  const rowHeight = () => element.firstElementChild.offsetHeight;
  const rowNow = () => Math.min(element.childElementCount - 1, Math.max(0, Math.round(element.scrollTop / rowHeight())));
  const turnTo = (index) => { element.scrollTop = index * rowHeight(); };
  const mark = () => {
    element.querySelector('.on')?.classList.remove('on');
    element.children[row].classList.add('on');
    element.setAttribute('aria-valuenow', String(numbers[row % count]));
    element.setAttribute('aria-valuetext', text(numbers[row % count]));
  };
  // Goes to the same number on another turn, which must not count as passing noon.
  const restAt = (index) => {
    row = index;
    turnTo(index);
    mark();
  };
  const read = () => {
    if (!element.offsetHeight) return;
    const next = rowNow();
    if (next === row) return;
    const turnsPassed = Math.floor(next / count) - Math.floor(row / count);
    row = next;
    mark();
    onTurn(numbers[row % count], turnsPassed);
  };
  element.addEventListener('scroll', read);
  element.addEventListener('scrollend', () => {
    if (drag) return;
    read();
    restAt(MIDDLE_TURN * count + row % count);
  });
  element.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    turnTo(rowNow() + step);
  });
  // A finger scrolls the wheel by itself; a mouse drags it, and a click goes to the number.
  element.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button) return;
    element.setPointerCapture(event.pointerId);
    drag = { y: event.clientY, top: element.scrollTop, moved: false, target: event.target };
    element.style.scrollSnapType = 'none';
  });
  element.addEventListener('pointermove', ({ clientY }) => {
    if (!drag) return;
    drag.moved ||= Math.abs(clientY - drag.y) > DRAG_SLOP_PX;
    element.scrollTop = drag.top + drag.y - clientY;
  });
  element.addEventListener('pointerup', () => {
    if (!drag) return;
    const { moved, target } = drag;
    drag = null;
    element.style.scrollSnapType = '';
    const clicked = [...element.children].indexOf(target);
    turnTo(!moved && clicked >= 0 ? clicked : rowNow());
  });
  return {
    element,
    read,
    place: (number) => restAt(MIDDLE_TURN * count + numbers.indexOf(number)),
  };
}

const nextFullHour = () => `${twoDigits((new Date().getHours() + 1) % 24)}:00`;

// done(start, end) gets "HH:MM" times; end is '' for none.
export function timeSheet({ title, start = '', end = '', range = false, clearable = false }, done) {
  start ||= nextFullHour();
  if (range) end ||= timeAt(minutesOf(start) + 60);
  const times = { start, end };
  let active = 'start';

  const halves = ['AM', 'PM'].map((half) => button(half, () => change({ half })));
  const ends = range ? endsSwitch((chosen) => {
    active = chosen;
    place();
  }) : null;
  // Saved times are not always on a step of five, so the chosen minute is on the wheel too.
  const minutes = [...new Set([...Array(60 / MINUTE_STEP).keys()].map((step) => step * MINUTE_STEP)
    .concat([times.start, times.end].filter(Boolean).map((time) => timeParts(time).minute)))].sort((a, b) => a - b);
  const hourWheel = wheel('Hour', HOURS_ON_WHEEL, 0, String, (hour, turnsPassed) => {
    const { half } = timeParts(times[active]);
    change({ hour, half: turnsPassed % 2 ? (half === 'AM' ? 'PM' : 'AM') : half });
  });
  const minuteWheel = wheel('Minute', minutes, 0, twoDigits, (minute) => change({ minute }));

  function show() {
    const { half } = timeParts(times[active]);
    halves.forEach((node) => pressed(node, node.textContent === half));
    ends?.show(active, [times.start, times.end].map(timeText));
    picked.textContent = timeText(times[active]);
  }

  function change(update) {
    const next = timeOf({ ...timeParts(times[active]), ...update });
    if (range && active === 'start') times.end = movedEnd(times.start, times.end, next);
    times[active] = next;
    show();
  }

  function place() {
    const { hour, minute } = timeParts(times[active]);
    show();
    hourWheel.place(hour);
    minuteWheel.place(minute);
  }

  const picked = el('p', { className: 'picked', role: 'status' });
  sheet({
    title,
    content: [
      ...(ends ? [ends.element] : [picked]),
      el('div', { className: 'wheels' }, hourWheel.element, el('span', { 'aria-hidden': 'true' }, ':'), minuteWheel.element),
      el('div', { className: 'switch', role: 'group', 'aria-label': 'Morning or afternoon' }, ...halves),
    ],
    isReady: true,
    done: () => {
      // The scroll event comes a moment after the wheel moves, and Done can be faster.
      hourWheel.read();
      minuteWheel.read();
      done(times.start, times.end);
    },
    clearable: clearable && (() => done('', '')),
  });
  place();
}

function pickInto(input) {
  const title = input.getAttribute('aria-label') ?? input.labels[0]?.firstChild?.textContent ?? 'Date';
  // The day chooser in the header always has a day; other fields can be emptied.
  const clearable = Boolean(input.value) && input.id !== 'date-picker';
  const done = (value) => {
    input.value = value;
    for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
  };
  const options = { title, start: input.value, clearable };
  if (input.type === 'time') return timeSheet(options, done);
  return dateSheet({ ...options, min: input.min, max: input.max }, done);
}

export const pickDate = pickInto;

const FIELDS = 'input[type="date"], input[type="time"]';

const writeFieldText = (input) => {
  if (input.matches(FIELDS)) input.dataset.shown = fieldText(input.type, input.value, localDate());
};

// Setting a value from a script raises no event, so the setters write the text themselves.
function showFieldTexts() {
  for (const name of ['value', 'defaultValue']) {
    const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, name);
    Object.defineProperty(HTMLInputElement.prototype, name, {
      ...own,
      set(next) {
        own.set.call(this, next);
        writeFieldText(this);
      },
    });
  }
  document.addEventListener('input', ({ target }) => target.matches?.(FIELDS) && writeFieldText(target));
  // A reset changes the values after its event.
  document.addEventListener('reset', ({ target }) => setTimeout(() => target.querySelectorAll(FIELDS).forEach(writeFieldText)));
}

// Every date and time field keeps its value, and opens the app's sheet in place of the phone's picker.
export function startPickers() {
  showFieldTexts();
  const fieldAt = (target) => target.closest?.(FIELDS);
  for (const type of ['mousedown', 'click']) {
    document.addEventListener(type, (event) => {
      const input = fieldAt(event.target);
      if (!input || input.disabled) return;
      event.preventDefault();
      if (type === 'click') pickInto(input);
    });
  }
  document.addEventListener('keydown', (event) => {
    const input = fieldAt(event.target);
    if (!input || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    pickInto(input);
  });
}
