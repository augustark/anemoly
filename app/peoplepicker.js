import { el, button } from './ui.js';
import { namesOf, personList, toggled } from './people.js';

// Forms are built at many depths, so the latest list is kept here for the ones opened later.
let people = [];

export const setPeople = (records) => {
  people = personList(records);
};

export function showPeople(root, records) {
  setPeople(records);
  for (const node of root.querySelectorAll('.people-choice')) node.render();
}

// Without onToggle the choice is held here, for a form to read when it is saved.
export function peopleFold(title, label, onToggle) {
  const summary = el('summary', {}, title);
  const options = el('div', { className: 'options', role: 'group', 'aria-label': label });
  const element = el('details', { className: 'reasons people-choice' }, summary, options);
  const buttons = new Map();
  let chosen = [];

  const showSummary = () => {
    const names = element.open ? [] : namesOf(chosen, people);
    const suffix = names.length ? `: ${names.join(', ')}` : '';
    summary.textContent = title + suffix;
    summary.setAttribute('aria-label', label + suffix);
  };
  const toggle = onToggle ?? ((id) => {
    chosen = toggled(chosen, id);
    render();
  });
  // Buttons are inserted, never rebuilt, so the focused one stays in place.
  function render() {
    for (const [id, node] of buttons) {
      if (people.some((person) => person.id === id)) continue;
      node.remove();
      buttons.delete(id);
    }
    people.forEach(({ id, name }, index) => {
      if (!buttons.has(id)) buttons.set(id, button(name, () => toggle(id)));
      const node = buttons.get(id);
      node.textContent = name;
      node.setAttribute('aria-pressed', String(chosen.includes(id)));
      if (options.children[index] !== node) options.insertBefore(node, options.children[index] ?? null);
    });
    element.hidden = !people.length;
    showSummary();
  }
  element.ontoggle = showSummary;
  element.render = render;

  return {
    element,
    show(ids = []) {
      chosen = ids;
      render();
    },
    chosen: () => chosen,
    chosenNames: () => namesOf(chosen, people),
  };
}
