// Capture: the sheet the + button opens, and the photo pages behind "Take a photo".
import { TRACKERS, AMOUNT_RULES, localDate, dayLabel, parseNumber } from './trackers.js';
import { NOTE_TEXT_LIMIT, planAddNote, planRemoveNote, planWrite } from './notes.js';
import { TITLE_LIMIT } from './noteblocks.js';
import { noteHash } from './notebook.js';
import { CATEGORY, categoryList } from './categories.js';
import { shrunk } from './photos.js';
import { openSheet } from './sheet.js';
import { dateSheet } from './pickers.js';
import { icon, loadNotes, change } from './noterow.js';
import { weighNow } from './weightpage.js';
import { byId, el, button, field, say, enqueue, pageAdd, saveWithUndo, saving, isOn, isRepeatTap, undoToast, replaceHash } from './ui.js';
import { addPhotos, entriesOfTrackers, getSettings, readingId } from './store.js';

const HOLD_MS = 480;
const SAVE_FAILED = "Couldn't save that. Try again.";
const PHOTO_HASH = '#/notes/photo';
const CHECK_HASH = `${PHOTO_HASH}/check`;
const KINDS = { inbox: 'Thought', todo: 'To-do', note: 'Note' };
const SAVED = { inbox: 'Thought saved.', todo: 'To-do saved.', note: 'Note saved.' };
const tracker = (id) => TRACKERS.find((one) => one.id === id);

const redraw = () => dispatchEvent(new Event('redraw'));

function choiceSwitch(label, names, chosen, choose) {
  const node = el('div', { className: 'switch', role: 'group', 'aria-label': label });
  node.append(...Object.entries(names).map(([value, name]) => {
    const option = button(name, () => {
      for (const other of node.children) other.setAttribute('aria-pressed', String(other === option));
      choose(value);
    }, { 'aria-pressed': String(value === chosen) });
    return option;
  }));
  return node;
}

const dayField = (start, choose) => {
  const node = button(dayLabel(start, localDate()), () => dateSheet({ title: 'Day', start: node.value, max: localDate() }, (date) => {
    if (!date) return;
    node.value = date;
    node.textContent = dayLabel(date, localDate());
    choose?.(date);
  }), { value: start, className: 'sheet-picker', 'aria-haspopup': 'dialog' });
  return el('div', { className: 'field' }, el('span', {}, 'Day'), node);
};

// A spending or an income amount.
async function amountSheet(id) {
  const spending = tracker(id);
  const categories = spending.categories && categoryList(await entriesOfTrackers([id, CATEGORY.id]));
  const amount = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off' });
  const category = categories && el('select', {}, el('option', { value: '' }, 'Choose'), ...categories.map(({ key, name }) => el('option', { value: key }, name)));
  const problem = el('p', { className: 'small-muted', role: 'status' });
  const day = dayField(localDate());
  const save = async () => {
    const { value, error } = parseNumber(amount.value, AMOUNT_RULES);
    if (error || value === null) return (problem.textContent = error ?? 'Enter an amount.');
    if (category && !category.value) return (problem.textContent = 'Choose a category.');
    if (isRepeatTap('capture amount')) return;
    const entry = { id: crypto.randomUUID(), trackerId: id, date: day.lastChild.value, value: category ? { amount: value, category: category.value } : value };
    dialog.close();
    await saveWithUndo(`${spending.label} saved.`, saving(id, () => [entry]), () => entriesOfTrackers([id]), redraw);
  };
  const form = el('form', { className: 'amount-form', noValidate: true }, field('Amount', amount), ...(category ? [field('Category', category)] : []), day, problem);
  form.onsubmit = (event) => {
    event.preventDefault();
    save();
  };
  const dialog = openSheet({ title: spending.label, content: [form], actions: [button('Save', save, { className: 'main' }), button('Close', () => dialog.close())] });
  amount.focus();
}

