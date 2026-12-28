import { WORKOUT } from './workout.js';
import { withWas } from './trackers.js';

export const UNITS = { id: 'units', label: 'Units', type: 'units', multiple: true };
export const WEIGHT_UNITS = ['kg', 'lb'];
export const KG_PER_LB = 0.45359237;
export const LENGTH_UNITS = ['cm', 'in'];
export const CM_PER_IN = 2.54;

const WEIGHT_ID = 'weight';

const DEFAULTS = { weight: 'kg', unlabelledWeight: 'kg' };

const savedPreference = (records) => records.find(({ id, deleted }) => id === UNITS.id && !deleted)?.value;

export const preferenceOf = (records) => ({ ...DEFAULTS, ...savedPreference(records) });

export const weightUnit = (records) => preferenceOf(records).weight;

export const currencyOf = (records) => preferenceOf(records).currency ?? '';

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

function planPreference(records, change, today) {
  const existing = records.find(({ id }) => id === UNITS.id);
  return [{ id: UNITS.id, trackerId: UNITS.id, date: existing?.date ?? today, value: { ...savedPreference(records), ...change } }];
}

export function planUnit(records, weight, today) {
  const saved = preferenceOf(records);
  if (saved.weight === weight) return [];
  // The date of the first weight choice decides whose unlabelled unit wins a restore.
  const isFirstChoice = !savedPreference(records)?.weight;
  const [write] = planPreference(records, { weight, unlabelledWeight: saved.unlabelledWeight }, today);
  return [isFirstChoice ? { ...write, date: today } : write];
}

export const planLength = (records, length, today) =>
  (preferenceOf(records).length === length ? [] : planPreference(records, { length }, today));

export const planCurrency = (records, currency, today) =>
  (currencyOf(records) === currency ? [] : planPreference(records, { currency }, today));

// `from` is the day of the reading being edited; without `value` its saved weight moves unchanged.
// `replace` writes over a weight already on the day.
export function planSaveWeight(records, { date, value, from, time, note, replace }) {
  const live = new Map(records.filter(({ deleted }) => !deleted).map((record) => [record.date, record]));
  const target = live.get(date);
  if (date !== from && target && !replace) return { clash: true, writes: [] };
  const original = live.get(from);
  const overwritten = target ?? original;
  const saved = value ?? original?.value;
  const isUnchanged = date === from && value === undefined
    && (time ?? original?.time) === original?.time && (note ?? original?.note ?? '') === (original?.note ?? '');
  if (saved === undefined || isUnchanged) return { writes: [] };
  const details = { time: time ?? original?.time, note: note ?? original?.note };
  const reading = withWas(overwritten, {
    id: `${date}/${WEIGHT_ID}`, trackerId: WEIGHT_ID, date, value: saved,
    ...(details.time && { time: details.time }), ...(details.note && { note: details.note }),
  });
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
