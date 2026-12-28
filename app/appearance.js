export const APPEARANCE = { id: 'appearance', label: 'Appearance', type: 'appearance', multiple: true };
export const WEEK_STARTS = ['monday', 'sunday'];
export const BAR_NAMES = ['always', 'holding'];

const DEFAULTS = { weekStart: 'monday', barNames: 'always' };

const savedRecord = (records) => records.find(({ id }) => id === APPEARANCE.id);
const savedValue = (records) => {
  const record = savedRecord(records);
  return record && !record.deleted ? record.value : undefined;
};

export const appearanceOf = (records) => ({ ...DEFAULTS, ...savedValue(records) });

export function planAppearance(records, change, today) {
  const current = appearanceOf(records);
  if (Object.entries(change).every(([name, chosen]) => current[name] === chosen)) return [];
  return [{
    id: APPEARANCE.id, trackerId: APPEARANCE.id, date: savedRecord(records)?.date ?? today,
    value: { ...savedValue(records), ...change },
  }];
}
