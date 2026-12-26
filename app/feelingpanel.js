import { FEELING_NOTE_LIMIT, REASON_LIMIT, matchReason, planDetails, sortedReasons } from './feelings.js';
import { el, button, say } from './ui.js';
import { changeTracker, savedValue } from './store.js';

const TITLE = 'Reasons and note';

// choices is shared by the three trackers on one day, so a new reason reaches the others when the day is next shown.
export function addDetails(control, tracker, date, choices, commit) {
  const showLevels = control.show;
  const summary = el('summary', {}, TITLE);
  const reasons = el('div', { className: 'options', role: 'group', 'aria-label': `${tracker.label} reasons` });
  const own = el('input', { type: 'text', maxLength: REASON_LIMIT, autocomplete: 'off', placeholder: 'Your own reason', 'aria-label': `Your own ${tracker.label.toLowerCase()} reason` });
  const add = el('form', { className: 'add-form', noValidate: true }, own, el('button', { type: 'submit' }, 'Add'));
  const note = el('input', { type: 'text', maxLength: FEELING_NOTE_LIMIT, autocomplete: 'off' });
  const panel = el('details', { className: 'reasons', hidden: true },
    summary, reasons, add, el('label', { className: 'field' }, 'Note', note));
  const buttons = new Map();
  let saved = {};
  let hadReading;

  const write = (change) => commit(control, tracker, date, async () => {
    // A queued tap can arrive after the level was cleared.
    if (await savedValue(tracker, date) === null) return;
    await changeTracker(tracker.detailsId, (records) => planDetails(tracker, date, records, change));
  });

  const toggle = (reason) => write(({ reasons: chosen = [], note: text }) => ({
    reasons: chosen.includes(reason) ? chosen.filter((other) => other !== reason) : [...chosen, reason],
    note: text,
  }));

  const showSummary = () => {
    const parts = [...(saved.reasons ?? []), ...(saved.note ? ['note'] : [])];
    summary.textContent = panel.open || !parts.length ? TITLE : `${TITLE}: ${parts.join(', ')}`;
  };
  panel.ontoggle = showSummary;

  // Buttons are inserted, never rebuilt, so the focused one stays in place.
  const showReasons = () => {
    sortedReasons([...choices, ...buttons.keys()]).forEach((reason, index) => {
      if (!buttons.has(reason)) buttons.set(reason, button(reason, () => toggle(reason)));
      const node = buttons.get(reason);
      node.setAttribute('aria-pressed', String(Boolean(saved.reasons?.includes(reason))));
      if (reasons.children[index] !== node) reasons.insertBefore(node, reasons.children[index] ?? null);
    });
  };

  add.onsubmit = async (event) => {
    event.preventDefault();
    const typed = own.value;
    const reason = matchReason(buttons.keys(), typed);
    if (!reason) return say('Enter a reason.');
    const added = await write(({ reasons: chosen = [], note: text }) => ({ reasons: [...new Set([...chosen, reason])], note: text }));
    if (added && own.value === typed) own.value = '';
  };

  note.onchange = () => {
    const text = note.value;
    write(({ reasons: chosen }) => ({ reasons: chosen, note: text }));
  };

  control.show = (entries) => {
    const reading = entries.find(({ trackerId }) => trackerId === tracker.id);
    showLevels(reading ? [reading] : []);
    const before = saved.note ?? '';
    saved = (reading && entries.find(({ trackerId }) => trackerId === tracker.detailsId)?.value) || {};
    // Only a changed saved note replaces the field, so half-typed text survives a tap elsewhere.
    if ((saved.note ?? '') !== before) note.value = saved.note ?? '';
    for (const reason of saved.reasons ?? []) choices.add(reason);
    showReasons();
    if (reading && hadReading === false) panel.open = true;
    if (!reading) panel.open = false;
    hadReading = Boolean(reading);
    panel.hidden = !reading;
    showSummary();
  };
  control.element.append(panel);
  return control;
}
