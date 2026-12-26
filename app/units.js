import { WORKOUT } from './workout.js';

export const UNITS = { id: 'units', label: 'Units', type: 'units', multiple: true };
export const WEIGHT_UNITS = ['kg', 'lb'];
export const KG_PER_LB = 0.45359237;
export const LENGTH_UNITS = ['cm', 'in'];
export const CM_PER_IN = 2.54;

const WEIGHT_ID = 'weight';

export const preferenceOf = (records) =>
  records.find(({ id, deleted }) => id === UNITS.id && !deleted)?.value ?? null;

export const weightUnit = (records) => preferenceOf(records)?.weight;

const toTenth = (number) => Math.round(number * 10) / 10;

export function convertWeight(amount, from, to) {
  if (from === to) return amount;
  return toTenth(to === 'kg' ? amount * KG_PER_LB : amount / KG_PER_LB);
}

export function convertLength(amount, from, to) {
  if (from === to) return amount;
  return toTenth(to === 'cm' ? amount * CM_PER_IN : amount / CM_PER_IN);
}

export function shownWeight(value, preference) {
  if (!preference?.weight || value === undefined) return value;
  const { amount, unit } = typeof value === 'number' ? { amount: value, unit: preference.unlabelledWeight } : value;
  return convertWeight(amount, unit, preference.weight);
}

export const savedWeight = (amount, preference) => (preference?.weight ? { amount, unit: preference.weight } : amount);

export const withSetUnit = (set, unit) => (unit && set.weight !== undefined ? { ...set, unit } : set);

const shownSet = ({ unit, ...set }, preference) => (set.weight === undefined
  ? set
  : { ...set, weight: convertWeight(set.weight, unit ?? preference.unlabelledWeight, preference.weight) });

// For reading only. Anything written back must start from the saved record.
export function inShownUnit(records) {
  const preference = preferenceOf(records);
  if (!preference?.weight) return records;
  return records.map((record) => {
    const { trackerId, value } = record;
    if (!value) return record;
    if (trackerId === WEIGHT_ID) return { ...record, value: shownWeight(value, preference) };
    if (trackerId !== WORKOUT.id) return record;
    const exercises = value.exercises.map((exercise) =>
      ({ ...exercise, sets: exercise.sets.map((set) => shownSet(set, preference)) }));
    return { ...record, value: { ...value, exercises } };
  });
}

export const withWeightUnit = (tracker, records) => {
  const unit = tracker.id === WEIGHT_ID && weightUnit(records);
  return unit ? { ...tracker, unit } : tracker;
};

export const nameWithUnit = (name, unit) => (unit ? `${name}, ${unit}` : name);

export const hasUnlabelledWeights = (records) => records.some(({ trackerId, value, deleted }) => {
  if (deleted) return false;
  if (trackerId === WEIGHT_ID) return typeof value === 'number';
  return trackerId === WORKOUT.id && value.exercises.some(({ sets }) =>
    sets.some(({ weight, unit }) => weight !== undefined && !unit));
});

export function planUnit(records, weight, today) {
  const existing = records.find(({ id }) => id === UNITS.id);
  const saved = preferenceOf(records);
  if (saved?.weight === weight) return [];
  const value = { ...saved, weight, unlabelledWeight: saved?.unlabelledWeight ?? weight };
  return [{ id: UNITS.id, trackerId: UNITS.id, date: saved?.weight ? existing.date : today, value }];
}

export function planLength(records, length, today) {
  const existing = records.find(({ id }) => id === UNITS.id);
  const saved = preferenceOf(records);
  if (saved?.length === length) return [];
  return [{ id: UNITS.id, trackerId: UNITS.id, date: existing?.date ?? today, value: { ...saved, length } }];
}

// `from` is the day of the reading being edited; without `value` its saved weight moves unchanged.
export function planSaveWeight(records, { date, value, from }) {
  const live = new Map(records.filter(({ deleted }) => !deleted).map((record) => [record.date, record]));
  if (date !== from && live.has(date)) return { clash: true, writes: [] };
  const original = live.get(from);
  const saved = value ?? original?.value;
  if (saved === undefined || (date === from && value === undefined)) return { writes: [] };
  const reading = { id: `${date}/${WEIGHT_ID}`, trackerId: WEIGHT_ID, date, value: saved };
  const moved = original && date !== from ? [{ ...original, value: null, deleted: true }] : [];
  return { writes: [reading, ...moved] };
}

// A unit chosen on a new device before restoring must not relabel the older weights in the backup.
export function restoredUnits(local, incoming, kept) {
  if (kept?.id !== UNITS.id || !local?.value || !incoming.value) return kept;
  const [first] = [incoming, local].filter(({ value }) => value.weight).sort((a, b) => a.date.localeCompare(b.date));
  const other = kept === local ? incoming : local;
  const value = { ...other.value, ...kept.value, ...(first && { unlabelledWeight: first.value.unlabelledWeight }) };
  return { ...kept, value, date: first?.date ?? kept.date };
}
