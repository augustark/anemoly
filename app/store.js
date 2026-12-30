import { BALANCE, BALANCE_AMOUNT, LEDGER_IDS, withTotals } from './balances.js';
import { UNITS, inShownUnit, restoredUnits } from './units.js';
import { costId } from './due.js';

const DATABASE = 'anemoly';
const VERSION = 3;

let connection;
let reportBlocked = () => {};

export const onUpgradeBlocked = (report) => {
  reportBlocked = report;
};

function upgrade(database, transaction, oldVersion) {
  if (oldVersion < 1) {
    database.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
    database.createObjectStore('settings', { keyPath: 'id' });
  }
  if (oldVersion < 2) transaction.objectStore('entries').createIndex('trackerId', 'trackerId');
  if (oldVersion < 3) database.createObjectStore('photos', { keyPath: 'id' }).createIndex('noteId', 'noteId');
}

const forget = () => {
  connection = undefined;
};

const finished = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = ({ oldVersion }) => upgrade(request.result, request.transaction, oldVersion);
    request.onblocked = () => reportBlocked(true);
    request.onsuccess = () => {
      const database = request.result;
      // Another tab is upgrading: let go now and reopen on the next read or write.
      database.onversionchange = () => {
        database.close();
        forget();
      };
      database.onclose = forget;
      reportBlocked(false);
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    forget();
    throw error;
  });
  return connection;
}

const objectStore = async (name) => (await open()).transaction(name).objectStore(name);

// A write is only safe once the transaction commits, not when the request succeeds.
const committed = (transaction) =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });

async function put(name, record) {
  const transaction = (await open()).transaction(name, 'readwrite');
  transaction.objectStore(name).put({ ...record, editedAt: new Date().toISOString() });
  await committed(transaction);
}

export const putEntry = (entry) => put('entries', entry);

export const putSetting = (setting) => put('settings', setting);

export const getEntry = async (id) => finished((await objectStore('entries')).get(id));

export const readingId = (tracker, date) => `${date}/${tracker.id}`;

export const savedValue = async (tracker, date) => {
  const entry = await getEntry(readingId(tracker, date));
  return entry && !entry.deleted ? entry.value : null;
};

export async function saveEntry(entry) {
  if (entry.value !== null) return putEntry(entry);
  const existing = await getEntry(entry.id);
  if (existing && !existing.deleted) await putEntry({ ...existing, value: null, deleted: true });
}

export const saveValue = (tracker, date, value) =>
  saveEntry({ id: readingId(tracker, date), trackerId: tracker.id, date, value });

export async function entriesOn(date) {
  const all = await finished((await objectStore('entries')).index('date').getAll(date));
  return all.filter((entry) => !entry.deleted).sort((a, b) => a.editedAt.localeCompare(b.editedAt));
}

export async function latestValueBefore(trackerId, date) {
  const request = (await objectStore('entries')).index('date').openCursor(IDBKeyRange.upperBound(date, true), 'prev');
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve(undefined);
      const { trackerId: found, deleted, value } = cursor.value;
      if (found === trackerId && !deleted) return resolve(value);
      cursor.continue();
    };
  });
}

export async function getSettings() {
  const all = await finished((await objectStore('settings')).getAll());
  return new Map(all.map((setting) => [setting.id, setting]));
}

const BOTH_STORES = ['entries', 'settings'];

export async function readEverything() {
  const transaction = (await open()).transaction(BOTH_STORES);
  const [entries, settings] = await Promise.all(BOTH_STORES.map((name) => finished(transaction.objectStore(name).getAll())));
  return { entries, settings };
}

// Records keep their own editedAt, so this must not go through put().
export async function mergeRecords(incoming, shouldWrite) {
  const transaction = (await open()).transaction(BOTH_STORES, 'readwrite');
  const done = committed(transaction);
  const outcomes = [];
  try {
    for (const name of BOTH_STORES) {
      const records = transaction.objectStore(name);
      for (const record of incoming[name]) {
        const lookup = records.get(record.id);
        lookup.onsuccess = () => {
          const local = lookup.result;
          const written = shouldWrite(local, record);
          const kept = written ? record : local;
          const restored = restoredUnits(local, record, kept);
          if (written || restored !== kept) records.put(restored);
          outcomes.push({ store: name, local, incoming: record, written });
        };
      }
    }
  } catch (error) {
    // Without this the requests already queued would still commit.
    done.catch(() => {});
    transaction.abort();
    throw error;
  }
  await done;
  return outcomes;
}

export async function entriesOfTrackers(trackerIds) {
  const index = (await objectStore('entries')).index('trackerId');
  const found = await Promise.all(trackerIds.map((id) => finished(index.getAll(id))));
  return found.flat().filter((entry) => !entry.deleted);
}

