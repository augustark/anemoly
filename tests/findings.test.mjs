import test from 'node:test';
import assert from 'node:assert/strict';
import { aboutIds, findingChoices, findingSources, findingsFor, findingsAbout, CAVEAT } from '../app/findings.js';
import { TRACKERS, shiftDay } from '../app/trackers.js';
import { clockText } from '../app/sleep.js';

process.env.TZ = 'Europe/London';

const START = '2026-09-07'; // a Monday
const dayAt = (index) => shiftDay(START, index);
const isWeekend = (index) => index % 7 >= 5;

const reading = (trackerId, date, value, id = `${date}/${trackerId}`) => ({ id, trackerId, date, value });
const series = (trackerId, count, valueAt) => Array.from({ length: count }, (_, index) => {
  const value = valueAt(index);
  return value === undefined || value === false ? [] : [reading(trackerId, dayAt(index), value)];
}).flat();

const asleep = (index, minutesAfterTenPm) => {
  const startedAt = new Date(`${shiftDay(dayAt(index), -1)}T22:00:00`);
  startedAt.setMinutes(minutesAfterTenPm);
  const wokeAt = new Date(`${dayAt(index)}T07:00:00`);
  return reading('sleep-times', dayAt(index), { startedAt: startedAt.toISOString(), wokeAt: wokeAt.toISOString() });
};

const onlyOn = (...ids) => new Map(TRACKERS.map(({ id }) => [id, { id, on: ids.includes(id) }]));

const run = (chosen, ids, records, days) =>
  findingsFor(chosen, { settings: onlyOn(...ids), records, today: dayAt(days) });

const entryOf = (findings, id) => ['linked', 'none', 'waiting']
  .flatMap((list) => findings[list].filter((entry) => entry.id === id).map((entry) => ({ list, ...entry })))[0];

// mulberry32
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// Streaky habits, drifting moods and numbers, none of them tied to any other.
function unrelated(seed, days) {
  const random = randomFrom(seed);
  const streaky = () => {
    let on = random() < 0.4;
    return () => {
      if (random() < 0.2) on = !on;
      return on;
    };
  };
  const drifting = () => {
    let level = 0;
    return () => {
      level = 0.9 * level + (random() - 0.5);
      return level + (random() - 0.5);
    };
  };
  const levels = (options) => {
    const next = drifting();
    return () => options[Math.max(0, Math.min(options.length - 1, Math.round(next() * 1.5 + (options.length - 1) / 2)))];
  };
  const sometimes = (make) => () => (random() < 0.1 ? undefined : make());
  const around = (middle, spread, step = 1) => {
    const next = drifting();
    return () => Math.max(0, Math.round((middle + next() * spread) / step) * step);
  };
  const logged = (trackerId, make) => series(trackerId, days, sometimes(make));
  return [
    ...logged('mood', levels(['Low', 'Flat', 'Okay', 'Good', 'Great'])),
    ...logged('energy', levels(['Low', 'Okay', 'High'])),
    ...logged('stress', levels(['Low', 'Okay', 'High'])),
    ...series('training', days, streaky()),
    ...series('meditation', days, streaky()),
    ...series('fasting', days, streaky()),
    ...logged('water', around(6, 2)),
    ...logged('work', around(7, 2, 0.5)),
    ...logged('learning', around(30, 20)),
    ...logged('sleep', around(7, 1, 0.25)),
    ...Array.from({ length: days }, (_, index) => asleep(index, Math.round(60 + drifting()() * 40 + random() * 60))),
    ...series('spending', days, sometimes(() => ({ amount: Math.round(random() * 4000) / 100 }))),
    ...series('weight', days, (index) => (index % 2 ? undefined : Math.round(700 + random() * 20) / 10)),
  ];
}

const NULL_TRACKERS = ['mood', 'energy', 'training', 'meditation', 'fasting', 'water', 'work', 'sleep', 'spending', 'stress'];

