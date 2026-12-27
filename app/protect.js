import { APP, DAMAGED, TOO_NEW } from './backup.js';

export const WRONG_PASSWORD = "That password doesn't open this file, or the file is damaged. Nothing was changed.";
export const NEEDS_SECURE_CONNECTION = 'Passwords need a secure connection.';

const PROTECTED_FORMAT = 2;
const KDF = 'PBKDF2-SHA-256';
const CIPHER = 'AES-256-GCM';
const ITERATIONS = 600_000;
// A crafted file must neither freeze the phone nor pass off a trivially weak key.
const ACCEPTED_ITERATIONS = { min: 100_000, max: 5_000_000 };
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
// String.fromCharCode takes each byte as an argument, and engines limit how many one call accepts.
const ENCODE_CHUNK_BYTES = 0x8000;

export const canProtect = () => Boolean(globalThis.crypto?.subtle);

export const isProtected = (parsedFile) => parsedFile?.app === APP && parsedFile.format === PROTECTED_FORMAT;

export function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toBase64(bytes) {
  const chunks = [];
  for (let start = 0; start < bytes.length; start += ENCODE_CHUNK_BYTES) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + ENCODE_CHUNK_BYTES)));
  }
  return btoa(chunks.join(''));
}

// atob alone would accept spaces and missing padding.
function fromBase64(text) {
  if (typeof text !== 'string' || text.length % 4 || !BASE64.test(text)) return null;
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function deriveKey(password, salt, iterations, usage) {
  const secret = new TextEncoder().encode(password.normalize('NFKC'));
  const material = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

export async function protect(text, password) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(password, salt, ITERATIONS, 'encrypt');
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return {
    app: APP,
    format: PROTECTED_FORMAT,
    protection: { kdf: KDF, iterations: ITERATIONS, cipher: CIPHER, salt: toBase64(salt), iv: toBase64(iv) },
    data: toBase64(new Uint8Array(sealed)),
  };
}

function readKeyDetails({ kdf, cipher, iterations, salt } = {}) {
  if (typeof kdf !== 'string' || typeof cipher !== 'string') return { error: DAMAGED };
  if (kdf !== KDF || cipher !== CIPHER) return { error: TOO_NEW };
  const bytes = fromBase64(salt);
  const valid = Number.isInteger(iterations)
    && iterations >= ACCEPTED_ITERATIONS.min && iterations <= ACCEPTED_ITERATIONS.max && bytes?.length === SALT_BYTES;
  return valid ? { iterations, salt: bytes } : { error: DAMAGED };
}

const isWrongKey = (failure) => failure.name === 'OperationError';

// For a file of many parts, each sealed on its own: one key, and a new iv in front of each part.
export async function sealer(password) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const key = await deriveKey(password, salt, ITERATIONS, 'encrypt');
  return {
    protection: { kdf: KDF, iterations: ITERATIONS, cipher: CIPHER, salt: toBase64(salt) },
    async seal(bytes, label) {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const additionalData = new TextEncoder().encode(label);
      return new Blob([iv, await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes)]);
    },
  };
}

export async function opener(protection, password) {
  const { error, salt, iterations } = readKeyDetails(protection);
  if (error) return { error };
  if (!canProtect()) return { error: NEEDS_SECURE_CONNECTION };
  const key = await deriveKey(password, salt, iterations, 'decrypt');
  return {
    async open(bytes, label) {
      if (bytes.byteLength < IV_BYTES + TAG_BYTES) return { error: DAMAGED };
      const iv = new Uint8Array(bytes, 0, IV_BYTES);
      const additionalData = new TextEncoder().encode(label);
      try {
        return { opened: await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, new Uint8Array(bytes, IV_BYTES)) };
      } catch (failure) {
        if (!isWrongKey(failure)) throw failure;
        return { error: WRONG_PASSWORD };
      }
    },
  };
}

function readEnvelope(file) {
  if (!isProtected(file)) return { error: file?.format > PROTECTED_FORMAT ? TOO_NEW : DAMAGED };
  const key = readKeyDetails(file.protection ?? {});
  if (key.error) return key;
  const iv = fromBase64(file.protection.iv);
  const data = fromBase64(file.data);
  return iv?.length === IV_BYTES && data?.length >= TAG_BYTES ? { ...key, iv, data } : { error: DAMAGED };
}

export async function unprotect(file, password) {
  const { error, iterations, salt, iv, data } = readEnvelope(file);
  if (error) return { error };
  if (!canProtect()) return { error: NEEDS_SECURE_CONNECTION };
  const key = await deriveKey(password, salt, iterations, 'decrypt');
  let opened;
  try {
    opened = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  } catch (failure) {
    if (!isWrongKey(failure)) throw failure;
    return { error: WRONG_PASSWORD };
  }
  const text = new TextDecoder().decode(opened);
  return isProtected(readJson(text)) ? { error: DAMAGED } : { text };
}
