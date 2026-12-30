import { DAY_DETAILS, parseNumber } from './trackers.js';
import {
  TIMED, DAY_NOTE_LIMIT, MINUTE_RULES, detailsOn, planDayDetails, readingSource,
} from './daydetails.js';
import { el, field, say } from './ui.js';
import { changeTrackers } from './store.js';

export const saveDayDetails = async (of, date, patch) => {
  await changeTrackers([DAY_DETAILS.id, readingSource(of)], (records) => planDayDetails(records, date, of, patch).writes);
};

// The minutes and note of one target on one day. Built once and kept, so typing survives other saves.
export function detailFields({ of, name, noteLabel = 'Note' }, write) {
  const minutes = TIMED.includes(of)
    && el('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', 'aria-label': `${name} minutes` });
  const note = el('input', { type: 'text', maxLength: DAY_NOTE_LIMIT, autocomplete: 'off', 'aria-label': `${name} note` });
  let saved = {};
  if (minutes) {
    minutes.onchange = () => {
      const { value, error } = parseNumber(minutes.value, MINUTE_RULES);
      if (error) return say(`${name} minutes: ${error}`);
      write({ minutes: value });
    };
  }
  note.onchange = () => write({ note: note.value });
  return {
    element: el('div', {}, ...(minutes ? [field('Minutes', minutes)] : []), field(noteLabel, note)),
    show(value) {
      const before = saved;
      saved = value ?? {};
      // Only a changed saved value replaces a field, so half-typed text survives. No value at all means the reading is gone.
      if (minutes && (!value || saved.minutes !== before.minutes)) minutes.value = saved.minutes ?? '';
      if (!value || saved.note !== before.note) note.value = saved.note ?? '';
    },
  };
}

function fold(title, ...children) {
  const summary = el('summary', {}, title);
  const panel = el('details', { className: 'reasons', hidden: true }, summary, ...children);
  let parts = [];
  const show = (next = parts) => {
    parts = next;
    summary.textContent = panel.open || !parts.length ? title : `${title}: ${parts.join(', ')}`;
  };
  panel.ontoggle = () => show();
  return { element: panel, show };
}

export function addDayDetails(control, tracker, date, commit) {
  const showReading = control.show;
  const { id: of, label: name } = tracker;
  const fields = detailFields({ of, name }, (patch) =>
    commit(control, tracker, date, () => saveDayDetails(of, date, patch)));
  const panel = fold(TIMED.includes(of) ? 'Minutes and note' : 'Note', fields.element);
  control.show = (entries) => {
    showReading(entries);
    const done = entries.some(({ trackerId }) => trackerId === of);
    const value = done ? entries.find(({ trackerId }) => trackerId === DAY_DETAILS.id)?.value ?? {} : undefined;
    fields.show(value);
    panel.element.hidden = !done;
    if (!done) panel.element.open = false;
    panel.show([...(value?.minutes ? [`${value.minutes} min`] : []), ...(value?.note ? ['note'] : [])]);
  };
  control.element.append(panel.element);
  return control;
}

// One note field for each habit done on the day.
export function habitNotes(date, write) {
  const element = el('div', {});
  const shown = new Map();
  return {
    element,
    // Returns the names of the habits that have a note.
    show(habits, records) {
      for (const [id, fields] of shown) {
        if (habits.some((habit) => habit.id === id)) continue;
        fields.element.remove();
        shown.delete(id);
      }
      return habits.flatMap(({ id, name }, index) => {
        if (!shown.has(id)) shown.set(id, detailFields({ of: id, name, noteLabel: name }, (patch) => write(id, patch)));
        const fields = shown.get(id);
        if (element.children[index] !== fields.element) element.insertBefore(fields.element, element.children[index] ?? null);
        const value = detailsOn(records, date, id);
        fields.show(value ?? {});
        return value ? [name] : [];
      });
    },
  };
}

export function habitNotesFold(date, write) {
  const notes = habitNotes(date, write);
  const panel = fold('Notes', notes.element);
  return {
    element: panel.element,
    show(habits, records) {
      panel.element.hidden = !habits.length;
      if (!habits.length) panel.element.open = false;
      panel.show(notes.show(habits, records));
    },
  };
}