test('no link: under 5% of pages show anything linked', () => {
  const sets = 200;
  let pagesWithLink = 0;
  for (let seed = 1; seed <= sets; seed += 1) {
    const days = seed % 2 ? 90 : 180;
    const ids = [...NULL_TRACKERS, 'weight', 'learning'];
    const choices = findingChoices({ settings: onlyOn(...ids), records: [] });
    const chosen = choices[seed % choices.length].id;
    if (run(chosen, ids, unrelated(seed, days), days).linked.length) pagesWithLink += 1;
  }
  console.log(`null rate: ${pagesWithLink} of ${sets} pages`);
  assert.ok(pagesWithLink / sets <= 0.05, String(pagesWithLink / sets));
});

const DAYS = 76;

function knownLinks(seed, isEarly) {
  const random = randomFrom(seed);
  const early = Array.from({ length: DAYS + 1 }, (_, index) => isEarly?.(index) ?? random() < 0.5);
  const fasted = Array.from({ length: DAYS }, () => random() < 0.35);
  fasted[0] = true;
  const trained = Array.from({ length: DAYS }, (_, index) => random() < (early[index] ? 0.75 : 0.25));
  trained[0] = true;
  const hours = Array.from({ length: DAYS }, (_, index) =>
    6.5 + (fasted[index - 1] ? 0.75 : 0) + Math.round(random() * 4) / 4);
  return {
    early, fasted, trained, hours,
    records: [
      ...series('training', DAYS, (index) => trained[index]),
      ...series('fasting', DAYS, (index) => fasted[index]),
      ...series('sleep', DAYS, (index) => hours[index]),
      ...hours.map((_, index) => asleep(index, (early[index] ? 10 : 70) + Math.round(random() * 40))),
    ],
  };
}

const LINK_TRACKERS = ['training', 'fasting', 'sleep'];

test('known links: early bedtime with training, fasting with the night after', () => {
  // Equal groups put the median, and so the split, at 11 PM.
  const data = knownLinks(3, (index) => index % 2 === 0);
  const bedtime = run('bedtime', LINK_TRACKERS, data.records, DAYS);
  const tally = (wanted) => {
    const days = data.trained.filter((_, index) => data.early[index] === wanted);
    return [days.filter(Boolean).length, days.length];
  };
  const [[yes, yesDays], [no, noDays]] = [tally(true), tally(false)];
  assert.equal(entryOf(bedtime, 'training').list, 'linked');
  assert.equal(entryOf(bedtime, 'training').text, `${yes} of ${yesDays} days, against ${no} of ${noDays}`);
  assert.equal(bedtime.yesText, `${yesDays} nights asleep before ${clockText(23 * 60)}`);
  assert.equal(bedtime.noText, `${noDays} later`);

  const fasting = run('fasting', LINK_TRACKERS, data.records, DAYS);
  assert.equal(entryOf(fasting, 'sleep').list, 'linked');
  // The night after a fast is the next date's, so the last day has no night yet.
  const counts = [true, false].map((wanted) => data.fasted.slice(0, -1).filter((fast) => fast === wanted).length);
  assert.match(entryOf(fasting, 'sleep').text,
    new RegExp(`on average over ${counts[0]} days, against .* over ${counts[1]}$`));
  const sameDate = series('sleep', DAYS, (index) => 6.5 + (data.fasted[index] ? 0.75 : 0));
  const unshifted = run('fasting', LINK_TRACKERS, [...series('fasting', DAYS, (i) => data.fasted[i]), ...sameDate], DAYS);
  assert.equal(entryOf(unshifted, 'sleep').list, 'none');

  let found = [0, 0];
  for (let seed = 1; seed <= 30; seed += 1) {
    const { records } = knownLinks(seed);
    found = [
      found[0] + (entryOf(run('bedtime', LINK_TRACKERS, records, DAYS), 'training').list === 'linked'),
      found[1] + (entryOf(run('fasting', LINK_TRACKERS, records, DAYS), 'sleep').list === 'linked'),
    ];
  }
  console.log(`detected over 30 seeds: bedtime/training ${found[0]}, fasting/sleep ${found[1]}`);
  // Bedtime is found less often: a median that rounds to a time inside one group cuts through one of the two made-up groups.
  assert.ok(found[0] >= 22 && found[1] >= 28, String(found));
});

const fastDay = (index) => index % 3 === 0;

