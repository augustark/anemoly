import { localDate, dayLabel } from './trackers.js';
import { NOTE, aboutText, liveNotes, shortened } from './notes.js';
import { linkable, linksOf, noteHash, noteIdIn, planLink, thoughtsIn } from './notebook.js';
import { act, clampedText, loadRowDetails, noteRow, showNotebooks } from './noterow.js';
import { habitList } from './habits.js';
import { habitRecords } from './habitactions.js';
import { byId, el, button, field, note, enqueue, isRepeatTap, reconcile } from './ui.js';
import { photoSection } from './photosection.js';
import { entriesOfTrackers, getSettings } from './store.js';

const LOAD_FAILED = "Couldn't open that note. Close the app and open it again.";

const noteLink = ({ id, value }) => el('a', { href: noteHash(id) }, shortened(value.text));

function listSection(title, rowOf, fallback) {
  const list = el('ul', { className: 'due-items' });
  const element = el('section', {}, el('h2', {}, title), list);
  return {
    element,
    show(entries) {
      reconcile(list, entries.map((entry) => ({
        key: entry.id, signature: JSON.stringify([localDate(), entry.value]), build: () => rowOf(entry),
      })), fallback);
      element.hidden = !entries.length;
    },
  };
}

function notePage(id) {
  const gone = note('This note was removed.');
  const own = el('ul', { className: 'due-items' });
  const target = el('select', {});
  const setLink = (other, linked) => {
    // By action: the next row's button moves under the same finger.
    if (!isRepeatTap('link note')) act((records) => planLink(records, id, other, linked), refresh);
  };
  const add = el('div', { className: 'due-form' }, field('Link to another note', target),
    el('div', { className: 'actions' }, button('Link', () => setLink(target.value, true))));
  const links = listSection('Links to', (other) => el('li', {}, noteLink(other), el('div', { className: 'actions' },
    button('Remove link', () => setLink(other.id, false), { className: 'remove', 'aria-label': `Remove link: ${shortened(other.value.text)}` }))), target);
  const backlinks = listSection('Linked from', (other) => el('li', {}, noteLink(other)), target);
  const thoughts = listSection('Made from', ({ id: thoughtId, date, value }) => el('li', {},
    el('span', { className: 'detail' }, dayLabel(date, localDate())), ...clampedText(value.text),
    el('div', { className: 'actions' }, el('a', { href: noteHash(thoughtId), 'aria-label': `Open: ${shortened(value.text)}` }, 'Open'))), target);
  const photos = photoSection(id);
  const rest = el('div', {}, photos.element, links.element, add, backlinks.element, thoughts.element);

  async function refresh() {
    const records = await entriesOfTrackers([NOTE.id]);
    const entry = liveNotes(records).find((candidate) => candidate.id === id);
    showNotebooks(records);
    gone.hidden = Boolean(entry);
    rest.hidden = !entry;
    if (!entry) return own.replaceChildren();
    const about = aboutText(entry.value.about, habitList(await habitRecords(), await getSettings()));
    const used = thoughtsIn(records, id);
    reconcile(own, [{
      key: id,
      signature: JSON.stringify([localDate(), entry.value, about, used.length]),
      build: () => noteRow(entry, refresh, { about, hasThoughts: used.length > 0, isPage: true }),
    }], target);
    await photos.refresh();
    const { to, from } = linksOf(records, id);
    links.show(to);
    backlinks.show(from);
    thoughts.show(used);
    const offered = linkable(records, id);
    const chosen = target.value;
    // ponytail: one plain list of every note, a search field if it grows too long to scroll.
    target.replaceChildren(...offered.map((other) => el('option', { value: other.id }, shortened(other.value.text))));
    if (offered.some((other) => other.id === chosen)) target.value = chosen;
    add.hidden = !offered.length;
  }
  const toNotebook = el('p', {}, el('a', { href: '#/notes/kept' }, 'All notebooks'));
  return { element: el('div', {}, gone, own, rest, toNotebook), refresh };
}

export function notePageFor(hash) {
  const id = noteIdIn(hash);
  return id && {
    id: 'notes',
    show: () => enqueue(async () => {
      const host = byId('notes-content');
      host.replaceChildren();
      await loadRowDetails();
      const page = notePage(id);
      await page.refresh();
      host.replaceChildren(page.element);
    }, LOAD_FAILED),
  };
}