async function moodSheet() {
  const mood = tracker('mood');
  const today = localDate();
  const id = readingId(mood, today);
  const current = (await entriesOfTrackers([mood.id])).find((entry) => entry.id === id)?.value;
  const pick = (option) => async () => {
    if (isRepeatTap('capture mood')) return;
    dialog.close();
    await saveWithUndo(`Mood: ${option}.`, saving(mood.id, () => [{ id, trackerId: mood.id, date: today, value: option }]),
      () => entriesOfTrackers([mood.id]), redraw);
  };
  const dialog = openSheet({
    title: 'Mood today',
    content: [el('div', { className: 'options', role: 'group', 'aria-label': 'Mood' },
      ...mood.options.map((option) => button(option, pick(option), { 'aria-pressed': String(option === current) })))],
    actions: [button('Close', () => dialog.close())],
  });
}

async function saveWritten(text, kind) {
  const id = crypto.randomUUID();
  const problem = await change(() => planAddNote({ text, kind }, localDate(), id)).catch((error) => {
    console.error(error);
    return SAVE_FAILED;
  });
  if (problem) return problem;
  undoToast(SAVED[kind], () => enqueue(async () => {
    await change((records) => planRemoveNote(records, id));
    redraw();
  }, SAVE_FAILED));
  redraw();
  return '';
}

const choices = () => byId('capture-choices');
let kind = 'inbox';

function showWriting() {
  const writing = Boolean(byId('capture-text').value.trim());
  byId('capture-writing').hidden = !writing;
  choices().hidden = writing;
}

const go = (run) => () => {
  byId('capture').close();
  run();
};

const tile = (symbol, name, run) => {
  const node = button(name, go(run));
  node.prepend(icon(symbol));
  return node;
};

async function showChoices() {
  const settings = await getSettings();
  const on = (id) => isOn(tracker(id), settings);
  const photo = button('Take a photo', go(() => { location.hash = PHOTO_HASH; }), { className: 'main take-photo' });
  photo.prepend(icon('camera'));
  photo.append(el('span', {}, 'A receipt, a note, a letter, anything'));
  // Room is kept in the grid for Transfer, which comes with Money.
  choices().replaceChildren(photo, el('div', { className: 'tiles' },
    ...[
      on('spending') && tile('money-out', 'Spending', () => amountSheet('spending')),
      on('income') && tile('money-in', 'Income', () => amountSheet('income')),
      on('weight') && tile('scale', 'Weight', () => weighNow(redraw)),
      on('mood') && tile('feeling', 'Mood', moodSheet),
      tile('calendar-line', 'Date or bill', () => { location.hash = '#/calendar/add'; }),
    ].filter(Boolean)));
}

export function openCapture() {
  const dialog = byId('capture');
  if (dialog.open) return;
  byId('capture-problem').textContent = '';
  kind = 'inbox';
  byId('capture-kind').replaceChildren(choiceSwitch('Save as', KINDS, kind, (value) => { kind = value; }));
  showWriting();
  showChoices();
  dialog.showModal();
  byId('capture-text').focus();
}

function startAddButton() {
  const add = byId('capture-open');
  let timer;
  let held = false;
  const cancel = () => clearTimeout(timer);
  add.addEventListener('pointerdown', (event) => {
    held = false;
    if (event.button) return;
    timer = setTimeout(() => {
      held = true;
      openCapture();
    }, HOLD_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) add.addEventListener(type, cancel);
  add.addEventListener('contextmenu', (event) => event.preventDefault());
  add.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp') return;
    event.preventDefault();
    openCapture();
  });
  add.onclick = () => {
    // The click that ends a hold has done its work.
    if (held) {
      held = false;
      return;
    }
    if (pageAdd.run) pageAdd.run();
    else openCapture();
  };
}

export function startCapture() {
  const form = byId('capture-form');
  const text = byId('capture-text');
  text.maxLength = NOTE_TEXT_LIMIT;
  text.oninput = showWriting;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (isRepeatTap('capture save')) return;
    const problem = await saveWritten(text.value, kind);
    byId('capture-problem').textContent = problem;
    if (problem) return;
    form.reset();
    byId('capture').close();
  };
  byId('capture-close').onclick = () => byId('capture').close();
  byId('drawer-capture').onclick = () => {
    byId('drawer').close();
    openCapture();
  };
  startAddButton();
}

let taken = null;
let stream = null;

export function stopCamera() {
  for (const track of stream?.getTracks() ?? []) track.stop();
  stream = null;
}

async function use(file) {
  const image = file && await shrunk(file);
  if (!image) return say("One picture couldn't be opened.");
  taken = image;
  location.hash = CHECK_HASH;
}