const waterAfterFasting = (days, waterAt) => entryOf(run('fasting', ['fasting', 'water'], [
  ...series('fasting', days, fastDay),
  ...series('water', days, waterAt),
], days), 'water');

test('rule 1: eight days a side over three weeks', () => {
  const everyOtherDay = (sides) => {
    const records = Array.from({ length: sides * 2 }, (_, index) => [
      reading('water', dayAt(index * 2), index % 2 ? 6 : 8),
      ...(index % 2 ? [] : [reading('fasting', dayAt(index * 2), true)]),
    ]).flat();
    return entryOf(run('fasting', ['fasting', 'water'], records, 60), 'water');
  };
  assert.deepEqual([everyOtherDay(7).list, everyOtherDay(7).text], ['waiting', '7 of the 8 days needed']);
  assert.notEqual(everyOtherDay(8).list, 'waiting');
  const short = waterAfterFasting(20, (index) => (fastDay(index) ? 8 : 6));
  assert.equal(short.list, 'waiting');
  assert.equal(waterAfterFasting(60, (index) => (fastDay(index) ? 8 : 6)).list, 'linked');
  const span = entryOf(run('fasting', ['fasting', 'water'], [
    ...series('fasting', 16, (index) => index % 2 === 0), ...series('water', 16, () => 6),
  ], 16), 'water');
  assert.equal(span.text, '16 of the 21 days needed');
});

test('rule 2: a ten-minute sleep difference is too small', () => {
  const sleepAfterFasting = (extra) => entryOf(run('fasting', ['fasting', 'sleep'], [
    ...series('fasting', 60, fastDay),
    ...series('sleep', 60, (index) => 7 + (fastDay(index - 1) ? extra / 60 : 0)),
  ], 60), 'sleep');
  assert.equal(sleepAfterFasting(10).list, 'none');
  assert.equal(sleepAfterFasting(20).list, 'linked');
});

test('rules 3 to 5: weekends, halves, and the day before', () => {
  const opposite = waterAfterFasting(60, (index) => (fastDay(index) ? (isWeekend(index) ? 4 : 9) : 6));
  assert.equal(opposite.list, 'none');
  const firstHalfOnly = waterAfterFasting(60, (index) => (fastDay(index) && index < 30 ? 10 : 6));
  assert.equal(firstHalfOnly.list, 'none');
  const offAlready = waterAfterFasting(60, (index) => (index % 3 === 1 ? 6 : 8));
  assert.equal(offAlready.list, 'none');
});

test('an empty day is unknown, and days before the first fast do not count', () => {
  const records = [
    ...series('training', 10, (index) => index !== 5),
    ...series('fasting', 10, (index) => index === 3 || index === 6),
  ];
  const { yesText, noText } = run('fasting', ['fasting', 'training'], records, 10);
  assert.deepEqual([yesText, noText], ['2 days with it', '4 without']);
});

test('number cut keeps every day, and today is left out of days but not nights', () => {
  const water = series('water', 29, (index) => (index < 5 ? 5 : index < 25 ? 6 : 7));
  const { yesText, noText } = run('water', ['water'], water, 28);
  assert.deepEqual([yesText, noText], ['23 days with 6 glasses or more', '5 with less']);
  const flat = run('water', ['water', 'mood'], series('water', 10, () => 6), 10);
  assert.equal(flat.yesText, 'Needs days with different values to compare.');
  assert.equal(entryOf(flat, 'mood').list, 'waiting');
  const nights = run('sleep', ['sleep'], series('sleep', 11, (index) => (index < 5 ? 6 : 8)), 10);
  assert.deepEqual([nights.yesText, nights.noText], ['6 days with 8 h or more', '5 with less']);
});

test('bedtimes either side of midnight are twenty minutes apart', () => {
  const records = Array.from({ length: 10 }, (_, index) => asleep(index, index % 2 ? 110 : 130));
  const { yesText, noText } = run('bedtime', ['sleep'], records, 10);
  assert.deepEqual([yesText, noText], [`5 nights asleep before ${clockText(0)}`, '5 later']);
});

