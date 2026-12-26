import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { localDate, shiftDay } from '../app/trackers.js';
import { monthStart } from '../app/due.js';
import { buildBackup } from '../app/backup.js';

export const SEEDED_DAYS = 12 * 7;
export const SLEEP_EFFECT_MINUTES = 40;
export const DAYS_SINCE_DECISION = { sleep: 42, money: 35, recent: 5, first: SEEDED_DAYS - 1 };

const SEED = 2027;
const PERIOD = 42;
const WHOLE_DAYS_MISSING = new Set([9, 27, 51, 66, 74]);
const MISSING_CHANCE = 0.08;
// Sleep is built in half hours: a base of 13 before, and 14, 14, 15 (mean 43/3) after, is 40 minutes apart.
const SLEEP_BEFORE = [13, 13, 13];
const SLEEP_AFTER = [14, 14, 15];

// mulberry32, so every run produces the same file.
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSeed({ today = localDate() } = {}) {
  const random = randomFrom(SEED);
  const pick = (options) => options[Math.floor(random() * options.length)];
  const present = () => random() >= MISSING_CHANCE;
  const daysAgo = (days) => shiftDay(today, -days);
  const stamp = (date) => `${date}T12:00:00.000Z`;

  const entries = [];
  const add = (trackerId, date, value, id = `${date}/${trackerId}`) =>
    entries.push({ id, trackerId, date, value, editedAt: stamp(date) });

  const dates = Array.from({ length: SEEDED_DAYS }, (_, index) => daysAgo(SEEDED_DAYS - 1 - index))
    .filter((_, index) => !WHOLE_DAYS_MISSING.has(index));

  for (const date of dates) {
    if (present()) add('mood', date, pick(['Low', 'Flat', 'Okay', 'Okay', 'Good', 'Good', 'Great']));
    if (random() < 0.4) add('training', date, true);
    if (present()) add('people', date, [pick(['Family', 'Friends', 'Partner', 'Community'])]);
    if (present()) {
      add('spending', date, { amount: Math.round(300 + random() * 4000) / 100, category: pick(['Food', 'Transport', 'Fun']) },
        `test-spending-${date}`);
    }
  }

  const sleepDecision = daysAgo(DAYS_SINCE_DECISION.sleep);
  const addSleep = (nights, base) => {
    // A multiple of three keeps the mean of the base pattern exact.
    const used = nights.slice(0, nights.length - (nights.length % base.length));
    const spread = used.map((_, index) => base[index % base.length]);
    // Moving half an hour from one night to another leaves the total unchanged.
    for (let index = 1; index < spread.length; index += 2) {
      const shift = pick([-1, 0, 1]);
      spread[index - 1] += shift;
      spread[index] -= shift;
    }
    used.forEach((date, index) => add('sleep', date, spread[index] / 2));
  };
  const nights = dates.filter(present);
  addSleep(nights.filter((date) => date >= shiftDay(sleepDecision, -PERIOD) && date < sleepDecision), SLEEP_BEFORE);
  addSleep(nights.filter((date) => date > sleepDecision && date < today), SLEEP_AFTER);

  for (let days = SEEDED_DAYS - 1; days >= 0; days -= 7) add('weight', daysAgo(days), Math.round(720 - (SEEDED_DAYS - days) / 7 + random() * 6) / 10);

  const months = [...new Set(dates.map(monthStart))];
  months.forEach((month, index) => add('debt', month, 9000 - index * 1000));

  const decide = (name, days, decision, trackers) => add('decision', daysAgo(days), {
    decision: `Test: ${decision}`, regret: 'Test: made-up data', revisit: shiftDay(daysAgo(days), PERIOD), trackers,
  }, `test-decision-${name}`);
  decide('sleep', DAYS_SINCE_DECISION.sleep, 'stop work at 8', ['sleep', 'mood', 'training']);
  decide('money', DAYS_SINCE_DECISION.money, 'cook at home', ['spending', 'weight', 'debt']);
  decide('recent', DAYS_SINCE_DECISION.recent, 'call someone weekly', ['people', 'sleep']);
  decide('first', DAYS_SINCE_DECISION.first, 'start the daily log', ['mood', 'sleep']);

  const settings = ['mood', 'sleep', 'training', 'people', 'spending', 'weight', 'debt']
    .map((id) => ({ id, on: true, editedAt: stamp(today) }));
  return buildBackup({ entries, settings }, new Date(stamp(today)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  if (!output) {
    console.error('Usage: node tests/seed.mjs <output file>');
    process.exit(1);
  }
  // 'wx' never overwrites, so a real backup cannot be replaced by test data.
  writeFileSync(output, JSON.stringify(buildSeed()), { flag: 'wx' });
  console.log(`Wrote test data to ${output}`);
}
