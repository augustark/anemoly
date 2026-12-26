import { parseNumber } from './trackers.js';
import { convertLength } from './units.js';

export const MEASUREMENT = { id: 'measurement', label: 'Measurement', type: 'measurement', multiple: true };
export const MEASURED_PARTS = { id: 'measured-parts', label: 'Measured parts', type: 'measuredParts', multiple: true };
export const MEASUREMENT_IDS = [MEASUREMENT.id, MEASURED_PARTS.id];

// Keys are saved in records and backups, so they never change.
export const PARTS = [
  ['waist', 'Waist'], ['hips', 'Hips'], ['chest', 'Chest'], ['shoulders', 'Shoulders'], ['neck', 'Neck'],
  ['left-arm', 'Left arm'], ['right-arm', 'Right arm'], ['left-thigh', 'Left thigh'], ['right-thigh', 'Right thigh'],
  ['left-calf', 'Left calf'], ['right-calf', 'Right calf'],
].map(([key, label]) => ({ key, label }));
export const PART_KEYS = PARTS.map(({ key }) => key);

const LONGEST = { cm: 500, in: 200 };
export const lengthRules = (unit) => ({ min: 0, aboveMin: true, max: LONGEST[unit] });

export const measurementId = (date, part) => `${date}-${MEASUREMENT.id}-${part}`;

const reading = (date, value) => ({ id: measurementId(date, value.part), trackerId: MEASUREMENT.id, date, value });

export const shownLength = ({ length, unit }, to) => convertLength(length, unit, to);

export function chosenParts(records) {
  const saved = records.find(({ id, deleted }) => id === MEASURED_PARTS.id && !deleted)?.value.parts ?? [];
  return PART_KEYS.filter((key) => saved.includes(key));
}

export function planTogglePart(records, part, today) {
  const existing = records.find(({ id }) => id === MEASURED_PARTS.id);
  const chosen = chosenParts(records);
  const parts = PART_KEYS.filter((key) => chosen.includes(key) !== (key === part));
  return [{ id: MEASURED_PARTS.id, trackerId: MEASURED_PARTS.id, date: existing?.date ?? today, value: { parts } }];
}

const liveReadings = (records) =>
  records.filter(({ trackerId, deleted }) => trackerId === MEASUREMENT.id && !deleted);

// Oldest first.
export const readingsOfPart = (records, part, today) => liveReadings(records)
  .filter(({ date, value }) => value.part === part && date <= today)
  .sort((a, b) => a.date.localeCompare(b.date));

export const lastMeasured = (records, parts, today) =>
  parts.flatMap((part) => readingsOfPart(records, part, today).slice(-1).map(({ date }) => date)).sort().at(-1);

// `texts` maps part keys to what was typed. Empty fields are left out.
export function parseMeasurements(texts, unit) {
  const lengths = [];
  for (const { key, label } of PARTS) {
    const { value, error } = parseNumber(texts[key] ?? '', lengthRules(unit));
    if (error) return { error: `${label}: ${error}`, part: key };
    if (value !== null) lengths.push({ part: key, length: value, unit });
  }
  return { lengths };
}

export const planMeasure = (date, lengths) => lengths.map((value) => reading(date, value));

// Without `value` the saved number and unit move unchanged.
export function planEditMeasurement(records, { id, date, value }) {
  const original = liveReadings(records).find((record) => record.id === id);
  if (!original || (date === original.date && value === undefined)) return { writes: [] };
  const saved = value ?? original.value;
  const moved = date !== original.date;
  if (moved && liveReadings(records).some((record) => record.id === measurementId(date, saved.part))) {
    return { clash: true, writes: [] };
  }
  return { writes: [reading(date, saved), ...(moved ? [{ ...original, value: null, deleted: true }] : [])] };
}