test('weight is compared by week', () => {
  const weeks = 16;
  const fastWeek = (week) => [0, 1, 4, 5, 8, 10, 11, 14].includes(week);
  let weight = 80;
  const weights = Array.from({ length: weeks }, (_, week) => {
    const record = reading('weight', dayAt(week * 7), Math.round(weight * 10) / 10);
    weight += fastWeek(week) ? -0.5 : 0.1;
    return record;
  });
  const records = [
    ...series('water', weeks * 7, () => 6),
    ...series('fasting', weeks * 7, (index) => fastWeek(Math.floor(index / 7)) && index % 7 < 3),
    ...weights,
  ];
  const entry = entryOf(run('fasting', ['fasting', 'weight'], records, weeks * 7), 'weight');
  assert.equal(entry.list, 'linked');
  assert.equal(entry.text, '0.5 kg down on average over 8 weeks with more, against 0.1 kg up over 7 with fewer');
  const early = entryOf(run('fasting', ['fasting', 'weight'], records, 35), 'weight');
  assert.equal(early.text, '2 of the 4 weeks needed');
});

test('what is offered, labels, and the same answer twice', () => {
  const settings = onlyOn('custom-habit', 'mood', 'sleep', 'weight', 'income');
  const records = [
    { id: 'walk', trackerId: 'habit', date: START, value: { name: 'Walk' } },
    { id: 'old', trackerId: 'habit', date: START, value: { name: 'Old', away: true } },
  ];
  assert.deepEqual(findingChoices({ settings, records }).map(({ label }) => label), ['Mood', 'Custom habit', 'Walk', 'Sleep', 'Bedtime']);
  const data = { settings: onlyOn(...NULL_TRACKERS), records: unrelated(5, 60), today: dayAt(60) };
  const first = findingsFor('training', data);
  assert.deepEqual(findingsFor('training', data), first);
  assert.equal(entryOf(first, 'mood').label, 'Mood, Good or Great');
  assert.ok(['sleep', 'sleep-times', 'habit', 'habit-done', 'units', 'day-tag'].every((id) => findingSources().includes(id)));
  assert.equal(CAVEAT, 'This shows what moved together, not why.');
});

test('a full page over a year is quick', () => {
  const ids = TRACKERS.filter(({ role }) => role).map(({ id }) => id);
  const habits = ['Walk', 'Stretch', 'Floss'].map((name) => ({ id: name, trackerId: 'habit', date: START, value: { name } }));
  const done = ['meditation', 'journal', 'food', 'medication', 'people', 'spiritual', 'helping', 'hobbies', 'leisure', 'symptoms']
    .flatMap((id, offset) => series(id, 365, (index) => (index * (offset + 3)) % 7 < 3 && (id === 'food' ? 'Home-cooked' : true)));
  const data = { settings: onlyOn(...ids), records: [...unrelated(9, 365), ...done, ...habits], today: dayAt(365) };
  const started = performance.now();
  const { linked, none, waiting } = findingsFor('training', data);
  const took = performance.now() - started;
  console.log(`${linked.length + none.length + waiting.length} results, ${none.length + linked.length} tested, ${Math.round(took)} ms`);
  assert.ok(took < 1000, String(took));
});

test('a note about bedtime is a note about Sleep, once', () => {
  assert.deepEqual(aboutIds(['bedtime', 'sleep', 'mood']), ['sleep', 'mood']);
});

test('a tracker page finds the linked pairs that involve it, worded from the rules', () => {
  const trained = (index) => index % 3 === 0;
  const records = [
    ...series('training', 60, trained),
    ...series('sleep', 60, (index) => (index > 0 && trained(index - 1) ? 8 : 7)),
  ];
  const data = { settings: onlyOn('training', 'sleep'), records, today: dayAt(60) };
  const steps = [...findingsAbout(['sleep'], data)];
  const found = steps.flatMap((step) => step.found);
  assert.ok(found.some(({ sentence }) => sentence === 'On days with Training, you slept about 60 min longer.'),
    found.map(({ sentence }) => sentence).join(' | '));
  assert.ok(steps.some(({ compared }) => compared));
  assert.deepEqual([...findingsAbout(['water'], data)].flatMap((step) => step.found), []);
});
