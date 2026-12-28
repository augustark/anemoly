import { TRACKERS, localDate } from './trackers.js';
import { NOTE, aboutText, notesAbout, planAddNote } from './notes.js';
import { act, loadRowDetails, noteForm, noteRow, showNotebooks } from './noterow.js';
import { thoughtsIn } from './notebook.js';
import { habitList } from './habits.js';
import { habitRecords } from './habitactions.js';
import { el, field, isOn, reconcile, say } from './ui.js';
import { entriesOfTrackers, getSettings } from './store.js';

const MOST_SHOWN = 20;

// The notes about `ids`, and a form for another. Each choice is { label, about }, and the first is the usual one.
export async function aboutNotes({ ids, choices, startText = '' }) {
  await loadRowDetails();
  const select = el('select', {}, ...choices.map(({ label }, index) => el('option', { value: String(index) }, label)));
  const form = noteForm(null, 'note', [el('button', { type: 'submit' }, 'Add')], async (fields, clear) => {
    const { about } = choices[Number(select.value)];
    const id = crypto.randomUUID();
    if (!await act(() => planAddNote({ ...fields, kind: 'note', about }, localDate(), id), refresh)) return;
    clear();
    say('Saved to Notes.');
  }, choices.length > 1 ? [field('About', select)] : []);
  form.querySelector('textarea').defaultValue = startText;
  // A field already given a value shows its default only after a reset.
  form.reset();
  const summary = el('summary', {}, 'Write a note');
  const list = el('ul', { className: 'due-items' });
  const older = el('a', { href: '#/notes/all' }, 'Older ones are in Notes');

  async function refresh() {
    const habits = habitList(await habitRecords(), await getSettings());
    const records = await entriesOfTrackers([NOTE.id]);
    const notes = notesAbout(records, ids);
    showNotebooks(records);
    reconcile(list, notes.slice(0, MOST_SHOWN).map((entry) => {
      const about = aboutText(entry.value.about, habits);
      const hasThoughts = thoughtsIn(records, entry.id).length > 0;
      return {
        key: entry.id,
        signature: JSON.stringify([localDate(), entry.date, entry.value, about, hasThoughts]),
        build: () => noteRow(entry, refresh, { about, hasThoughts }),
      };
    }), summary);
    older.hidden = notes.length <= MOST_SHOWN;
  }
  await refresh();
  const section = el('section', { 'data-about-notes': '' }, el('h2', {}, 'Notes'), el('details', {}, summary, form), list, older);
  // A note written elsewhere on the page, such as from a finding card.
  section.addEventListener('note-added', refresh);
  return section;
}

// For a page of one or more trackers; nothing while they are all off.
export async function trackerNotes(title, trackerIds) {
  const settings = await getSettings();
  const on = TRACKERS.filter((tracker) => trackerIds.includes(tracker.id) && isOn(tracker, settings));
  if (!on.length) return [];
  const each = on.map(({ id, label }) => ({ label, about: [id] }));
  const choices = on.length > 1 ? [{ label: title, about: on.map(({ id }) => id) }, ...each] : each;
  return [await aboutNotes({ ids: trackerIds, choices })];
}
