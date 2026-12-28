import {
  buildBackup, backupFileName, parseBackup, shouldRestore, restoreSummary, lastBackupText, lastPhotoFileText, isBackupDue,
} from './backup.js';
import {
  protect, unprotect, isProtected, canProtect, readJson, WRONG_PASSWORD, NEEDS_SECURE_CONNECTION,
} from './protect.js';
import { readEverything, mergeRecords, countPhotos, allPhotos, mergePhotos, removePhotosOfRemovedNotes, attachmentCounts } from './store.js';
import { buildPhotoFile, isPhotoFile, photoFileName, photoRestoreSummary, readPhotoHeader, readPhotos } from './photofile.js';
import { photoCountText, attachmentCountText } from './photos.js';
import { localDate } from './trackers.js';
import { byId, el, say, enqueue } from './ui.js';
import { loadCurrency } from './unitspanel.js';
import { loadAppearance } from './settingspanel.js';

const LOAD_FAILED = "Couldn't open your readings. Close the app and open it again.";
const EXPORT_FAILED = "Couldn't make the backup file. Try again.";
const RESTORE_FAILED = "Couldn't restore that file. Nothing was changed.";
const BACKUP_HASH = '#/backup';
const LAST_BACKUP_KEY = 'anemoly.lastBackupAt';
const LAST_PHOTO_FILE_KEY = 'anemoly.lastPhotoFileAt';
const DOWNLOAD_URL_LIFETIME_MS = 60_000;
const PASSWORD_MIN_LENGTH = 8;

const restoreFile = byId('restore-file');
const saveForm = byId('save-form');
const newPassword = byId('new-password');
const repeatPassword = byId('repeat-password');
const showPasswords = byId('show-passwords');
const unlockForm = byId('unlock-form');
const filePassword = byId('file-password');

export function backupReminder() {
  const today = localDate();
  const savedAt = localStorage.getItem(LAST_BACKUP_KEY);
  if (!isBackupDue(savedAt, today)) return null;
  return el('p', { className: 'backup-reminder' }, el('span', {}, lastBackupText(savedAt)), el('a', { href: BACKUP_HASH }, 'Back up'));
}

export function showLastBackup() {
  return enqueue(async () => {
    const photos = await countPhotos();
    byId('last-backup').textContent = lastBackupText(localStorage.getItem(LAST_BACKUP_KEY));
    byId('last-photo-file').textContent = lastPhotoFileText(localStorage.getItem(LAST_PHOTO_FILE_KEY));
    const counts = [...(await attachmentCounts()).values()];
    const total = (key) => counts.reduce((sum, count) => sum + count[key], 0);
    byId('photo-count').textContent = `The backup file leaves out your ${attachmentCountText(total('photos'), total('files'))}. Save them in their own file. The password above protects that file too.`;
    byId('photo-backup').hidden = !photos;
  }, LOAD_FAILED);
}

