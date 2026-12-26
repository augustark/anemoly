import { el, button, say, isRepeatTap, twoStep } from './ui.js';

// A timer kept in localStorage: Start, then Done or Cancel. finish may resolve to why nothing was saved.
export function timer({
  action, startKey, startLabel, cancel, sinceText, isOver, overNote, done, finish,
  startFields = [],
  startedAtOf = () => localStorage.getItem(startKey),
  begin = () => localStorage.setItem(startKey, new Date().toISOString()),
}, save) {
  const element = el('div', { className: 'sleep-timer' });
  const onTap = (write) => async () => {
    if (isRepeatTap(action)) return;
    let problem;
    await save(async () => {
      problem = await write();
    });
    if (problem) say(problem);
    element.querySelector('button')?.focus({ preventScroll: true });
  };

  function nodes() {
    const startedAt = startedAtOf();
    if (!startedAt) return [...startFields, button(startLabel, onTap(begin))];
    const cancelling = twoStep({
      action: cancel.action,
      trigger: 'Cancel',
      question: cancel.question,
      confirm: 'Stop',
      run: onTap(() => localStorage.removeItem(startKey)),
      ...(cancel.label && { 'aria-label': cancel.label }),
    });
    if (isOver(startedAt, new Date().toISOString())) {
      return [el('p', { className: 'sleep-note' }, overNote), cancelling];
    }
    const { text, ...properties } = done;
    return [
      el('p', {}, `Since ${sinceText(startedAt)}`),
      button(text, onTap(finish), { className: 'wake', ...properties }),
      cancelling,
    ];
  }

  return { element, render: () => element.replaceChildren(...nodes()) };
}
