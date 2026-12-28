import {
  NOTEBOOK_NAME_LIMIT, changeNote, liveNotes, looseThoughts, notesOfKind, planAddNote, saved,
} from './notes.js';
import { linkedIds } from './noteblocks.js';

const THOUGHTS_BETWEEN = '\n\n';
const NOTE_PAGE = '#/notes/note/';

export const noteHash = (id) => `${NOTE_PAGE}${encodeURIComponent(id)}`;

export function noteIdIn(hash) {
  if (!hash.startsWith(NOTE_PAGE)) return undefined;
  try {
    return decodeURIComponent(hash.slice(NOTE_PAGE.length)) || undefined;
  } catch {
    return undefined;
  }
}

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

export const notebookNames = (records) =>
  [...new Set(notesOfKind(records, 'note').flatMap(({ value }) => value.notebook ?? []))].sort((a, b) => a.localeCompare(b));

// Typing "work" when there is a "Work" means that one.
export const matchNotebook = (names, typed) => names.find((name) => sameName(name, typed.trim())) ?? typed.trim();

// Notebooks by name, then the notes in none.
export function byNotebook(records) {
  const groups = Map.groupBy(notesOfKind(records, 'note'), ({ value }) => value.notebook ?? '');
  return [...notebookNames(records), ''].filter((name) => groups.has(name)).map((name) => ({ name, notes: groups.get(name) }));
}

// A notebook is only the name its notes share, so renaming it changes each of them.
export function planRenameNotebook(records, name, typed) {
  const next = typed.trim();
  if (!next) return { error: 'Enter a name.' };
  if (next.length > NOTEBOOK_NAME_LIMIT) return { error: `Use at most ${NOTEBOOK_NAME_LIMIT} characters.` };
  const taken = notebookNames(records).find((other) => other !== name && sameName(other, next));
  if (taken) return { error: `There is already a notebook called ${taken}.` };
  if (next === name) return { writes: [] };
  return {
    writes: notesOfKind(records, 'note').filter(({ value }) => value.notebook === name)
      .flatMap((note) => saved(note, { ...note.value, notebook: next }).writes),
  };
}

const isNote = ({ value }) => value.kind === 'note';

// Links to removed notes stay in the record but are not shown. A link is in the list, or inside the text.
export function linksOf(records, id) {
  const notes = liveNotes(records);
  const linked = linkedIds(notes.find((note) => note.id === id)?.value ?? {});
  return {
    to: linked.flatMap((target) => notes.find((note) => note.id === target) ?? []),
    from: notes.filter(({ value }) => linkedIds(value).includes(id)),
  };
}

export const linkable = (records, id) => {
  const linked = new Set(linksOf(records, id).to.map((note) => note.id));
  return notesOfKind(records, 'note').filter((note) => note.id !== id && !linked.has(note.id));
};

// The wanted state is passed, not flipped, so a double tap cannot act twice.
export const planLink = (records, id, target, linked) => changeNote(records, id, (current) => {
  const { links = [], ...rest } = current.value;
  if (links.includes(target) === linked) return { writes: [] };
  if (linked && (target === id || !liveNotes(records).some((note) => note.id === target && isNote(note)))) {
    return { error: 'That note is no longer there.' };
  }
  const next = linked ? [...links, target] : links.filter((other) => other !== target);
  return saved(current, { ...rest, ...(next.length && { links: next }) });
});

const oldestFirst = (a, b) => a.value.createdAt.localeCompare(b.value.createdAt);

export const thoughtsIn = (records, id) => liveNotes(records).filter(({ value }) => value.partOf === id).sort(oldestFirst);

export const joinedText = (thoughts) => thoughts.map(({ value }) => value.text).join(THOUGHTS_BETWEEN);

// The thoughts stay as they were written, attached to the note made from them.
export function planOrganize(records, thoughtIds, fields, today, newId, createdAt) {
  const loose = looseThoughts(records);
  const chosen = thoughtIds.map((id) => loose.find((thought) => thought.id === id));
  if (!chosen.length || chosen.includes(undefined)) return { error: 'One of those thoughts is no longer there. Choose again.' };
  const added = planAddNote({ ...fields, kind: 'note' }, today, newId, createdAt);
  if (added.error) return added;
  return { writes: [...added.writes, ...chosen.flatMap((thought) => saved(thought, { ...thought.value, partOf: newId }).writes)] };
}