function download(name, file) {
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

function revealNewPasswords() {
  for (const input of [newPassword, repeatPassword]) input.type = showPasswords.checked ? 'text' : 'password';
}

function clearNewPasswords() {
  saveForm.reset();
  revealNewPasswords();
}

function passwordProblem(password, repeated) {
  if (!password && !repeated) return '';
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (password !== repeated) return "The passwords don't match.";
  return canProtect() ? '' : NEEDS_SECURE_CONNECTION;
}

let savingBackup = false;

// `build` resolves to undefined when it has already said what went wrong.
async function saveToFile({ build, nameOf, lastKey, label }) {
  if (savingBackup) return;
  const password = newPassword.value;
  const problem = passwordProblem(password, repeatPassword.value);
  if (problem) return say(problem);
  savingBackup = true;
  say(password ? 'Protecting the file…' : '');
  try {
    const now = new Date();
    const file = await build(now, password);
    if (!file) return;
    download(nameOf(now, Boolean(password)), file);
    localStorage.setItem(lastKey, now.toISOString());
    await showLastBackup();
    // Kept until the page is left when there are photos, so the second file isn't saved without a password by mistake.
    if (byId('photo-backup').hidden) clearNewPasswords();
    say(`${password ? `Protected ${label}` : `${label[0].toUpperCase()}${label.slice(1)}`} sent to your downloads.`);
  } catch (error) {
    console.error(error);
    say(EXPORT_FAILED);
  } finally {
    savingBackup = false;
  }
}

const saveBackup = () => saveToFile({
  nameOf: backupFileName,
  lastKey: LAST_BACKUP_KEY,
  label: 'backup file',
  async build(now, password) {
    let text;
    await enqueue(async () => {
      text = JSON.stringify(buildBackup({ ...await readEverything(), photosLeftOut: await countPhotos() }, now));
    }, EXPORT_FAILED);
    if (text === undefined) return undefined;
    // Outside the queue: deriving the key is slow and must not hold up saving readings.
    return new Blob([password ? JSON.stringify(await protect(text, password)) : text], { type: 'application/json' });
  },
});

const savePhotoFile = () => saveToFile({
  nameOf: photoFileName,
  lastKey: LAST_PHOTO_FILE_KEY,
  label: 'photo file',
  async build(now, password) {
    let photos;
    await enqueue(async () => {
      photos = await allPhotos();
    }, EXPORT_FAILED);
    return photos && buildPhotoFile(photos, now, password);
  },
});

const mergeBackup = (text) => enqueue(async () => {
  const backup = parseBackup(text);
  if (backup.error) return say(backup.error);
  const summary = restoreSummary(await mergeRecords(backup, shouldRestore));
  await loadCurrency();
  await loadAppearance();
  // The readings are saved by now, so a failure here must not say that nothing was changed.
  await removePhotosOfRemovedNotes().catch(console.error);
  showLastBackup();
  const { photosLeftOut } = backup;
  say(photosLeftOut ? `${summary} This file leaves out ${photoCountText(photosLeftOut)}; they are in the photo file.` : summary);
}, RESTORE_FAILED);

const mergePhotoFile = (photos) => enqueue(async () => {
  const summary = photoRestoreSummary(await mergePhotos(photos));
  showLastBackup();
  say(summary);
}, RESTORE_FAILED);

let pendingRestore = null;

function dropPendingRestore() {
  pendingRestore = null;
  unlockForm.reset();
  unlockForm.hidden = true;
}

function closeUnlockForm() {
  dropPendingRestore();
  byId('choose-restore').focus();
}

// `open` turns the password into what `merge` saves, or an error.
function askPassword(open, merge) {
  if (!canProtect()) return say(NEEDS_SECURE_CONNECTION);
  if (location.hash !== BACKUP_HASH) return;
  pendingRestore = { open, merge, opening: false };
  unlockForm.hidden = false;
  filePassword.focus();
}

async function restorePhotos(file) {
  const header = await readPhotoHeader(file);
  if (header.error) return say(header.error);
  const open = (password) => readPhotos(file, header, password);
  const merge = ({ photos }) => mergePhotoFile(photos);
  if (header.protection) return askPassword(open, merge);
  say('Reading the photos…');
  const read = await open();
  return read.error ? say(read.error) : merge(read);
}

async function restore(file) {
  say('');
  dropPendingRestore();
  try {
    if (await isPhotoFile(file)) return await restorePhotos(file);
    const text = await file.text();
    const parsed = readJson(text);
    if (!isProtected(parsed)) return mergeBackup(text);
    askPassword((password) => unprotect(parsed, password), (opened) => mergeBackup(opened.text));
  } catch (error) {
    console.error(error);
    say(RESTORE_FAILED);
  }
}

async function unlock(event) {
  event.preventDefault();
  const pending = pendingRestore;
  if (!pending || pending.opening) return;
  pending.opening = true;
  say('Opening the file…');
  try {
    const opened = await pending.open(filePassword.value);
    // Cancelled, replaced or left while the key was being derived.
    if (pending !== pendingRestore) return;
    if (opened.error === WRONG_PASSWORD) {
      say(opened.error);
      filePassword.focus();
      filePassword.select();
      return;
    }
    closeUnlockForm();
    if (opened.error) return say(opened.error);
    say('');
    pending.merge(opened);
  } catch (error) {
    console.error(error);
    if (pending === pendingRestore) say(RESTORE_FAILED);
  } finally {
    pending.opening = false;
  }
}

export function leaveBackupPage() {
  clearNewPasswords();
  dropPendingRestore();
}

export function startBackupPanel() {
  saveForm.onsubmit = (event) => {
    event.preventDefault();
    saveBackup();
  };
  byId('save-photos').onclick = () => {
    savePhotoFile();
  };
  showPasswords.onchange = revealNewPasswords;
  unlockForm.onsubmit = unlock;
  byId('cancel-restore').onclick = () => {
    say('');
    closeUnlockForm();
  };
  byId('choose-restore').onclick = () => restoreFile.click();
  restoreFile.onchange = () => {
    const [file] = restoreFile.files;
    // Cleared so that choosing the same file again still raises a change.
    restoreFile.value = '';
    if (file) restore(file);
  };
}