const fileButton = (label, properties) => {
  const input = el('input', { type: 'file', accept: 'image/*', hidden: true, ...properties });
  input.onchange = () => use(input.files[0]);
  return [button(label, () => input.click()), input];
};

async function showCamera(host) {
  const video = el('video', { autoplay: true, muted: true, playsInline: true });
  const shutter = button('', () => {
    const canvas = el('canvas', { width: video.videoWidth, height: video.videoHeight });
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob((blob) => use(blob), 'image/jpeg');
  }, { className: 'shutter', 'aria-label': 'Take the photo', disabled: true });
  // Without a camera in the page, the phone's own camera app is asked through a file field.
  const [own, ownInput] = fileButton('Open the camera', { capture: 'environment' });
  own.hidden = true;
  const [photos, photosInput] = fileButton('Photos', {});
  const hint = el('p', {}, 'Fit all of it in the frame.');
  host.replaceChildren(el('div', { className: 'viewfinder' }, video), hint,
    el('div', { className: 'camera-actions' }, photos, shutter, own), photosInput, ownInput);
  video.onloadedmetadata = () => { shutter.disabled = false; };
  try {
    const opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    // The page may have been left while the camera was being asked for.
    if (location.hash !== PHOTO_HASH) return opened.getTracks().forEach((track) => track.stop());
    stream = opened;
    video.srcObject = opened;
  } catch (error) {
    console.warn(error);
    shutter.hidden = true;
    video.parentElement.hidden = true;
    own.hidden = false;
    hint.textContent = 'This app can’t use the camera here.';
  }
}

async function saveCheck(written, noteKind) {
  const id = crypto.randomUUID();
  const today = localDate();
  const createdAt = new Date().toISOString();
  const photoId = crypto.randomUUID();
  const value = noteKind === 'note'
    ? { title: written || undefined, blocks: [{ type: 'photo', id: photoId }] }
    : { text: written };
  const problem = await change((records) => planWrite(records, id, value, today, { kind: noteKind, createdAt }));
  if (problem) return problem;
  if (!await addPhotos(id, [{ id: photoId, createdAt, image: taken }])) return SAVE_FAILED;
  taken = null;
  replaceHash(noteHash(id));
  return '';
}

function showCheck(host) {
  let noteKind = 'note';
  const url = URL.createObjectURL(taken);
  const picture = el('img', { src: url, alt: 'The photo you took', className: 'checked', onload: () => URL.revokeObjectURL(url) });
  const input = el('input', { type: 'text', autocomplete: 'off', maxLength: TITLE_LIMIT });
  const labelled = field('Title', input);
  const problem = el('p', { className: 'small-muted', role: 'status' });
  const save = button('Save', async () => {
    const written = input.value.trim();
    if (noteKind === 'todo' && !written) return (problem.textContent = 'Say what to do.');
    if (isRepeatTap('save photo')) return;
    problem.textContent = await saveCheck(written, noteKind).catch((error) => {
      console.error(error);
      return SAVE_FAILED;
    });
  }, { className: 'main' });
  host.replaceChildren(picture,
    choiceSwitch('Save as', { note: 'Note', todo: 'To-do' }, noteKind, (value) => {
      noteKind = value;
      labelled.firstChild.textContent = value === 'note' ? 'Title' : 'What to do';
    }),
    labelled, problem,
    el('div', { className: 'actions' }, save, button('Take it again', () => replaceHash(PHOTO_HASH))));
}

export function photoPageFor(hash) {
  if (hash !== PHOTO_HASH && hash !== CHECK_HASH) return undefined;
  return {
    id: 'notes',
    full: hash === PHOTO_HASH ? 'night' : 'write',
    show: () => enqueue(() => {
      byId('notes').dataset.view = hash === PHOTO_HASH ? 'camera' : 'check';
      byId('notes-actions').replaceChildren();
      byId('notes-title').textContent = hash === PHOTO_HASH ? 'Photo' : 'Check the photo';
      const host = byId('notes-content');
      host.replaceChildren();
      if (hash === PHOTO_HASH) showCamera(host);
      else if (taken) showCheck(host);
      else replaceHash(PHOTO_HASH);
    }, SAVE_FAILED),
  };
}
