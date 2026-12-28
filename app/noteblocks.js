// The formatting of a note, as plain data. `text` is always derived from the title and the blocks.
import { noteIdIn } from './notebook.js';
import { FILE_NAME_LIMIT } from './photos.js';

export const TITLE_LIMIT = 120;
export const BLOCK_LIMIT = 2000;
export const RUN_LIMIT = 5000;
export const HREF_LIMIT = 2000;
export const TEXT_BLOCKS = ['heading', 'quote', 'bullet', 'number', 'check'];
export const MARKS = ['bold', 'italic', 'strike'];
const ATTACHMENTS_ALONE = 'Photo';

export function safeHref(url) {
  try {
    const { protocol, href } = new URL(url);
    return ['http:', 'https:'].includes(protocol) && href.length <= HREF_LIMIT ? url : undefined;
  } catch {
    return undefined;
  }
}

export const isAttachment = ({ type }) => type === 'photo' || type === 'file';

const lineOf = ({ type, name, runs = [] }) => (type === 'file' ? name : runs.map(({ text }) => text).join(''));

export function textOf(title, blocks) {
  const lines = [...(title ? [title] : []), ...blocks.filter(({ type }) => type !== 'photo').map(lineOf)];
  // A note of photos alone still has to have words.
  return lines.join('\n').trim() || (blocks.some(isAttachment) ? ATTACHMENTS_ALONE : '');
}

export const blocksOfText = (text) => text.split('\n').map((line) => (line ? { runs: [{ text: line }] } : {}));

export const linkedIds = ({ links = [], blocks = [] }) =>
  [...new Set([...links, ...blocks.flatMap(({ runs = [] }) => runs.flatMap(({ note }) => note ?? []))])];

export const attachmentIds = (blocks = []) => blocks.filter(isAttachment).map(({ id }) => id);

const isId = (value) => typeof value === 'string' && value !== '';
const isName = (value, limit) => typeof value === 'string' && value.trim() !== '' && value.length <= limit;

function cleanRun(run) {
  if (!run || typeof run.text !== 'string' || !run.text) return null;
  const { text, note, href } = run;
  if (note !== undefined && !isId(note)) return null;
  if (href !== undefined && (note !== undefined || !safeHref(href))) return null;
  const marks = MARKS.filter((mark) => run[mark] !== undefined);
  if (marks.some((mark) => run[mark] !== true)) return null;
  return { text, ...Object.fromEntries(marks.map((mark) => [mark, true])), ...(note && { note }), ...(href && { href }) };
}

function cleanBlock(block) {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return null;
  const { type, done, runs, id, name } = block;
  if (type === 'photo') return isId(id) ? { type, id } : null;
  if (type === 'file') return isId(id) && isName(name, FILE_NAME_LIMIT) ? { type, id, name } : null;
  if (type !== undefined && !TEXT_BLOCKS.includes(type)) return null;
  if (done !== undefined && (done !== true || type !== 'check')) return null;
  if (runs !== undefined && !(Array.isArray(runs) && runs.length && runs.length <= RUN_LIMIT)) return null;
  const clean = runs?.map(cleanRun);
  if (clean?.includes(null)) return null;
  return { ...(type && { type }), ...(done && { done }), ...(clean && { runs: clean }) };
}

// A copy holding only what is known, or null when anything is damaged.
export function cleanBlocks(blocks) {
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > BLOCK_LIMIT) return null;
  const clean = blocks.map(cleanBlock);
  if (clean.includes(null)) return null;
  return clean.reduce((sum, { runs = [] }) => sum + runs.length, 0) > RUN_LIMIT ? null : clean;
}

const ELEMENT = 1;
const TEXT = 3;
const DROPPED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'IMG', 'SVG', 'svg', 'MATH', 'math']);
const CONTAINERS = new Set(['UL', 'OL', 'FIGURE', 'TABLE', 'TBODY', 'SECTION', 'ARTICLE']);
const BLOCK_TAGS = new Set([...CONTAINERS, 'P', 'DIV', 'LI', 'BLOCKQUOTE', 'PRE', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

const classed = (node, name) => (node.getAttribute('class') ?? '').split(' ').includes(name);

function kindOf(node, outer) {
  const tag = node.nodeName;
  if (tag === 'UL') return { type: 'bullet' };
  if (tag === 'OL') return { type: 'number' };
  // Marked on the item, because the browser joins neighbouring lists.
  if (tag === 'LI') return classed(node, 'check') ? { type: 'check', ...(classed(node, 'done') && { done: true }) } : { type: outer.type ?? 'bullet' };
  if (/^H\d$/.test(tag)) return { type: 'heading' };
  if (tag === 'BLOCKQUOTE') return { type: 'quote' };
  return outer;
}

// Tags only: the styles a browser adds when it joins two blocks are its own, not formatting that was asked for.
function markedBy(node, marks) {
  const tag = node.nodeName;
  const next = { ...marks };
  if (tag === 'B' || tag === 'STRONG') next.bold = true;
  if (tag === 'I' || tag === 'EM') next.italic = true;
  if (['S', 'STRIKE', 'DEL'].includes(tag)) next.strike = true;
  if (tag === 'A') {
    const address = node.getAttribute('href') ?? '';
    const note = noteIdIn(address);
    if (note) next.note = note;
    else if (safeHref(address)) next.href = address;
  }
  return next;
}

const sameMarks = (a, b) => [...MARKS, 'note', 'href'].every((key) => a[key] === b[key]);

// The editor's DOM read through an allowlist: anything unknown keeps at most its words.
export function readBlocks(root) {
  const blocks = [];
  let open = null;

  const close = () => {
    if (!open) return;
    const { runs, ...kind } = open;
    const last = runs.at(-1);
    // The line break a browser keeps at the end of a block holds its height, and is not part of the text.
    if (last?.text.endsWith('\n')) {
      last.text = last.text.slice(0, -1);
      if (!last.text) runs.pop();
    }
    blocks.push({ ...kind, ...(runs.length && { runs }) });
    open = null;
  };

  const add = (raw, marks, kind) => {
    const text = raw.replaceAll('\u00a0', ' ').replaceAll('\u200b', '');
    if (!text) return;
    open ??= { ...kind, runs: [] };
    const last = open.runs.at(-1);
    if (last && sameMarks(last, marks)) last.text += text;
    else open.runs.push({ text, ...marks });
  };

  function walk(node, marks, kind) {
    for (const child of node.childNodes) {
      if (child.nodeType === TEXT) add(child.textContent, marks, kind);
      if (child.nodeType !== ELEMENT || DROPPED.has(child.nodeName)) continue;
      const id = child.getAttribute('data-file');
      if (id) {
        close();
        const type = child.getAttribute('data-type');
        blocks.push(type === 'file' ? { type, id, name: child.getAttribute('data-name') } : { type: 'photo', id });
      } else if (child.nodeName === 'BR') {
        add('\n', marks, kind);
      } else if (BLOCK_TAGS.has(child.nodeName)) {
        close();
        const inner = kindOf(child, kind);
        const before = blocks.length;
        walk(child, marks, inner);
        const isEmptyLine = !open && blocks.length === before && !CONTAINERS.has(child.nodeName);
        if (isEmptyLine) open = { ...inner, runs: [] };
        close();
      } else {
        walk(child, markedBy(child, marks), kind);
      }
    }
  }

  walk(root, {}, {});
  close();
  while (blocks.length && isBlank(blocks.at(-1))) blocks.pop();
  return blocks;
}

const isBlank = ({ type, runs }) => type === undefined && !runs;
