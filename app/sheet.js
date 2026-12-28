import { el } from './ui.js';

const HANDLE_ZONE_PX = 40;
const CLOSES_AFTER_PX = 80;

function isOutside(dialog, { clientX, clientY }) {
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  return clientX < left || clientX > right || clientY < top || clientY > bottom;
}

export function closesOutside(dialog) {
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (event) => {
    pressedOutside = event.target === dialog && isOutside(dialog, event);
  });
  dialog.addEventListener('click', (event) => {
    if (pressedOutside && isOutside(dialog, event)) dialog.close();
    pressedOutside = false;
  });
}

function closesOnDragDown(dialog) {
  let from = null;
  dialog.addEventListener('pointerdown', (event) => {
    const y = event.clientY - dialog.getBoundingClientRect().top;
    if (event.button || y < 0 || y > HANDLE_ZONE_PX || event.target !== dialog) return;
    from = event.clientY;
    dialog.setPointerCapture(event.pointerId);
  });
  dialog.addEventListener('pointermove', ({ clientY }) => {
    if (from !== null) dialog.style.translate = `0 ${Math.max(0, clientY - from)}px`;
  });
  const release = (event) => {
    if (from === null) return;
    const down = event.clientY - from;
    from = null;
    dialog.style.translate = '';
    if (event.type === 'pointerup' && down > CLOSES_AFTER_PX) dialog.close();
  };
  dialog.addEventListener('pointerup', release);
  dialog.addEventListener('pointercancel', release);
}

export function makeSheet(dialog) {
  dialog.classList.add('sheet');
  closesOutside(dialog);
  closesOnDragDown(dialog);
  dialog.addEventListener('scroll', () => dialog.classList.toggle('scrolled', dialog.scrollTop > 0));
}

// Built for one use and removed on close; focus goes back to what opened it.
export function openSheet({ title, content, actions }) {
  const opener = document.activeElement;
  const dialog = el('dialog', { 'aria-label': title },
    el('h2', {}, title), ...content, el('div', { className: 'actions' }, ...actions));
  makeSheet(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    opener?.focus?.({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
