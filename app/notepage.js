// One thought, to-do, note or wish on its own page, saved as it is written.
import { localDate, shiftDay, dayLabel } from './trackers.js';
import {
  NOTEBOOK_NAME_LIMIT, PRIORITIES, WISH_KINDS, ASK_AGAIN_DAYS, WISH_ENDS, WAITS_FOR_LIMIT, URL_LIMIT, aboutText, askLater,
  liveNotes, planRemoveNote, planWrite, shortened, stepsOf, wishKind,
} from './notes.js';
import { linkable, linksOf, matchNotebook, noteHash, noteIdIn, notebookNames, planLink, thoughtsIn } from './notebook.js';
import { attachmentIds, safeHref, textOf, TITLE_LIMIT } from './noteblocks.js';
import {
  SAVE_FAILED, change, dayInSentence, icon, iconButton, kindName, loadNotes, loadRowDetails, moreButton, offeredProjects,
  openItem, tick, detailOf, rememberOpened, noteName,
} from './noterow.js';
import { noteWriter } from './noteeditor.js';
import { habitList } from './habits.js';
import { habitRecords } from './habitactions.js';
import { photoSection } from './photosection.js';
import { shrunk, FILE_SIZE_LIMIT, FILE_SIZE_LIMIT_MB, FILE_NAME_LIMIT, FILE_TYPE_LIMIT } from './photos.js';
import { openSheet } from './sheet.js';
import { openMenu } from './menu.js';
import { dateSheet } from './pickers.js';
import { notePane, redrawNotesList } from './notespage.js';
import { byId, el, button, field, say, enqueue, undoToast, wideWindow } from './ui.js';
import { addPhotos, getSettings, photosOf, removePhoto } from './store.js';

const LOAD_FAILED = "Couldn't open that note. Close the app and open it again.";
const SAVE_AFTER_MS = 300;
// A page being reloaded or closed can stop a save halfway. Its words wait here until one is known to have landed.
const UNSAVED_KEY = 'anemoly.unsavedNote';
const NEW_PAGE = '#/notes/new/';
const STEP_PAGE = `${NEW_PAGE}step/`;
const NEW_NOTEBOOK = '\u0000new';
const PROMPTS = { inbox: 'What’s on your mind?', todo: 'What needs doing?', wish: 'What do you wish for? Big or small.' };
const DAYS_IN_WEEK = 7;

let openPage = null;

const writeNote = ({ id, sent, today, initial }) => change((current) => planWrite(current, id, sent, today, initial));

function keepUnsaved(unsaved) {
  try {
    localStorage.setItem(UNSAVED_KEY, unsaved);
  } catch (error) {
    console.warn(error);
  }
}

// Run when the app starts.
export async function recoverUnsaved() {
  const unsaved = localStorage.getItem(UNSAVED_KEY);
  if (!unsaved) return;
  const request = JSON.parse(unsaved);
  const problem = await writeNote(request);
  localStorage.removeItem(UNSAVED_KEY);
  // A reload while a new note was being written comes back to that note, not to an empty one.
  if (!problem && location.hash.startsWith(NEW_PAGE)) history.replaceState(history.state, '', noteHash(request.id));
}

// Called before another page is shown.
export function leaveNotePage() {
  const page = openPage;
  openPage = null;
  page?.leave();
}

const flushOpenPage = () => openPage?.flush();
addEventListener('pagehide', flushOpenPage);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushOpenPage();
});

const heading = (title, side) => el('div', { className: 'headed' }, el('h2', {}, title), ...(side ? [el('span', { className: 'count' }, side)] : []));
const muted = (text) => el('p', { className: 'small-muted' }, text);
const group = (title, ...children) => el('section', { className: 'card form-group' }, el('h3', {}, title), ...children);
const buttonRow = (...buttons) => el('div', { className: 'actions' }, ...buttons);
const formRow = (name, control) => el('label', { className: 'form-row' }, el('span', {}, name), control);

