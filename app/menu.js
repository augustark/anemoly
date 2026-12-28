import { el, button } from './ui.js';
import { closesOutside } from './sheet.js';

const GAP_PX = 4;
const EDGE_PX = 8;
const SVG = 'http://www.w3.org/2000/svg';
const OPENING_KEYS = ['Enter', ' ', 'ArrowDown', 'ArrowUp'];

const icon = (name) => {
  const drawn = document.createElementNS(SVG, 'svg');
  drawn.setAttribute('class', 'icon');
  drawn.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#${name}`);
  drawn.append(use);
  return drawn;
};

// groups: [[{ name, symbol?, count?, isChosen?, isDanger?, run }]]. A choice menu opens under its field, others end with their button.
// focusTo takes the focus back in place of the opener.
export function openMenu(opener, { label, heading, groups, isChoice = false, focusTo = opener }) {
  const dialog = el('dialog', { className: 'menu', 'aria-label': label });
  const item = ({ name, symbol, count, isChosen, isDanger, run }) => {
    const node = button(name, () => {
      dialog.close();
      run();
    }, { role: isChosen === undefined ? 'menuitem' : 'menuitemradio', className: isDanger ? 'danger' : '' });
    if (symbol) node.prepend(icon(symbol));
    if (count !== undefined) node.append(el('span', { className: 'menu-count' }, String(count)));
    if (isChosen !== undefined) node.setAttribute('aria-checked', String(isChosen));
    return node;
  };
  if (heading) dialog.append(el('p', {}, heading));
  dialog.append(el('div', { role: 'menu' }, ...groups.map((group) => el('div', { role: 'group' }, ...group.map(item)))));
  closesOutside(dialog);
  dialog.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const items = [...dialog.querySelectorAll('button')];
    items.at((items.indexOf(document.activeElement) + step) % items.length).focus();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (focusTo.isConnected) focusTo.focus({ preventScroll: true });
  });
  // Inside an open sheet, or the sheet would leave the menu untouchable.
  (opener.closest('dialog') ?? document.body).append(dialog);
  dialog.showModal();

  const from = opener.getBoundingClientRect();
  if (isChoice) dialog.style.minWidth = `${from.width}px`;
  dialog.style.maxWidth = `${innerWidth - 2 * EDGE_PX}px`;
  const { offsetWidth: width, offsetHeight: height } = dialog;
  const left = Math.min(isChoice ? from.left : from.right - width, innerWidth - width - EDGE_PX);
  const fitsBelow = from.bottom + height + GAP_PX < innerHeight;
  dialog.style.left = `${Math.max(EDGE_PX, left)}px`;
  dialog.style.top = `${Math.max(EDGE_PX, fitsBelow ? from.bottom + GAP_PX : from.top - height - GAP_PX)}px`;
  (dialog.querySelector('[aria-checked="true"]') ?? dialog.querySelector('button'))?.focus();
}

function openDropdown(select) {
  openMenu(select, {
    label: select.ariaLabel ?? select.labels[0]?.firstChild?.textContent ?? 'Choose',
    isChoice: true,
    groups: [[...select.options].filter((option) => !option.hidden && !option.disabled).map((option) => ({
      name: option.text,
      isChosen: option.selected,
      run() {
        if (option.selected) return;
        select.value = option.value;
        for (const type of ['input', 'change']) select.dispatchEvent(new Event(type, { bubbles: true }));
      },
    }))],
  });
}

// Every select keeps its value and label, and the app's own list takes the place of the browser's.
export function startDropdowns() {
  document.addEventListener('mousedown', (event) => {
    const select = event.target.closest('select');
    if (!select || select.disabled || event.button) return;
    event.preventDefault();
    openDropdown(select);
  });
  document.addEventListener('keydown', (event) => {
    if (!event.target.matches?.('select') || !OPENING_KEYS.includes(event.key)) return;
    event.preventDefault();
    openDropdown(event.target);
  });
}
