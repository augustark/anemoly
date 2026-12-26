import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION, PROJECT, readRunning, planProject, planAway, planRemoveProject, planSaveSession, planFinishSession,
  planRemoveSession, planTapDay, sessionList, datedText, projectList, projectTime, monthTime, usualSessionMinutes,
  visibleRecords,
} from '../app/interests.js';
import { buildBackup, parseBackup, DAMAGED } from '../app/backup.js';

process.env.TZ = 'Europe/London';

const TODAY = '2026-12-26';
const AT = '2026-12-26T12:00:00.000Z';
const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const span = (tracker, day, hour, minutes, extra = {}) =>
  ({ tracker, startedAt: at(day, hour), endedAt: at(day, hour, minutes), ...extra });
const record = (trackerId, date, value, id = `${date}/${trackerId}`) => ({ id, trackerId, date, value, editedAt: AT });
const session = (id, value) => record(SESSION.id, value.endedAt.slice(0, 10), value, id);
const project = (id, name, tracker = 'hobbies') => record(PROJECT.id, TODAY, { name, tracker }, id);
const total = (day, minutes) => record('learning', `2026-12-${day}`, minutes);
const done = (day) => record('hobbies', `2026-12-${day}`, true);

const save = (records, value, id) => planSaveSession(records, value, { id, newId: 'new', now: NOW });
const effects = ({ writes }) => writes.filter(({ trackerId }) => trackerId !== SESSION.id)
  .map(({ trackerId, date, value, deleted }) => `${trackerId} ${date.slice(8)} ${deleted ? 'removed' : value}`);

test('learning keeps typed minutes as the difference on add, edit, move and remove', () => {
  const read = span('learning', 24, 10, 45);
  assert.deepEqual(effects(save([], read)), ['learning 24 45']);
  assert.deepEqual(effects(save([total(24, 20)], read)), ['learning 24 65']);

  const first = session('a', read);
  assert.deepEqual(effects(save([first, total(24, 65)], span('learning', 24, 10, 30), 'a')), ['learning 24 50']);
  assert.deepEqual(effects(save([first, total(24, 45)], span('learning', 23, 10, 30), 'a')),
    ['learning 23 30', 'learning 24 removed']);
  assert.deepEqual(effects(save([first, total(24, 65)], span('learning', 23, 10, 45), 'a')),
    ['learning 23 45', 'learning 24 20']);
  assert.deepEqual(effects(planRemoveSession([first, total(24, 65)], 'a')), ['learning 24 20']);
  assert.deepEqual(effects(planRemoveSession([first, total(24, 45)], 'a')), ['learning 24 removed']);
});

test('a total typed below the timed sessions never goes below nothing', () => {
  const first = session('a', span('learning', 24, 10, 45));
  const second = session('b', span('learning', 24, 12, 15));
  assert.deepEqual(effects(planRemoveSession([first, second, total(24, 30)], 'a')), ['learning 24 0']);
  assert.deepEqual(effects(planRemoveSession([first, total(24, 30)], 'a')), ['learning 24 removed']);
  assert.deepEqual(effects(save([first], span('learning', 24, 10, 45, { note: 'x' }), 'a')), []);
  const untimed = (minutes) => sessionList([first, total(24, minutes)], TODAY).filter(({ entry }) => !entry);
  assert.deepEqual(untimed(30), []);
  assert.equal(datedText(untimed(65)[0], TODAY), 'Thu 24 Dec, learning, 20 min without times');
});

test('the hobbies mark is added, kept and removed with its sessions', () => {
  const first = session('a', span('hobbies', 24, 10, 45));
  const second = session('b', span('hobbies', 24, 12, 45));
  assert.deepEqual(effects(save([], first.value)), ['hobbies 24 true']);
  assert.deepEqual(effects(save([done(24)], first.value)), []);
  assert.deepEqual(effects(planRemoveSession([first, second, done(24)], 'a')), []);
  assert.deepEqual(effects(planRemoveSession([first, done(24)], 'a')), ['hobbies 24 removed']);
  assert.equal(planTapDay([first, done(24)], '2026-12-24').problem, 'This day has a timed session. Remove that first.');
  assert.deepEqual(effects(planTapDay([done(24)], '2026-12-24')), ['hobbies 24 removed']);
  assert.deepEqual(effects(planTapDay([], '2026-12-24')), ['hobbies 24 true']);
  assert.equal(datedText(sessionList([done(24)], TODAY)[0], TODAY), 'Thu 24 Dec, hobby, not timed');
});

test('refused sessions write nothing', () => {
  const records = [session('a', span('hobbies', 24, 10, 45)), project('p', 'Guitar')];
  const refused = (value, message) => {
    const plan = save(records, value);
    assert.match(plan.problem, message);
    assert.deepEqual(plan.writes, []);
  };
  refused(span('learning', 24, 10, 30), /overlaps another session, Thu 24 Dec, hobby/);
  refused(span('hobbies', 28, 10, 30), /still to come/);
  refused(span('hobbies', 23, 10, 0), /after the start/);
  refused({ tracker: 'hobbies', startedAt: at(20, 10), endedAt: at(21, 10, 1) }, /24 hours/);
  refused(span('hobbies', 23, 10, 30, { note: 'x'.repeat(501) }), /500/);
  refused(span('learning', 23, 10, 30, { project: 'p' }), /not there/);
  assert.equal(save(records, span('hobbies', 23, 10, 30, { project: 'p', note: ' x ' })).writes[0].value.note, 'x');
  const kept = [session('b', span('hobbies', 23, 10, 30, { project: 'gone' }))];
  assert.equal(save(kept, kept[0].value, 'b').problem, undefined);
  assert.equal(planFinishSession([], span('hobbies', 23, 10, 30, { project: 'gone' }), { newId: 'n', now: NOW })
    .writes[0].value.project, undefined);
});

