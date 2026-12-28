import { APP, DAMAGED, TOO_NEW, isId, isTimestamp } from './backup.js';
import { localDate } from './trackers.js';
import { PHOTO_TYPE, photoCountText, attachmentCountText, FILE_SIZE_LIMIT, FILE_NAME_LIMIT, FILE_TYPE_LIMIT } from './photos.js';
import { opener, readJson, sealer } from './protect.js';

// The file is MARK, the length of the header as four bytes, the header as JSON, then each photo's or file's bytes in turn.
// Photos are not turned into text, so a large file is never in memory at once.
const MARK = 'ANEMOLY-PHOTOS';
const LENGTH_BYTES = 4;
// Format 2 added files, which have a name and a type where a photo has neither.
const PHOTO_FORMAT = 2;
const OLDEST_FORMAT = 1;
const JPEG_START = [0xff, 0xd8, 0xff];
// What protecting adds to each part.
const SEAL_BYTES = 64;

export const photoFileName = (now = new Date(), isPasswordProtected = false) =>
  `anemoly-photos-${localDate(now)}${isPasswordProtected ? '-protected' : ''}.bin`;

export const isPhotoFile = async (file) => await file.slice(0, MARK.length).text() === MARK;

// Sealed with the photo, so that a changed header cannot move it to another note.
const labelOf = ({ id, noteId, createdAt, name, type }) =>
  JSON.stringify([id, noteId, createdAt, ...(name === undefined ? [] : [name, type])]);

export async function buildPhotoFile(photos, now = new Date(), password = '') {
  const lock = password ? await sealer(password) : null;
  const parts = [];
  const listed = [];
  for (const photo of photos) {
    const { id, noteId, createdAt, image, name, type } = photo;
    const part = lock ? new Blob([await lock.seal(await image.arrayBuffer(), labelOf(photo))]) : image;
    parts.push(part);
    listed.push({ id, noteId, createdAt, size: part.size, ...(name !== undefined && { name, type }) });
  }
  const header = new TextEncoder().encode(JSON.stringify({
    app: APP, format: PHOTO_FORMAT, exportedAt: now.toISOString(), ...(lock && { protection: lock.protection }), photos: listed,
  }));
  const length = new DataView(new ArrayBuffer(LENGTH_BYTES));
  length.setUint32(0, header.length);
  return new Blob([MARK, length.buffer, header, ...parts], { type: 'application/octet-stream' });
}

const isListed = (photo) => isId(photo?.id) && isId(photo.noteId) && isTimestamp(photo.createdAt)
  && Number.isInteger(photo.size) && (photo.name === undefined ? photo.size > 0 && photo.type === undefined : isFileListed(photo));

const isFileListed = ({ name, type, size }) => typeof name === 'string' && name !== '' && name.length <= FILE_NAME_LIMIT
  && typeof type === 'string' && type.length <= FILE_TYPE_LIMIT && size >= 0 && size <= FILE_SIZE_LIMIT + SEAL_BYTES;

export async function readPhotoHeader(file) {
  const headerStart = MARK.length + LENGTH_BYTES;
  const lengthBytes = await file.slice(MARK.length, headerStart).arrayBuffer();
  if (lengthBytes.byteLength < LENGTH_BYTES) return { error: DAMAGED };
  const start = headerStart + new DataView(lengthBytes).getUint32(0);
  const header = start <= file.size ? readJson(await file.slice(headerStart, start).text()) : null;
  if (header?.app !== APP) return { error: DAMAGED };
  if (header.format > PHOTO_FORMAT) return { error: TOO_NEW };
  const { photos, protection } = header;
  if (!(header.format >= OLDEST_FORMAT) || !Array.isArray(photos) || !photos.every(isListed)) return { error: DAMAGED };
  const total = photos.reduce((sum, { size }) => sum + size, start);
  if (total !== file.size || new Set(photos.map(({ id }) => id)).size !== photos.length) return { error: DAMAGED };
  return { photos, protection, start };
}

// Everything is read and checked before anything is saved.
export async function readPhotos(file, { photos, protection, start }, password) {
  const lock = protection ? await opener(protection, password) : null;
  if (lock?.error) return { error: lock.error };
  const read = [];
  let offset = start;
  for (const photo of photos) {
    let bytes = await file.slice(offset, offset + photo.size).arrayBuffer();
    offset += photo.size;
    if (lock) {
      const { error, opened } = await lock.open(bytes, labelOf(photo));
      if (error) return { error };
      bytes = opened;
    }
    const { id, noteId, createdAt, name, type } = photo;
    if (name !== undefined) {
      // A file is never typed as what it claims to be, so nothing can show it as a page.
      read.push({ id, noteId, createdAt, name, type, image: new Blob([bytes], { type: 'application/octet-stream' }) });
      continue;
    }
    const first = new Uint8Array(bytes, 0, Math.min(JPEG_START.length, bytes.byteLength));
    if (!JPEG_START.every((byte, index) => first[index] === byte)) return { error: DAMAGED };
    read.push({ id, noteId, createdAt, image: new Blob([bytes], { type: PHOTO_TYPE }) });
  }
  return { photos: read };
}

export function photoRestoreSummary({ restored, files = 0, withoutNote }) {
  if (!restored) return 'Nothing new to restore.';
  const missing = withoutNote
    ? ` ${photoCountText(withoutNote)} will show once ${withoutNote === 1 ? 'its note is' : 'their notes are'} here. Restore the backup file too.` : '';
  return `Restored ${attachmentCountText(restored - files, files)}.${missing}`;
}