// For every reader outside Money, where debt, savings and investments mean the total of their balances.
export const entriesWithTotals = async (trackerIds) => inShownUnit(withTotals(
  await entriesOfTrackers([...new Set([...trackerIds, BALANCE.id, BALANCE_AMOUNT.id, ...LEDGER_IDS, UNITS.id])]))
  // The money records are read for the totals only.
  .filter(({ trackerId }) => !LEDGER_IDS.includes(trackerId) || trackerIds.includes(trackerId)));

// Planned against every record of the trackers inside one transaction. A plan may also write other records.
export async function changeTrackers(trackerIds, plan) {
  const transaction = (await open()).transaction('entries', 'readwrite');
  const done = committed(transaction);
  const records = transaction.objectStore('entries');
  const lookups = trackerIds.map((id) => records.index('trackerId').getAll(id));
  let written = [];
  // Requests succeed in the order made, so the last one has every result.
  lookups.at(-1).onsuccess = () => {
    const editedAt = new Date().toISOString();
    written = plan(lookups.flatMap(({ result }) => result));
    for (const change of written) records.put({ ...change, editedAt });
  };
  await done;
  return written;
}

export const changeTracker = (trackerId, plan) => changeTrackers([trackerId], plan);

// The record, the one it links to and its cost in Spending are read and written in one transaction, so a double tap cannot act twice.
export async function changeLinked(id, plan) {
  const transaction = (await open()).transaction('entries', 'readwrite');
  const done = committed(transaction);
  const records = transaction.objectStore('entries');
  const lookup = records.get(id);
  const cost = records.get(costId(id));
  // Requests succeed in the order made, so the record is here too.
  cost.onsuccess = () => {
    const record = lookup.result;
    const write = (linked) => {
      const editedAt = new Date().toISOString();
      for (const change of plan(record, linked, cost.result)) records.put({ ...change, editedAt });
    };
    const linkedId = record?.value?.nextId;
    if (!linkedId) return write();
    const linked = records.get(linkedId);
    linked.onsuccess = () => write(linked.result);
  };
  await done;
}

// A photo is never changed, only added and removed. A removed one keeps its id, so that a photo file cannot bring it
// back, but has no noteId, which leaves it out of the index.
const removedPhoto = (id) => ({ id, deleted: true });

export const photosOf = async (noteId) =>
  (await finished((await objectStore('photos')).index('noteId').getAll(noteId)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

export const allPhotos = async () => finished((await objectStore('photos')).index('noteId').getAll());

export const countPhotos = async () => finished((await objectStore('photos')).index('noteId').count());

// By note: how many photos, and how many other files.
export async function attachmentCounts() {
  const request = (await objectStore('photos')).index('noteId').openCursor();
  const counts = new Map();
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve(counts);
      const count = counts.get(cursor.key) ?? { photos: 0, files: 0 };
      count[cursor.value.name === undefined ? 'photos' : 'files'] += 1;
      counts.set(cursor.key, count);
      cursor.continue();
    };
  });
}

const NOTES_AND_PHOTOS = ['entries', 'photos'];

// Resolves to false, with nothing saved, if the note was removed meanwhile.
export async function addPhotos(noteId, photos) {
  const transaction = (await open()).transaction(NOTES_AND_PHOTOS, 'readwrite');
  const done = committed(transaction);
  const lookup = transaction.objectStore('entries').get(noteId);
  let isThere = false;
  lookup.onsuccess = () => {
    isThere = Boolean(lookup.result) && !lookup.result.deleted;
    if (isThere) for (const photo of photos) transaction.objectStore('photos').put({ ...photo, noteId });
  };
  await done;
  return isThere;
}

export async function removePhoto(id) {
  const transaction = (await open()).transaction('photos', 'readwrite');
  transaction.objectStore('photos').put(removedPhoto(id));
  await committed(transaction);
}

// Run after anything that can remove a note, a restored backup included.
export async function removePhotosOfRemovedNotes() {
  const transaction = (await open()).transaction(NOTES_AND_PHOTOS, 'readwrite');
  const done = committed(transaction);
  const photos = transaction.objectStore('photos');
  const request = photos.index('noteId').openKeyCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const { key: noteId, primaryKey: id } = cursor;
    const lookup = transaction.objectStore('entries').get(noteId);
    lookup.onsuccess = () => {
      if (lookup.result?.deleted) photos.put(removedPhoto(id));
    };
    cursor.continue();
  };
  await done;
}

export async function mergePhotos(incoming) {
  const transaction = (await open()).transaction(NOTES_AND_PHOTOS, 'readwrite');
  const done = committed(transaction);
  const photos = transaction.objectStore('photos');
  const outcome = { restored: 0, files: 0, withoutNote: 0 };
  for (const photo of incoming) {
    const local = photos.get(photo.id);
    const lookup = transaction.objectStore('entries').get(photo.noteId);
    // Requests succeed in the order made, so the local photo is here too.
    lookup.onsuccess = () => {
      if (local.result || lookup.result?.deleted) return;
      photos.put(photo);
      outcome.restored += 1;
      if (photo.name !== undefined) outcome.files += 1;
      if (!lookup.result) outcome.withoutNote += 1;
    };
  }
  await done;
  return outcome;
}
