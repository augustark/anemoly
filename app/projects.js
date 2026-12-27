import { doneTodos, notesOfKind, openTodos } from './notes.js';

export const PROJECTS_HASH = '#/projects';

export const projectHash = (id) => `${PROJECTS_HASH}/${encodeURIComponent(id)}`;

export function projectItems(records, id) {
  const inProject = records.filter(({ value }) => value?.project === id);
  return { open: openTodos(inProject), done: doneTodos(inProject), notes: notesOfKind(inProject, 'note') };
}