function switchOf(label, names, chosen, choose) {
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

const selectOf = (label, entries, chosen, choose) => {
  const select = el('select', { 'aria-label': label },
    ...entries.map(([value, name]) => el('option', { value, defaultSelected: value === chosen }, name)));
  select.onchange = () => choose(select.value, select);
  return select;
};

const textSheet = (title, label, properties, save) => {
  const input = el('input', { autocomplete: 'off', ...properties });
  const form = el('form', { noValidate: true }, field(label, input));
  const submit = () => {
    if (save(input.value.trim()) === false) return;
    dialog.close();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    submit();
  };
  const dialog = openSheet({ title, content: [form], actions: [button('Save', submit, { className: 'main' }), button('Cancel', () => dialog.close())] });
  input.focus();
};

const rowList = (rows) => el('ul', { className: 'item-list' }, ...rows);

const linkRow = (note, control) => el('li', { className: 'item' },
  openItem(noteHash(note.id), noteName(note.value)), ...(control ? [control] : []));

function duePicker(due, choose) {
  const today = localDate();
  const near = { '': 'No date', [today]: 'Today', [shiftDay(today, 1)]: 'Tomorrow', [shiftDay(today, DAYS_IN_WEEK)]: 'In a week' };
  const current = due ?? '';
  const entries = [...(current in near ? [] : [[current, dayLabel(current, today)]]), ...Object.entries(near), ['pick', 'Pick a date']];
  const select = selectOf('Date', entries, current, (value) => {
    if (value !== 'pick') return choose(value);
    // Closing the date sheet without a choice leaves the old date showing.
    select.value = current;
    dateSheet({ title: 'Date', start: current, min: '2000-01-01', clearable: true }, (date) => choose(date ?? ''));
  });
  return select;
}

// target: { id } of a saved entry, or { kind, stepFor } of one being written.
async function buildPage(target) {
  await loadRowDetails();
  const records = await loadNotes();
  const today = localDate();
  const id = target.id ?? crypto.randomUUID();
  const entry = liveNotes(records).find((record) => record.id === id);
  const main = byId('notes');
  const isWide = wideWindow.matches;
  const host = isWide ? await notePane(entry?.value.kind ?? target.kind ?? 'note') : byId('notes-content');
  const actions = isWide ? el('span', { className: 'title-actions' }) : byId('notes-actions');
  if (!isWide) {
    main.classList.remove('writing');
    main.dataset.view = 'note';
  }
  if (target.id && !entry) {
    if (!isWide) byId('notes-title').textContent = 'Note';
    actions.replaceChildren();
    host.replaceChildren(el('p', { className: 'empty' }, 'This note was removed.'), el('p', {}, el('a', { href: '#/notes/kept' }, 'All notebooks')));
    return;
  }
  const value = { ...(entry?.value ?? { kind: target.kind, ...(target.stepFor && { stepFor: target.stepFor }) }) };
  const { kind } = value;
  const startHash = location.hash;
  if (entry) rememberOpened(id);
  const attached = new Map((await photosOf(id)).map((record) => [record.id, record]));
  const about = aboutText(value.about, habitList(await habitRecords(), await getSettings()));
  const createdAt = value.createdAt ?? new Date().toISOString();

  const changes = {};
  let wrote = false;
  let dirty = false;
  let isSaved = Boolean(entry);
  let timer;
  let writer;
  let area;

  const content = () => (writer ? writer.read() : { text: area.value });
  const textNow = () => (writer ? textOf(writer.title.value.trim(), writer.read().blocks) : area.value.trim());

  function flush() {
    clearTimeout(timer);
    if (!dirty || !textNow()) return Promise.resolve();
    dirty = false;
    const sent = { ...changes, ...(wrote && content()) };
    const request = { id, sent, today, initial: { kind, createdAt, ...(value.stepFor && { stepFor: value.stepFor }) } };
    const unsaved = JSON.stringify(request);
    keepUnsaved(unsaved);
    // Started now rather than in the queue: a page being left runs nothing that still waits its turn.
    const write = writeNote(request);
    return enqueue(async () => {
      const problem = await write;
      say(problem ?? '');
      if (problem) {
        dirty = true;
        return;
      }
      isSaved = true;
      // Unless later words are already waiting there.
      if (localStorage.getItem(UNSAVED_KEY) === unsaved) localStorage.removeItem(UNSAVED_KEY);
      if (!target.id && location.hash === startHash) history.replaceState(history.state, '', noteHash(id));
      if (isWide && host.isConnected && host.contains(area ?? writer.paper)) await redrawNotesList();
    }, SAVE_FAILED);
  }

  function edited() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(flush, SAVE_AFTER_MS);
  }

  const set = (update) => {
    Object.assign(changes, update);
    Object.assign(value, update);
    edited();
  };

  const written = () => {
    wrote = true;
    edited();
    showHistory();
  };

  function leave() {
    const isEmpty = !textNow();
    const used = writer && wrote && !isEmpty ? attachmentIds(writer.read().blocks) : null;
    const tooLong = writer?.isTooLong();
    flush();
    // Queued at once, so the page shown next reads after it.
    enqueue(async () => {
      if (isEmpty && !target.id && isSaved) await change((current) => planRemoveNote(current, id));
      if (isEmpty && target.id && wrote) say('An empty note isn’t saved, so its last words were kept.');
      // What was taken out of the text is removed only now, so that Undo could still bring it back.
      if (used && !tooLong && !dirty) {
        for (const record of attached.values()) if (!used.includes(record.id)) await removePhoto(record.id);
      }
    }, SAVE_FAILED);
  }

  const redraw = () => dispatchEvent(new Event('redraw'));
  const connect = async (other, linked) => {
    await flush();
    if (!isSaved) return say('Write something first.');
    await enqueue(async () => say(await change((current) => planLink(current, id, other, linked)) ?? ''), SAVE_FAILED);
    redraw();
  };

  const writtenLine = muted([`Written ${dayInSentence(entry?.date ?? today)}`, about && `about ${about}`].filter(Boolean).join(', '));
  const { to, from } = linksOf(records, id);
  const listed = to.filter((note) => value.links?.includes(note.id));
  const thoughts = thoughtsIn(records, id);
  const removeLinkRows = listed.map((note) => linkRow(note,
    iconButton('trash', `Remove link: ${shortened(note.value.text)}`, () => connect(note.id, false))));
  const connections = [
    ...(from.length ? [heading('Linked from'), rowList(from.map((note) => linkRow(note)))] : []),
    ...(thoughts.length ? [heading('Made from', `${thoughts.length} ${thoughts.length === 1 ? 'thought' : 'thoughts'}`),
      rowList(thoughts.map((thought) => el('li', { className: 'item' },
        openItem(noteHash(thought.id), thought.value.text, dayLabel(thought.date, today)))))] : []),
  ];

  if (!isWide) byId('notes-title').textContent = kindName(kind);
  const menuEntry = { id, date: today, value: { createdAt, text: '', ...value } };
  const more = moreButton(menuEntry, async () => {
    await enqueue(async () => {}, SAVE_FAILED);
    const current = liveNotes(await loadNotes()).find((record) => record.id === id);
    if (current) redraw();
    else if (history.state?.fromApp) history.back();
    else location.hash = '#/notes';
  }, 'More');
  const openMore = more.onclick;
  more.onclick = async () => {
    await flush();
    if (!isSaved) return say('Write something first.');
    const current = liveNotes(await loadNotes()).find((record) => record.id === id);
    Object.assign(menuEntry, current);
    openMore();
  };

  let showHistory = () => {};
  const projectChoice = () => {
    const offered = offeredProjects(value.project);
    if (!offered.length) return null;
    return selectOf('Project', [['', 'No project'], ...offered.map(({ id: projectId, name }) => [projectId, name])], value.project ?? '',
      (project) => set({ project }));
  };

  if (kind === 'note') {
    writer = noteWriter(entry?.value, attached, { onInput: written, records, id });

    const undo = iconButton('undo', 'Undo', () => document.execCommand('undo'), { className: 'icon-button while-writing' });
    const redo = iconButton('redo', 'Redo', () => document.execCommand('redo'), { className: 'icon-button while-writing' });
    const done = iconButton('check', 'Done editing', () => stopWriting(), { className: 'icon-button while-writing' });
    for (const node of [undo, redo, done]) node.onmousedown = (event) => event.preventDefault();
    showHistory = () => {
      undo.disabled = !document.queryCommandEnabled('undo');
      redo.disabled = !document.queryCommandEnabled('redo');
    };
    actions.replaceChildren(undo, redo, done, more);

    const stopWriting = () => {
      main.classList.remove('writing');
      document.activeElement?.blur();
      flush();
    };

    const pick = (accept, isPhoto) => {
      const input = el('input', { type: 'file', accept, multiple: true });
      input.onchange = async () => {
        for (const file of input.files) {
          if (!isPhoto && file.size > FILE_SIZE_LIMIT) {
            say(`${file.name} is too big. A file can be up to ${FILE_SIZE_LIMIT_MB} MB.`);
            continue;
          }
          const image = isPhoto ? await shrunk(file) : file;
          if (!image) {
            say("One picture couldn't be opened.");
            continue;
          }
          const record = {
            id: crypto.randomUUID(), createdAt: new Date().toISOString(), image,
            ...(!isPhoto && { name: file.name.slice(-FILE_NAME_LIMIT) || 'File', type: file.type.slice(0, FILE_TYPE_LIMIT) }),
          };
          writer.place(record);
          await flush();
          await enqueue(async () => {
            if (!await addPhotos(id, [record])) say('This note was removed, so nothing was added.');
          }, "Couldn't save that. The phone may be out of space.");
        }
      };
      input.click();
    };
    writer.attach.onclick = () => {
      writer.keepSelection();
      openMenu(writer.attach, {
        label: 'Add a photo or file', focusTo: writer.paper,
        groups: [[{ name: 'Photo', symbol: 'picture', run: () => pick('image/*', true) }, { name: 'File', symbol: 'file', run: () => pick('', false) }]],
      });
    };

    const notebooks = () => [['', 'No notebook'], ...notebookNames(records).map((name) => [name, name]),
      ...(value.notebook && !notebookNames(records).includes(value.notebook) ? [[value.notebook, value.notebook]] : []),
      [NEW_NOTEBOOK, 'New notebook']];
    const notebook = selectOf('Notebook', notebooks(), value.notebook ?? '', (chosen, select) => {
      if (chosen !== NEW_NOTEBOOK) return set({ notebook: chosen });
      select.value = value.notebook ?? '';
      textSheet('New notebook', 'Notebook name', { type: 'text', maxLength: NOTEBOOK_NAME_LIMIT }, (typed) => {
        const name = matchNotebook(notebookNames(records), typed);
        if (!name) return false;
        set({ notebook: name });
        if (![...select.options].some((option) => option.value === name)) select.add(el('option', { value: name }, name), select.length - 1);
        select.value = name;
      });
    });

    const tools = el('div', { className: 'writing-tools while-writing' },
      el('div', { className: 'places' }, notebook, ...[projectChoice()].filter(Boolean)), writer.bar, ...(isWide ? [actions] : []));
    host.replaceChildren(el('div', { className: 'writer' },
      ...(isWide ? [tools] : []),
      writer.title, writer.paper, writtenLine, ...connections,
      ...(listed.length ? [heading('Links to'), rowList(removeLinkRows)] : []),
      ...(isWide ? [] : [tools])));
    host.firstElementChild.addEventListener('focusin', (event) => {
      if (event.target !== writer.title && event.target !== writer.paper) return;
      if (!isWide) main.classList.add('writing');
      showHistory();
    });
    host.firstElementChild.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') stopWriting();
    });
    host.firstElementChild.addEventListener('click', (event) => {
      if (event.target.classList.contains('writer')) writer.paper.focus({ preventScroll: true });
    });
  } else {
    area = el('textarea', { className: 'editor boxed', rows: 3, 'aria-label': kindName(kind), placeholder: PROMPTS[kind], value: value.text ?? '' });
    area.oninput = written;
    actions.replaceChildren(more);
    const fields = el('div', {});
    const photos = photoSection(id, async () => {
      await flush();
      if (!isSaved) say('Write something first.');
      return isSaved;
    });
    const others = linkable(records, id);
    const linkButton = button('Link to a note', () => openMenu(linkButton, {
      label: 'Link to a note', heading: 'Link to a note',
      groups: [others.map((note) => ({ name: noteName(note.value), symbol: 'note', run: () => connect(note.id, true) }))],
    }), { hidden: !others.length });

    const urlList = el('ul', { className: 'item-list' });
    const showUrls = () => urlList.replaceChildren(...(value.urls ?? []).map((url) => el('li', { className: 'item' },
      el('a', { className: 'open-item', href: safeHref(url), target: '_blank', rel: 'noopener noreferrer' }, el('span', { className: 'clamp' }, url)),
      iconButton('trash', `Remove web link: ${url}`, () => {
        set({ urls: value.urls.filter((other) => other !== url) });
        showUrls();
      }))));
    showUrls();
    const addUrl = button('Add a web link', () => textSheet('Web link', 'Address', { type: 'url', placeholder: 'https://' }, (typed) => {
      const url = safeHref(typed) ?? safeHref(`https://${typed}`);
      if (!typed || !url || /^[a-z][a-z0-9+.-]*:/i.test(typed) !== /^https?:/i.test(typed)) {
        say('Only web addresses that start with http or https.');
        return false;
      }
      if ((value.urls?.length ?? 0) >= URL_LIMIT) return say(`Use at most ${URL_LIMIT} web links.`);
      set({ urls: [...new Set([...(value.urls ?? []), url])] });
      showUrls();
    }), { hidden: kind !== 'wish' });

    const attachments = group('Photos and links', rowList(removeLinkRows), urlList, photos.list,
      buttonRow(photos.add, linkButton, addUrl), photos.input);

    const showFields = () => {
      const focused = fields.contains(document.activeElement) ? document.activeElement : null;
      const label = focused?.getAttribute('aria-label') ?? focused?.textContent;
      fields.replaceChildren(...FIELDS[kind]?.() ?? []);
      if (label) [...fields.querySelectorAll('button, select')].find((node) => (node.getAttribute('aria-label') ?? node.textContent) === label)?.focus();
    };
    const setAndShow = (update) => {
      set(update);
      showFields();
    };

    const textInput = (name, key, properties, read = (typed) => typed) => {
      const input = el('input', { type: 'text', autocomplete: 'off', value: value[key] ?? '', ...properties });
      input.oninput = () => {
        const next = read(input.value);
        if (next !== null) set({ [key]: next });
      };
      return field(name, input);
    };

    const FIELDS = {
      todo: () => [group('Plan',
        formRow('Date', duePicker(value.due, (due) => setAndShow({ due }))),
        el('div', {}, el('span', { className: 'small-muted' }, 'Priority'),
          switchOf('Priority', { high: PRIORITIES.high, normal: 'Normal', low: PRIORITIES.low }, value.priority ?? 'normal',
            (priority) => set({ priority: priority === 'normal' ? undefined : priority }))),
        ...[projectChoice()].filter(Boolean).map((select) => formRow('Project', select)))],
      wish: () => {
        const kindOfWish = wishKind(value);
        const isLater = Boolean(value.notYet);
        const priceProblem = el('p', { className: 'small-muted', role: 'status' });
        const price = textInput('Price (optional)', 'price', { inputMode: 'decimal' }, (typed) => {
          const number = Number(typed);
          const isPrice = /^\d+(\.\d{1,2})?$/.test(typed.trim()) && number > 0;
          priceProblem.textContent = !typed.trim() || isPrice ? '' : 'Enter a number above 0, such as 110 or 12.50.';
          if (!typed.trim()) return undefined;
          return isPrice ? number : null;
        });
        return [
          ...(value.endedAs ? [muted(`${WISH_ENDS[value.endedAs]}, ${dayInSentence(value.endedOn)}.`)] : []),
          group('What kind of wish',
            switchOf('What kind of wish', WISH_KINDS, kindOfWish, (chosen) => setAndShow({ wishKind: chosen })),
            ...(kindOfWish === 'have' ? [
              el('div', {}, el('span', { className: 'small-muted' }, 'How much it matters'),
                switchOf('How much it matters', { want: 'Want', need: 'Need' }, value.need ? 'need' : 'want',
                  (chosen) => set({ need: chosen === 'need' }))),
              price, priceProblem] : [])),
          group('When',
            switchOf('When', { now: 'Now', later: 'Not yet' }, isLater ? 'later' : 'now',
              (chosen) => setAndShow(chosen === 'later' ? askLater(value, today) : { notYet: undefined, lookAgain: undefined })),
            ...(isLater ? [
              textInput('It waits for (optional)', 'waitsFor', { maxLength: WAITS_FOR_LIMIT, placeholder: 'more time, money, courage' }),
              formRow('Look again', selectOf('Look again', Object.entries(ASK_AGAIN_DAYS), String(value.askEvery),
                (days) => setAndShow(askLater({ askEvery: Number(days) }, today)))),
              muted(`Back at the top of your wishlist ${value.lookAgain <= today ? 'today' : `on ${dayLabel(value.lookAgain, today)}`}.`),
            ] : [])),
          stepsGroup(),
        ];
      },
    };

    function stepsGroup() {
      const steps = stepsOf(records, id);
      return group('Steps',
        ...(steps.length ? [rowList(steps.map((step) => el('li', { className: 'item' },
          tick(step, redraw), openItem(noteHash(step.id), step.value.text, detailOf(step)))))] : [muted('Small to-dos that bring it closer.')]),
        buttonRow(button('Add a step', async () => {
          await flush();
          if (!isSaved) return say('Write the wish first.');
          location.hash = `${STEP_PAGE}${encodeURIComponent(id)}`;
        })));
    }

    const wish = value.stepFor && liveNotes(records).find((record) => record.id === value.stepFor);
    showFields();
    host.replaceChildren(el('div', {},
      ...(isWide ? [el('div', { className: 'headed' }, el('h2', {}, kindName(kind)), actions)] : []), area, writtenLine, fields,
      ...(wish ? [heading('A step for'), rowList([linkRow(wish)])] : []),
      attachments, ...connections));
    await photos.refresh();
    if (!entry) area.focus();
  }

  openPage = { flush, leave };
  if (writer && !entry) writer.title.focus();
}

const showItem = (target) => ({
  id: 'notes',
  full: 'write',
  show: () => enqueue(() => {
    if (!wideWindow.matches) byId('notes-content').replaceChildren();
    return buildPage(target);
  }, LOAD_FAILED),
});

export function notePageFor(hash) {
  const id = noteIdIn(hash);
  if (id) return showItem({ id });
  if (!hash.startsWith(NEW_PAGE)) return undefined;
  if (hash.startsWith(STEP_PAGE)) return showItem({ kind: 'todo', stepFor: decodeURIComponent(hash.slice(STEP_PAGE.length)) });
  const kind = hash.slice(NEW_PAGE.length);
  return ['inbox', 'todo', 'note', 'wish'].includes(kind) ? showItem({ kind }) : undefined;
}