test('project names are unique ignoring case, and removing one leaves sessions', () => {
  const away = planAway([project('p', 'Guitar')], 'p', true)[0];
  const plan = (change) => planProject([away], change, TODAY, 'new');
  assert.equal(plan({ name: ' ', tracker: 'hobbies' }).error, 'Enter a name.');
  assert.equal(plan({ name: 'x'.repeat(41), tracker: 'hobbies' }).error, 'Use at most 40 characters.');
  assert.equal(plan({ name: ' GUITAR ', tracker: 'learning' }).error, 'There is already a project called Guitar.');
  assert.deepEqual(plan({ id: 'p', name: 'Piano', tracker: 'learning' }).writes[0].value,
    { name: 'Piano', tracker: 'hobbies', away: true });
  assert.deepEqual(planAway([away], 'p', false)[0].value, { name: 'Guitar', tracker: 'hobbies' });
  const removal = planRemoveProject([away, session('a', span('hobbies', 24, 10, 45, { project: 'p' }))], 'p');
  assert.deepEqual(removal.map(({ id, deleted }) => [id, deleted]), [['p', true]]);
  assert.deepEqual(projectList(removal), []);
});

test('a damaged running value is no running session', () => {
  const running = { startedAt: AT, tracker: 'learning', project: 'p' };
  assert.deepEqual(readRunning(JSON.stringify(running)), running);
  for (const text of [null, '', 'x', 'null', '[]', '{}', JSON.stringify({ ...running, tracker: 'mood' }),
    JSON.stringify({ ...running, startedAt: 5 }), JSON.stringify({ ...running, startedAt: 'noon' })]) {
    assert.equal(readRunning(text), null, text);
  }
});

test('patterns, with too few sessions and with a tracker off', () => {
  const records = [
    project('p', 'Guitar'), project('q', 'Spanish', 'learning'),
    session('a', span('hobbies', 21, 10, 40, { project: 'p' })),
    session('b', span('learning', 22, 10, 30, { project: 'gone' })),
    total(22, 50),
  ];
  assert.equal(usualSessionMinutes(records, TODAY), null);
  assert.equal(usualSessionMinutes([...records, session('c', span('hobbies', 23, 10, 20))], TODAY), 30);
  assert.deepEqual(projectTime(records, TODAY).map(({ name, thisMonth }) => [name, thisMonth]),
    [['Guitar', 40], ['No project', 30]]);
  assert.equal(monthTime(records, 'learning', TODAY).thisMonth, 50);
  assert.equal(monthTime(records, 'hobbies', TODAY).thisMonth, 40);
  assert.deepEqual(visibleRecords(records, ['hobbies']).map(({ id }) => id), ['p', 'a']);
});

test('projects and sessions survive a backup, damaged ones are refused, and older backups restore', () => {
  const restored = (...entries) => parseBackup(JSON.stringify(buildBackup({ entries, settings: [] })));
  const value = span('hobbies', 24, 10, 45, { project: 'gone', note: 'x' });
  const entries = [
    project('p', 'Guitar'), record(PROJECT.id, TODAY, { name: 'Old', tracker: 'learning', away: true }, 'q'),
    session('a', value), session('b', value), done(24),
  ];
  assert.deepEqual(restored(...entries).entries, entries);
  assert.deepEqual(restored(done(24), total(24, 20)).entries, [done(24), total(24, 20)]);
  const bad = [
    ...[{ name: undefined }, { name: ' ' }, { name: ' A' }, { name: 'x'.repeat(41) }, { tracker: 'mood' }, { away: false }]
      .map((change) => record(PROJECT.id, TODAY, { name: 'A', tracker: 'hobbies', ...change }, 'p')),
    ...[{ tracker: 'mood' }, { endedAt: 'noon' }, { endedAt: value.startedAt }, { endedAt: at(26, 10) }, { project: '' },
      { note: ' ' }, { note: 'x'.repeat(501) }].map((change) => record(SESSION.id, TODAY, { ...value, ...change }, 'a')),
    record(SESSION.id, TODAY, value, 'a/b'), record(PROJECT.id, TODAY, null, 'p'),
  ];
  for (const entry of bad) assert.deepEqual(restored(entry), { error: DAMAGED }, JSON.stringify(entry));
});

test('the Hobbies and Interests pages have addresses', async () => {
  const stub = () => new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : stub()), apply: stub, construct: stub, set: () => true });
  for (const name of ['document', 'ResizeObserver', 'matchMedia', 'addEventListener']) globalThis[name] ??= stub();
  const { trackerPageFor } = await import('../app/trackerpage.js');
  for (const path of ['', '/projects', '/history', '/patterns', '/project/a']) {
    assert.equal(trackerPageFor(`#/tracker/interests${path}`)?.nav, 'interests', path);
  }
  for (const path of ['/project', '/history/a', '/project/a/b']) {
    assert.equal(trackerPageFor(`#/tracker/interests${path}`), undefined, path);
  }
});
