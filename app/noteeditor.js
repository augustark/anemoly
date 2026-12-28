// The writing surface of a note: its title, its formatted text, the format bar, and what is attached.
// ponytail: execCommand is deprecated but browsers still run it, and it keeps their own Undo. The upgrade is an editor library.
import { dayLabel, localDate } from './trackers.js';
import { NOTE_TEXT_LIMIT, notesOfKind } from './notes.js';
import { noteHash, noteIdIn } from './notebook.js';
import { TITLE_LIMIT, blocksOfText, readBlocks, safeHref, isAttachment } from './noteblocks.js';
import { el, button, say } from './ui.js';
import { openMenu } from './menu.js';
import { icon, noteName } from './noterow.js';

const WEB_ADDRESS = /^https?:\/\/\S+$/;
const CHECK_BOX_PX = 32;
const LINK_LABEL_LIMIT = 40;
const DOWNLOAD_URL_LIFETIME_MS = 60_000;
const LIST_TAGS = { bullet: 'ul', number: 'ol', check: 'ul' };
const BLOCK_TAGS = { heading: 'h2', quote: 'blockquote' };

function linesOf(text) {
  const nodes = text.split('\n').flatMap((line, index) => [...(index ? [el('br')] : []), ...(line ? [line] : [])]);
  // A last line break needs one more to be seen.
  return text.endsWith('\n') ? [...nodes, el('br')] : nodes;
}

function runNode({ text, bold, italic, strike, note, href }) {
  let nodes = linesOf(text);
  const wrap = (tag, properties) => {
    nodes = [el(tag, properties, ...nodes)];
  };
  if (note) wrap('a', { href: noteHash(note), className: 'note-link' });
  if (href && safeHref(href)) wrap('a', { href });
  if (strike) wrap('s');
  if (italic) wrap('i');
  if (bold) wrap('b');
  return nodes;
}

const filled = (node, runs) => {
  node.append(...(runs ? runs.flatMap(runNode) : [el('br')]));
  return node;
};

function photoNode(id, record) {
  let picture = el('span', { className: 'small-muted' }, 'Photo not on this device');
  if (record) {
    const url = URL.createObjectURL(record.image);
    const release = () => URL.revokeObjectURL(url);
    picture = el('img', { src: url, alt: `Photo added ${dayLabel(localDate(new Date(record.createdAt)), localDate())}`, onload: release, onerror: release });
  }
  return el('figure', { className: 'photo', contentEditable: 'false', 'data-file': id, 'data-type': 'photo' }, picture);
}

