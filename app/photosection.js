import { localDate, dayLabel } from './trackers.js';
import { shrunk } from './photos.js';
import { el, button, isRepeatTap, reconcile, say, saveThenRefresh, twoStep } from './ui.js';
import { addPhotos, photosOf, removePhoto } from './store.js';

const SAVE_FAILED = "Couldn't save that. The phone may be out of space.";
const LOAD_FAILED = "Couldn't open the photos. Close the app and open it again.";

function photoRow({ id, createdAt, image }, refresh) {
  const day = dayLabel(localDate(new Date(createdAt)), localDate());
  const url = URL.createObjectURL(image);
  const release = () => URL.revokeObjectURL(url);
  return el('li', {},
    el('img', { src: url, alt: `Photo added ${day}`, onload: release, onerror: release }),
    twoStep({
      action: `remove photo ${id}`, trigger: 'Remove', confirm: 'Remove', className: 'remove',
      question: 'Remove this photo?', 'aria-label': `Remove photo added ${day}`,
      run: () => saveThenRefresh(() => removePhoto(id), refresh, SAVE_FAILED, LOAD_FAILED),
    }));
}

export function photoSection(noteId) {
  const list = el('ul', { className: 'due-items photos' });
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const add = button('Add photos', () => {
    if (!isRepeatTap('add photos')) input.click();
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
  return { element: el('section', {}, el('h2', {}, 'Photos'), list, el('div', { className: 'actions' }, add), input), refresh };
}
