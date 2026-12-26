import { PEOPLE_DETAILS, planNames, toggled } from './people.js';
import { peopleFold } from './peoplepicker.js';
import { changeTracker, savedValue } from './store.js';

export function addNames(control, tracker, date, commit) {
  const showGroups = control.show;
  const fold = peopleFold('Names', 'Names of people', (id) => commit(control, tracker, date, async () => {
    // A queued tap can arrive after the last group was cleared.
    if (await savedValue(tracker, date) === null) return;
    await changeTracker(PEOPLE_DETAILS.id, (records) => planNames(date, records, (ids) => toggled(ids, id)));
  }));

  control.show = (entries) => {
    const reading = entries.find(({ trackerId }) => trackerId === tracker.id);
    showGroups(reading ? [reading] : []);
    fold.show(reading && entries.find(({ trackerId }) => trackerId === PEOPLE_DETAILS.id)?.value.people);
    if (reading) return;
    fold.element.hidden = true;
    fold.element.open = false;
  };
  control.element.append(fold.element);
  return control;
}