// Always downloaded, and never opened or shown as a page: its bytes could be anything.
export function download(record) {
  const url = URL.createObjectURL(new Blob([record.image], { type: 'application/octet-stream' }));
  el('a', { href: url, download: record.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
}

function fileNode(id, name, record) {
  const open = button(name, () => (record ? download(record) : say('That file is not on this device.')), { className: 'file', 'aria-label': `Download ${name}` });
  open.prepend(icon('file'));
  return el('figure', { contentEditable: 'false', 'data-file': id, 'data-type': 'file', 'data-name': name }, open);
}

const attachmentNode = ({ type, id, name }, files) =>
  (type === 'file' ? fileNode(id, name, files.get(id)) : photoNode(id, files.get(id)));

function nodesOf(blocks, files) {
  const nodes = [];
  let list;
  let listType;
  for (const block of blocks) {
    const { type, done, runs } = block;
    if (LIST_TAGS[type]) {
      if (listType !== type) {
        list = el(LIST_TAGS[type]);
        nodes.push(list);
      }
      list.append(filled(el('li', type === 'check' ? { className: done ? 'check done' : 'check' } : {}), runs));
    } else if (isAttachment(block)) {
      nodes.push(attachmentNode(block, files));
    } else {
      nodes.push(filled(el(BLOCK_TAGS[type] ?? 'p'), runs));
    }
    listType = type;
  }
  return nodes;
}

const emptyLine = () => el('p', {}, el('br'));

const formatButton = (name, label, face, properties = {}) => {
  const node = button('', null, { 'data-format': name, 'aria-label': label, ...properties });
  node.append(face);
  return node;
};

// files: every attachment saved for this note, by id. Those its blocks don't place are shown at the end.
export function noteWriter(value, files, { onInput, records, id }) {
  const title = el('textarea', { className: 'note-title', rows: 1, maxLength: TITLE_LIMIT, placeholder: 'Title', 'aria-label': 'Title', value: value?.title ?? '' });
  const paper = el('div', {
    className: 'paper', contentEditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note',
  });

  const blocks = value?.blocks ?? (value?.text ? blocksOfText(value.text) : []);
  const placed = new Set(blocks.filter(isAttachment).map((block) => block.id));
  const unplaced = [...files.values()].filter((record) => !placed.has(record.id))
    .map(({ id: fileId, name }) => (name === undefined ? { type: 'photo', id: fileId } : { type: 'file', id: fileId, name }));
  paper.append(...nodesOf([...blocks, ...unplaced], files));
  if (!paper.lastElementChild || paper.lastElementChild.tagName === 'FIGURE') paper.append(emptyLine());

  const showIfEmpty = () => paper.classList.toggle('empty', !paper.textContent.trim() && !paper.querySelector('figure, li, h2, blockquote'));
  const changed = () => {
    showIfEmpty();
    onInput();
  };
  showIfEmpty();

  const selectionInPaper = () => {
    const selection = getSelection();
    return selection.rangeCount && paper.contains(selection.anchorNode) ? selection : null;
  };
  const elementAt = () => {
    const node = selectionInPaper()?.anchorNode;
    return node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  };
  const around = (selector) => {
    const found = elementAt()?.closest(selector);
    return found && paper.contains(found) && found !== paper ? found : null;
  };

  // The selection is kept, because a menu takes the focus away from the text.
  let kept = null;
  const keepSelection = () => {
    kept = selectionInPaper()?.getRangeAt(0).cloneRange() ?? null;
  };
  function returnToText() {
    const wasInText = selectionInPaper();
    paper.focus({ preventScroll: true });
    const selection = getSelection();
    if (kept && paper.contains(kept.startContainer)) {
      selection.removeAllRanges();
      selection.addRange(kept);
    } else if (!wasInText) {
      selection.selectAllChildren(paper.lastElementChild);
      selection.collapseToEnd();
    }
    kept = null;
  }

  const command = (name, argument) => document.execCommand(name, false, argument);

  const selectedItems = () => {
    const range = selectionInPaper()?.getRangeAt(0);
    return range ? [...paper.querySelectorAll('li')].filter((item) => range.intersectsNode(item)) : [];
  };

  const markItems = (items, isChecklist) => {
    for (const item of items) {
      item.classList.toggle('check', isChecklist);
      if (!isChecklist) item.classList.remove('done');
    }
  };

  function toggleList(isChecklist) {
    const item = around('li');
    if (item?.parentElement.tagName === 'UL') {
      if (item.classList.contains('check') !== isChecklist) return markItems(selectedItems(), isChecklist);
      markItems(selectedItems(), false);
      command('insertUnorderedList');
      return;
    }
    command('insertUnorderedList');
    markItems(selectedItems(), isChecklist);
  }

  function toggleTick(item) {
    item.classList.toggle('done');
    changed();
  }

  // Made with the browser's own commands, so that Undo takes it out again.
  function insertLink(href, label) {
    command('insertText', label);
    const selection = selectionInPaper();
    const range = selection.getRangeAt(0);
    range.setStart(range.endContainer, Math.max(0, range.endOffset - label.length));
    selection.removeAllRanges();
    selection.addRange(range);
    command('createLink', href);
    selection.collapseToEnd();
    command('insertText', ' ');
  }

  function apply(act) {
    returnToText();
    act();
    showPressed();
    changed();
  }

  const bold = formatButton('bold', 'Bold', el('b', {}, 'B'), { 'aria-pressed': 'false' });
  const italic = formatButton('italic', 'Italic', el('i', {}, 'I'), { 'aria-pressed': 'false' });
  const bullets = formatButton('bullets', 'List', icon('bullets'), { 'aria-pressed': 'false' });
  const checklist = formatButton('checklist', 'Checklist', icon('todo'), { 'aria-pressed': 'false' });
  const style = formatButton('style', 'Text style', 'Aa', { 'aria-haspopup': 'menu' });
  const link = formatButton('link', 'Link to a note', icon('link'), { 'aria-haspopup': 'menu' });
  const attach = formatButton('attach', 'Add a photo or file', icon('attach'), { 'aria-haspopup': 'menu' });
  const bar = el('div', { className: 'format-bar', role: 'toolbar', 'aria-label': 'Format' }, style, bold, italic, bullets, checklist, link, attach);

  function showPressed() {
    const list = around('ul, ol');
    const isCheck = Boolean(around('li.check'));
    const pressed = [
      [bold, document.queryCommandState('bold')], [italic, document.queryCommandState('italic')],
      [bullets, list?.tagName === 'UL' && !isCheck], [checklist, isCheck],
    ];
    for (const [node, isOn] of pressed) node.setAttribute('aria-pressed', String(Boolean(isOn)));
  }
  const onSelection = () => {
    if (!paper.isConnected) return document.removeEventListener('selectionchange', onSelection);
    if (selectionInPaper()) showPressed();
  };
  document.addEventListener('selectionchange', onSelection);

  const menu = (opener, label, items) => {
    keepSelection();
    openMenu(opener, { label, heading: opener === link ? label : undefined, groups: [items], focusTo: paper });
  };

  bold.onclick = () => apply(() => command('bold'));
  italic.onclick = () => apply(() => command('italic'));
  bullets.onclick = () => apply(() => toggleList(false));
  checklist.onclick = () => apply(() => toggleList(true));
  style.onclick = () => {
    const item = around('li.check');
    const block = (tag) => () => command('formatBlock', tag);
    menu(style, 'Text style', [
      ['Heading', block('h2')], ['Text', block('p')], ['Quote', block('blockquote')],
      ['Numbered list', () => command('insertOrderedList')], ['Strikethrough', () => command('strikeThrough')],
      ...(item ? [['Tick this item', () => toggleTick(item)]] : []),
    ].map(([name, act]) => ({ name, run: () => apply(act) })));
  };
  link.onclick = () => {
    // ponytail: every note in one scrolling list, a search field if it grows too long.
    const others = notesOfKind(records, 'note').filter((note) => note.id !== id);
    if (!others.length) return say('There is no other note to link to yet.');
    menu(link, 'Link to a note', others.map((other) => {
      const label = noteName(other.value).slice(0, LINK_LABEL_LIMIT);
      return { name: label, symbol: 'note', run: () => apply(() => insertLink(noteHash(other.id), label)) };
    }));
  };

  // Keeps the cursor in the text when a format button is pressed.
  bar.onmousedown = (event) => event.preventDefault();

  paper.addEventListener('focus', () => command('defaultParagraphSeparator', 'p'));
  paper.addEventListener('input', (event) => {
    // A new checklist item starts unticked.
    if (event.inputType === 'insertParagraph') {
      for (const item of paper.querySelectorAll('li.check.done')) if (!item.textContent) item.classList.remove('done');
    }
    changed();
  });
  paper.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    const item = around('li.check');
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      if (item) toggleTick(item);
      return;
    }
    // Enter on an empty heading or quote goes back to plain text, as it leaves a list.
    const block = around('h2, blockquote');
    if (block && !around('li') && !elementAt().closest('p, div, h2, blockquote').textContent) {
      event.preventDefault();
      command('formatBlock', 'p');
      changed();
    }
  });
  paper.addEventListener('paste', (event) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    const address = text.trim();
    if (WEB_ADDRESS.test(address) && safeHref(address)) insertLink(address, address);
    else if (text) command('insertText', text);
  });
  paper.addEventListener('drop', (event) => event.preventDefault());
  paper.addEventListener('click', (event) => {
    const anchor = event.target.closest('a');
    if (anchor) {
      event.preventDefault();
      const address = anchor.getAttribute('href') ?? '';
      if (noteIdIn(address)) location.hash = address;
      else if (safeHref(address)) window.open(address, '_blank', 'noopener,noreferrer');
      return;
    }
    const item = event.target.closest('li.check');
    if (item && event.clientX - item.getBoundingClientRect().left < CHECK_BOX_PX) toggleTick(item);
  });
  title.addEventListener('input', onInput);
  title.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    paper.focus({ preventScroll: true });
  });

  return {
    title,
    paper,
    bar,
    attach,
    read: () => ({ title: title.value.trim(), blocks: readBlocks(paper) }),
    isTooLong: () => paper.textContent.length > NOTE_TEXT_LIMIT,
    keepSelection,
    // Placed after the line being written. ponytail: not in the browser's Undo; Backspace takes it out.
    place(record) {
      returnToText();
      const current = around('p, h2, blockquote, ul, ol, figure');
      const top = current && [...paper.children].find((child) => child.contains(current));
      const node = record.name === undefined ? photoNode(record.id, record) : fileNode(record.id, record.name, record);
      files.set(record.id, record);
      const after = emptyLine();
      if (top) top.after(node, after);
      else paper.append(node, after);
      getSelection().collapse(after, 0);
      changed();
    },
  };
}
