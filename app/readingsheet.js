// The number pad sheet that adds or edits one number reading: a weight, a tape length, a glass count.
import { localDate, dayLabel, parseNumber } from './trackers.js';
import { el, button, field } from './ui.js';
import { openSheet } from './sheet.js';
import { dateSheet, timeSheet, timeText } from './pickers.js';
import { icon, mainButton } from './trackerparts.js';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'Backspace'];
const TYPED = /^\d{0,6}(\.\d{0,2})?$/;
const EARLIEST_DATE = '2000-01-01';
const NOTE_LIMIT = 500;

// draft: { date, time, typed, note }. A sheet without `time` asks only for the day and the number.
// remark(draft, value) and replaces(draft) say more under the number. save(draft, value) gets the parsed number.
export function readingSheet({ title, unit = '', draft, rules, hasDetails = true, remark = () => '', replaces = () => '', save, remove }) {
  const today = localDate();
  const entry = el('output', { className: 'entry', 'aria-label': `${title}${unit && `, ${unit}`}` });
  const status = el('p', { className: 'small-note', role: 'status' });
  const warning = el('p', { className: 'small-note' });
  const when = el('span', { className: 'when' });
  const note = el('textarea', { rows: 2, maxLength: NOTE_LIMIT, defaultValue: draft.note ?? '' });
  const noteField = field('Note', note);
  const addNote = button('Add a note', () => {
    showNote();
    note.focus();
  });
  const showNote = () => {
    noteField.hidden = false;
    addNote.hidden = true;
  };
  noteField.hidden = true;

  const parsed = () => (draft.typed === '' ? { value: null } : parseNumber(draft.typed, rules));
  const saveButton = mainButton('Save', async () => {
    const { value } = parsed();
    if (value === null) return;
    saveButton.disabled = true;
    dialog.close();
    await save({ ...draft, note: note.value.trim() }, value);
  });

  function draw() {
    entry.value = draft.typed;
    const { value, error } = parsed();
    status.textContent = error ?? remark(draft, value);
    warning.textContent = replaces(draft);
    warning.hidden = !warning.textContent;
    saveButton.disabled = Boolean(error) || value === null;
  }

  function press(key) {
    const typed = key === 'Backspace' ? draft.typed.slice(0, -1) : draft.typed + key;
    if (!TYPED.test(typed)) return;
    draft.typed = typed;
    draw();
  }

  const change = (update) => {
    Object.assign(draft, update);
    drawWhen();
    draw();
  };

  function drawWhen() {
    const day = dayLabel(draft.date, today);
    const dayButton = button(day, () => dateSheet({ title: 'Day', start: draft.date, max: today }, (date) => date && change({ date })),
      { 'aria-haspopup': 'dialog', 'aria-label': `Day: ${day}` });
    const shownTime = draft.time ? timeText(draft.time) : 'Time';
    const timeButton = button(shownTime, () => timeSheet({ title: 'Time', start: draft.time }, (time) => time && change({ time })),
      { 'aria-haspopup': 'dialog', 'aria-label': draft.time ? `Time: ${shownTime}` : 'Add a time' });
    const focused = [...when.children].indexOf(document.activeElement);
    when.replaceChildren(dayButton, ...(hasDetails ? [timeButton] : []));
    when.children[focused]?.focus();
  }

  const keypad = el('div', { className: 'keypad' }, ...KEYS.map((key) => {
    const control = button(key === 'Backspace' ? '' : key, () => press(key),
      key === 'Backspace' ? { 'aria-label': 'Delete the last digit' } : {});
    if (key === 'Backspace') control.append(icon('erase'));
    return control;
  }));

  const line = el('p', { className: 'reading entry-line', tabIndex: -1 }, entry, ' ', el('span', { className: 'unit' }, unit));
  const dialog = openSheet({
    title,
    content: [when, line,
      status, warning, keypad, ...(hasDetails ? [noteField] : [])],
    actions: [saveButton, ...(hasDetails ? [addNote] : []), button('Close', () => dialog.close()), ...(remove ? [button('Remove', () => {
      dialog.close();
      remove();
    })] : [])],
  });
  // Typing on a keyboard works as the keys do.
  dialog.addEventListener('keydown', (event) => {
    if (event.target === note) return;
    if (KEYS.includes(event.key)) {
      event.preventDefault();
      press(event.key);
    } else if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') saveButton.click();
  });
  if (draft.note) showNote();
  drawWhen();
  draw();
  // Not on a key: Enter would press that key again instead of saving.
  line.focus();
  return dialog;
}
