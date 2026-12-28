import { localDate, dayLabel } from './trackers.js';
import { shrunk } from './photos.js';
import { download } from './noteeditor.js';
import { el, button, isRepeatTap, reconcile, say, saveThenRefresh, twoStep } from './ui.js';
import { addPhotos, photosOf, removePhoto } from './store.js';

const SAVE_FAILED = "Couldn't save that. The phone may be out of space.";
const LOAD_FAILED = "Couldn't open the photos. Close the app and open it again.";

function shownRecord(record, day) {
  // A note turned into a to-do or a thought keeps its files.
  if (record.name !== undefined) return button(record.name, () => download(record), { className: 'file', 'aria-label': `Download ${record.name}` });
  const url = URL.createObjectURL(record.image);
  const release = () => URL.revokeObjectURL(url);
  return el('img', { src: url, alt: `Photo added ${day}`, onload: release, onerror: release });
}

function photoRow(record, refresh) {
  const { id, createdAt } = record;
  const day = dayLabel(localDate(new Date(createdAt)), localDate());
  return el('li', {},
    shownRecord(record, day),
    twoStep({
      action: `remove photo ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove',
      question: 'Remove this photo?', 'aria-label': `Remove photo added ${day}`,
      run: () => saveThenRefresh(() => removePhoto(id), refresh, SAVE_FAILED, LOAD_FAILED),
    }));
}

// ensureSaved: a note has to be saved before anything can be added to it. Resolves to false if it can't be yet.
export function photoSection(noteId, ensureSaved) {
  const list = el('ul', { className: 'photos' });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const add = button('Add photos', async () => {
    if (!isRepeatTap('add photos') && await ensureSaved()) input.click();
  });

  input.onchange = async () => {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    add.disabled = true;
    say('Adding…');
    // One at a time: a phone camera's pictures are large once opened.
    const images = [];
    for (const file of files) images.push(await shrunk(file));
    const opened = images.filter(Boolean);
    const addedAt = Date.now();
    let isThere = true;
    // A millisecond apart, so they keep the order they were chosen in.
    const photos = opened.map((image, index) => ({
      id: crypto.randomUUID(), createdAt: new Date(addedAt + index).toISOString(), image,
    }));
    const saved = await saveThenRefresh(async () => {
      isThere = await addPhotos(noteId, photos);
    }, refresh, SAVE_FAILED, LOAD_FAILED);
    add.disabled = false;
    if (!saved) return;
    if (!isThere) return say('This note was removed, so nothing was added.');
    const failed = files.length - opened.length;
    if (failed) say(failed === 1 ? "One picture couldn't be opened." : `${failed} pictures couldn't be opened.`);
  };

  async function refresh() {
    const photos = await photosOf(noteId);
    reconcile(list, photos.map((photo) => ({ key: photo.id, signature: localDate(), build: () => photoRow(photo, refresh) })), add);
  }
  return { list, add, input, refresh };
}
