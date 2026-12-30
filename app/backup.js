import { TRACKERS, DAY_TAG, DAY_DETAILS, AMOUNT_RULES, numberError, localDate, shiftDay } from './trackers.js';
import { REPEATS, TIME, reminderChoices, DUE_NAME_LIMIT, DUE_NOTE_LIMIT, daysUntil, fullDate } from './due.js';
import { DECISION, TEXT_LIMIT, ANSWER_NOTE_LIMIT, WATCH_LIMIT, CHOICES } from './decisions.js';
import {
  EXERCISE, WORKOUT, PLAN, PROGRAM, PROGRAM_NAME_LIMIT, PROGRAM_PLAN_LIMIT, PROGRAM_WEEKS_RULES, KINDS, EXERCISE_NAME_LIMIT, PLAN_NAME_LIMIT, PLAN_EXERCISE_LIMIT, PLAN_SETS_RULES,
  WEIGHT_RULES, areWeekdays,
} from './workout.js';
import { HIDDEN_FINDING, hiddenFindingId } from './findings.js';
import {
  CATEGORY, CATEGORY_LIMIT, CATEGORY_NAME_LIMIT, CATEGORY_KEY_LIMIT, categoryId, limitId,
} from './categories.js';
import {
  BALANCE, BALANCE_AMOUNT, BALANCE_NAME_LIMIT, BALANCE_TYPES, ACCOUNT_TYPES, TRANSFER, HOLDING, amountId, balanceKey,
} from './balances.js';
import { SLEEP_TIMES, SLEEP_ALARM, ALARM_TIME, isSleep } from './sleep.js';
import { FAST_TIMES, isFast } from './fasting.js';
import { PROJECT, SESSION, INTEREST_IDS, PROJECT_NAME_LIMIT, SESSION_NOTE_LIMIT, isSession } from './interests.js';
import { FEELING_DETAILS, FEELING_NOTE_LIMIT, REASON_LIMIT } from './feelings.js';
import { EVENT, eventProblem } from './events.js';
import { PERSON, PEOPLE_DETAILS, PERSON_NAME_LIMIT } from './people.js';
import {
  NOTE, NOTE_KINDS, NOTE_TEXT_LIMIT, NOTEBOOK_NAME_LIMIT, PRIORITIES, WISH_KINDS, WISH_ENDS, ASK_AGAIN_DAYS, WAITS_FOR_LIMIT,
  URL_LIMIT,
} from './notes.js';
import { TITLE_LIMIT, cleanBlocks, safeHref, textOf } from './noteblocks.js';
import { UNITS, WEIGHT_UNITS, LENGTH_UNITS } from './units.js';
import { APPEARANCE, WEEK_STARTS, BAR_NAMES } from './appearance.js';
import {
  HABIT, HABIT_DONE, HABIT_NAME_LIMIT, FIRST_HABIT_ID, isHabitId, isHabitWatch, habitDoneId,
  HABIT_SKIP, habitSkipId, DAY_PARTS, SKIP_REASON_LIMIT,
} from './habits.js';
import {
  ROUTINE, ROUTINE_DAY, ROUTINE_NAME_LIMIT, ROUTINE_CUE_LIMIT, STEP_LIMIT, STEP_TEXT_LIMIT, STEP_KINDS, TYPED_KINDS, READINGS, STEP_TRACKERS, routineDayId,
} from './routines.js';
import { TIMED, DAY_NOTE_LIMIT, MINUTE_RULES, isDetailTarget, dayDetailsId } from './daydetails.js';
import { MEASUREMENT, MEASURED_PARTS, PART_KEYS, measurementId, lengthRules } from './measurements.js';

export const APP = 'anemoly';
// Raise FORMAT once for each published version whose backups gain a field or record type, and add the old number to
// OLDER_FORMATS, so older versions refuse the file instead of dropping data. 2 is taken by protected files (protect.js).
const FORMAT = 7;
const OLDER_FORMATS = [1, 3, 4, 5, 6];
const CURRENCY_CODE = /^[A-Z]{3}$/;
const NOTE_LIMIT = 500;
const NAME_LIMIT = 40;
const REMIND_AFTER_DAYS = 7;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export const NOT_A_BACKUP = "That isn't an Anemoly backup file.";
export const DAMAGED = 'That backup file is damaged. Nothing was changed.';
export const TOO_NEW = 'This backup was made by a newer version of Anemoly.';

const MONEY_NAME_LIMIT = 80;
const isMoneyName = (text) => typeof text === 'string' && text.length > 0 && text.length <= MONEY_NAME_LIMIT;
const given = (fields) => Object.fromEntries(Object.entries(fields).filter(([, field]) => field !== undefined && field !== null && field !== false));

const settingTrackers = new Map(TRACKERS.map((tracker) => [tracker.id, tracker]));
const entryTrackers = new Map(settingTrackers);
for (const tracker of [DAY_TAG, DAY_DETAILS, DECISION, EXERCISE, WORKOUT, PLAN, PROGRAM, SLEEP_TIMES, SLEEP_ALARM, FAST_TIMES, CATEGORY, CATEGORY_LIMIT, BALANCE, BALANCE_AMOUNT, TRANSFER, HOLDING, EVENT, PERSON, PEOPLE_DETAILS, UNITS, APPEARANCE, MEASUREMENT, MEASURED_PARTS, PROJECT, SESSION, HABIT, HABIT_DONE, HABIT_SKIP, ROUTINE, ROUTINE_DAY, NOTE, HIDDEN_FINDING, ...FEELING_DETAILS]) entryTrackers.set(tracker.id, tracker);

// Photos have a file of their own, so this one only says how many it leaves out.
export const buildBackup = ({ entries, settings, photosLeftOut = 0 }, now = new Date()) =>
  ({ app: APP, format: FORMAT, exportedAt: now.toISOString(), ...(photosLeftOut && { photosLeftOut }), entries, settings });

export const backupFileName = (now = new Date(), isPasswordProtected = false) =>
  `anemoly-backup-${localDate(now)}${isPasswordProtected ? '-protected' : ''}.json`;

export const lastPhotoFileText = (savedAt) =>
  (savedAt ? `Last photo file: ${fullDate(localDate(new Date(savedAt)))}` : 'No photo file saved yet');

export const lastBackupText = (savedAt) =>
  (savedAt ? `Last backup file: ${fullDate(localDate(new Date(savedAt)))}` : 'No backup file saved yet');

export const isBackupDue = (savedAt, today) =>
  !savedAt || daysUntil(today, localDate(new Date(savedAt))) >= REMIND_AFTER_DAYS;

class Rejected extends Error {}

function ensure(condition, message = DAMAGED) {
  if (!condition) throw new Rejected(message);
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isId = (value) => typeof value === 'string' && value !== '';
const isIdList = (value) => Array.isArray(value) && value.length > 0 && new Set(value).size === value.length && value.every(isId);
const isDay = (value) => typeof value === 'string' && DATE.test(value) && shiftDay(value, 0) === value;

// The formatted form of a note, whose plain text must be the one saved beside it.
function formattedOf({ title, blocks }, text) {
  if (title === undefined && blocks === undefined) return {};
  const clean = cleanBlocks(blocks);
  ensure(clean && (title === undefined || isTrimmed(title, TITLE_LIMIT)) && textOf(title, clean) === text);
  return { ...(title && { title }), blocks: clean };
}

function wishFieldsOf(value) {
  const { kind, wishKind, notYet, waitsFor, askEvery, lookAgain, urls, endedAs, endedOn } = value;
  const given = Object.entries({ wishKind, notYet, waitsFor, askEvery, lookAgain, urls, endedAs, endedOn })
    .filter(([, field]) => field !== undefined);
  ensure(!given.length || kind === 'wish');
  ensure(wishKind === undefined || Object.hasOwn(WISH_KINDS, wishKind));
  ensure(notYet === undefined || notYet === true);
  ensure(waitsFor === undefined || isTrimmed(waitsFor, WAITS_FOR_LIMIT));
  ensure(askEvery === undefined || Object.hasOwn(ASK_AGAIN_DAYS, askEvery));
  ensure(lookAgain === undefined || isDay(lookAgain));
  ensure(!notYet || lookAgain !== undefined);
  ensure(urls === undefined || (Array.isArray(urls) && urls.length > 0 && urls.length <= URL_LIMIT && urls.every((url) => safeHref(url) === url)));
  ensure(endedAs === undefined ? endedOn === undefined : Object.hasOwn(WISH_ENDS, endedAs) && isDay(endedOn));
  return Object.fromEntries(given.map(([key, field]) => [key, Array.isArray(field) ? [...field] : field]));
}
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTimestamp = (value) => typeof value === 'string' && TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value));
const isNumberFor = (value, rules) => typeof value === 'number' && !numberError(value, rules);

const isText = (value) => typeof value === 'string' && value.trim() !== '';

const isShortText = (value) => isText(value) && value.length <= TEXT_LIMIT;

function readAnswer(answer) {
  ensure(isObject(answer));
  const { on, choice, note } = answer;
  ensure(isDay(on) && Object.hasOwn(CHOICES, choice));
  ensure(note === undefined || (typeof note === 'string' && note.length <= ANSWER_NOTE_LIMIT));
  return { on, choice, ...(note !== undefined && { note }) };
}

function readExerciseName({ name, kind }) {
  ensure(isText(name) && name.length <= EXERCISE_NAME_LIMIT && Object.hasOwn(KINDS, kind));
  return { name, kind };
}

function readSet(set, kind) {
  ensure(isObject(set));
  const { field, rules } = KINDS[kind];
  const otherKinds = Object.values(KINDS).filter((other) => other.field !== field);
  ensure(otherKinds.every((other) => set[other.field] === undefined));
  ensure(isNumberFor(set[field], rules));
  ensure(set.weight === undefined || isNumberFor(set.weight, WEIGHT_RULES));
  ensure(set.unit === undefined || (set.weight !== undefined && WEIGHT_UNITS.includes(set.unit)));
  ensure(set.at === undefined || isTimestamp(set.at));
  const { weight, unit, at } = set;
  return { ...(weight !== undefined && { weight }), [field]: set[field], ...(unit !== undefined && { unit }), ...(at !== undefined && { at }) };
}

function readPlanned(planned, kind) {
  ensure(isObject(planned));
  const { sets, target } = planned;
  ensure(isNumberFor(sets, PLAN_SETS_RULES));
  ensure(target === undefined || isNumberFor(target, KINDS[kind].rules));
  return { sets, ...(target !== undefined && { target }) };
}

function readExercise(exercise) {
  ensure(isObject(exercise));
  const { exerciseId } = exercise;
  ensure(isId(exerciseId));
  return { exerciseId, ...readExerciseName(exercise) };
}

function readPerformed(exercise) {
  const known = readExercise(exercise);
  const { sets, planned } = exercise;
  ensure(Array.isArray(sets));
  return {
    ...known,
    sets: sets.map((set) => readSet(set, known.kind)),
    ...(planned !== undefined && { planned: readPlanned(planned, known.kind) }),
  };
}

function readPlanExercise(exercise) {
  const known = readExercise(exercise);
  return { ...known, ...readPlanned(exercise, known.kind) };
}

function readUnique(exercises, read) {
  ensure(Array.isArray(exercises));
  const clean = exercises.map(read);
  ensure(new Set(clean.map(({ exerciseId }) => exerciseId)).size === clean.length);
  return clean;
}

function readTurn(program) {
  ensure(isObject(program));
  const { id, turn } = program;
  ensure(isId(id) && Number.isInteger(turn) && turn >= 0 && turn < PROGRAM_PLAN_LIMIT);
  return { id, turn };
}

// encodeURIComponent, used to build the id, throws on half a surrogate pair.
const isCategoryKey = (key) => isText(key) && key.length <= CATEGORY_KEY_LIMIT && key.isWellFormed();

const isPlanName = (name) => isText(name) && name.length <= PLAN_NAME_LIMIT;

// Whether each person exists is not checked, since restoring merges files.
function readPeople(people) {
  ensure(Array.isArray(people) && people.length && new Set(people).size === people.length && people.every(isId));
  return [...people];
}

const isTrimmed = (value, limit) => isText(value) && value === value.trim() && value.length <= limit;

const isDayList = (days) => areWeekdays(days) && days.every((day, index) => !index || day > days[index - 1]);

function readUniqueById(items, read) {
  ensure(Array.isArray(items));
  const clean = items.map(read);
  ensure(new Set(clean.map(({ id }) => id)).size === clean.length);
  return clean;
}

function readStep(step) {
  ensure(isObject(step) && isHabitId(step.id));
  const [kind, ...others] = STEP_KINDS.filter((key) => step[key] !== undefined);
  ensure(kind && !others.length);
  const target = step[kind];
  if (kind === 'habit') ensure(isHabitId(target));
  if (Object.hasOwn(TYPED_KINDS, kind)) ensure(isTrimmed(target, STEP_TEXT_LIMIT));
  if (kind === 'reading') {
    ensure(isId(target));
    ensure(Object.hasOwn(READINGS, target), TOO_NEW);
  }
  if (kind === 'tracker') {
    ensure(isId(target));
    ensure(settingTrackers.has(target), TOO_NEW);
    ensure(STEP_TRACKERS.some(({ id }) => id === target));
  }
  const { minimum } = step;
  ensure(minimum === undefined || minimum === true);
  return { id: step.id, [kind]: target, ...(minimum && { minimum }) };
}

function readDoneText(done) {
  ensure(isObject(done) && isHabitId(done.id) && isTrimmed(done.text, STEP_TEXT_LIMIT));
  return { id: done.id, text: done.text };
}

// Option names are not checked against the current lists: renaming one in trackers.js must not make older backups unrestorable.
const valueReaders = {
  choice(value) {
    ensure(isText(value));
    return value;
  },
  multi(value) {
    ensure(Array.isArray(value) && value.length && new Set(value).size === value.length);
    ensure(value.every(isText));
    return [...value];
  },
  done(value) {
    ensure(value === true);
    return value;
  },
  number(value, tracker) {
    if (tracker.id === 'weight' && isObject(value)) {
      ensure(isNumberFor(value.amount, tracker) && WEIGHT_UNITS.includes(value.unit));
      return { amount: value.amount, unit: value.unit };
    }
    ensure(isNumberFor(value, tracker));
    return value;
  },
  amount(value, { categories }) {
    if (!categories && !isObject(value)) {
      ensure(isNumberFor(value, AMOUNT_RULES));
      return value;
    }
    ensure(isObject(value) && isNumberFor(value.amount, AMOUNT_RULES) && (!categories || isText(value.category)));
    const { amount, category, kind, name, account, before } = value;
    ensure([kind, name, account].every((text) => text === undefined || isMoneyName(text)));
    ensure(before === undefined || isNumberFor(before, AMOUNT_RULES));
    return given({ amount, category: categories && category, kind, name, account, before });
  },
  note(value) {
    if (!isObject(value)) {
      ensure(isText(value) && value.length <= NOTE_LIMIT);
      return value;
    }
    const { text, question, step, event } = value;
    const isAnswer = question !== undefined || step !== undefined;
    ensure(isTrimmed(text, NOTE_LIMIT) && (isAnswer || event !== undefined));
    ensure(!isAnswer || (isTrimmed(question, STEP_TEXT_LIMIT) && isHabitId(step)));
    ensure(event === undefined || isId(event));
    return { text, ...(isAnswer && { question, step }), ...(event && { event }) };
  },
  noteItem(value) {
    ensure(isObject(value));
    const { kind, text, createdAt, due, doneOn, markedFor, priority, need, price, about, notebook, links, partOf, project, stepFor } = value;
    ensure(isText(kind));
    ensure(NOTE_KINDS.includes(kind), TOO_NEW);
    ensure(isTrimmed(text, NOTE_TEXT_LIMIT) && isTimestamp(createdAt));
    const days = Object.entries({ due, doneOn, markedFor }).filter(([, day]) => day !== undefined);
    ensure(days.every(([, day]) => kind === 'todo' && isDay(day)));
    if (about !== undefined) {
      ensure(isIdList(about));
      ensure(about.every((id) => settingTrackers.has(id) || isHabitWatch(id)), TOO_NEW);
    }
    ensure(priority === undefined || (kind === 'todo' && Object.hasOwn(PRIORITIES, priority)));
    ensure(need === undefined || (kind === 'wish' && need === true));
    ensure(price === undefined || (kind === 'wish' && isNumberFor(price, AMOUNT_RULES)));
    ensure(notebook === undefined || (kind === 'note' && isTrimmed(notebook, NOTEBOOK_NAME_LIMIT)));
    ensure(links === undefined || isIdList(links));
    ensure(project === undefined || (['note', 'todo'].includes(kind) && isId(project)));
    ensure(partOf === undefined || (kind === 'inbox' && isId(partOf)));
    ensure(stepFor === undefined || (kind === 'todo' && isId(stepFor)));
    return {
      ...formattedOf(value, text), ...wishFieldsOf(value), ...(stepFor && { stepFor }),
      kind, text, createdAt, ...(about && { about: [...about] }), ...Object.fromEntries(days),
      ...(priority && { priority }), ...(need && { need }), ...(price !== undefined && { price }),
      ...(notebook && { notebook }), ...(links && { links: [...links] }), ...(partOf && { partOf }), ...(project && { project }),
    };
  },
  monthly(value, tracker) {
    ensure(isNumberFor(value, tracker));
    return value;
  },
  decision(value) {
    ensure(isObject(value));
    const { decision, regret, revisit, trackers, answers, previousId } = value;
    ensure(isShortText(decision) && isShortText(regret) && isDay(revisit));
    if (trackers !== undefined) {
      ensure(Array.isArray(trackers) && trackers.length <= WATCH_LIMIT && new Set(trackers).size === trackers.length);
      ensure(trackers.every(isId));
      ensure(trackers.every((id) => settingTrackers.has(id) || isHabitWatch(id)), TOO_NEW);
    }
    ensure(answers === undefined || Array.isArray(answers));
    ensure(previousId === undefined || isId(previousId));
    return {
      decision,
      regret,
      revisit,
      ...(trackers && { trackers: [...trackers] }),
      ...(answers && { answers: answers.map(readAnswer) }),
      ...(previousId && { previousId }),
    };
  },
  hiddenFinding(value, tracker, { id }) {
    ensure(isObject(value) && isText(value.key) && id === hiddenFindingId(value.key));
    return { key: value.key };
  },
  exercise(value) {
    ensure(isObject(value));
    return readExerciseName(value);
  },
  workout(value) {
    ensure(isObject(value));
    const { startedAt, finishedAt, planName, program, exercises, note } = value;
    ensure(note === undefined || isTrimmed(note, DAY_NOTE_LIMIT));
    ensure(isTimestamp(startedAt) && (finishedAt === undefined || isTimestamp(finishedAt)));
    ensure(planName === undefined || isPlanName(planName));
    return {
      startedAt,
      ...(finishedAt !== undefined && { finishedAt }),
      ...(planName !== undefined && { planName }),
      ...(program !== undefined && { program: readTurn(program) }),
      exercises: readUnique(exercises, readPerformed),
      ...(note !== undefined && { note }),
    };
  },
  plan(value) {
    ensure(isObject(value) && isPlanName(value.name));
    const exercises = readUnique(value.exercises, readPlanExercise);
    ensure(exercises.length >= 1 && exercises.length <= PLAN_EXERCISE_LIMIT);
    ensure(value.days === undefined || (areWeekdays(value.days) && value.days.length));
    return { name: value.name, exercises, ...(value.days && { days: [...value.days] }) };
  },
  program(value) {
    ensure(isObject(value));
    const { name, planIds, days, weeks, startedAt } = value;
    ensure(isText(name) && name.length <= PROGRAM_NAME_LIMIT);
    ensure(Array.isArray(planIds) && planIds.length >= 1 && planIds.length <= PROGRAM_PLAN_LIMIT && planIds.every(isId));
    ensure(areWeekdays(days) && days.length && isNumberFor(weeks, PROGRAM_WEEKS_RULES));
    ensure(startedAt === undefined || isTimestamp(startedAt));
    return { name, planIds: [...planIds], days: [...days], weeks, ...(startedAt !== undefined && { startedAt }) };
  },
  sleepTimes(value) {
    ensure(isObject(value));
    const { startedAt, wokeAt } = value;
    ensure(isTimestamp(startedAt) && isTimestamp(wokeAt) && isSleep(value));
    return { startedAt, wokeAt };
  },
  fastTimes(value) {
    ensure(isObject(value));
    const { startedAt, endedAt } = value;
    ensure(isTimestamp(startedAt) && isTimestamp(endedAt) && isFast(value));
    return { startedAt, endedAt };
  },
  habit(value, tracker, { id }) {
    ensure(isObject(value) && isHabitId(id));
    const { name, away, part, days } = value;
    ensure(isText(name) && name === name.trim() && name.length <= HABIT_NAME_LIMIT);
    ensure(away === undefined || away === true);
    ensure(part === undefined || DAY_PARTS.includes(part));
    ensure(days === undefined || isDayList(days));
    return { name, ...(away && { away }), ...(part && { part }), ...(days && { days: [...days] }) };
  },
  habitSkip(value, tracker, { id, date }) {
    ensure(isObject(value));
    const { habit, why } = value;
    ensure(isHabitId(habit) && id === habitSkipId(date, habit));
    ensure(why === undefined || isTrimmed(why, SKIP_REASON_LIMIT));
    return { habit, ...(why && { why }) };
  },
  habitDone(value, tracker, { id, date }) {
    ensure(isObject(value));
    const { habit } = value;
    ensure(isHabitId(habit) && habit !== FIRST_HABIT_ID && id === habitDoneId(date, habit));
    return { habit };
  },
  routine(value, tracker, { id }) {
    ensure(isObject(value) && isHabitId(id));
    const { name, cue, days, steps, part } = value;
    ensure(isTrimmed(name, ROUTINE_NAME_LIMIT));
    ensure(part === undefined || DAY_PARTS.includes(part));
    ensure(cue === undefined || isTrimmed(cue, ROUTINE_CUE_LIMIT));
    ensure(isDayList(days));
    const clean = readUniqueById(steps, readStep);
    const targets = clean.map((step) => step.habit ?? step.tracker ?? step.reading).filter(Boolean);
    ensure(clean.length <= STEP_LIMIT && new Set(targets).size === targets.length);
    return { name, ...(cue && { cue }), ...(part && { part }), days: [...days], steps: clean };
  },
  routineDay(value, tracker, { id, date }) {
    ensure(isObject(value));
    const { routine, done } = value;
    ensure(isHabitId(routine) && id === routineDayId(date, routine));
    const clean = readUniqueById(done, readDoneText);
    ensure(clean.length);
    return { routine, done: clean };
  },
  project(value) {
    ensure(isObject(value));
    const { name, tracker, away } = value;
    ensure(isText(name) && name === name.trim() && name.length <= PROJECT_NAME_LIMIT);
    ensure((tracker === undefined || INTEREST_IDS.includes(tracker)) && (away === undefined || away === true));
    return { name, ...(tracker && { tracker }), ...(away && { away }) };
  },
  session(value) {
    ensure(isObject(value));
    const { tracker, startedAt, endedAt, project, note } = value;
    ensure(INTEREST_IDS.includes(tracker) && isTimestamp(startedAt) && isTimestamp(endedAt) && isSession(value));
    ensure(project === undefined || isId(project));
    ensure(note === undefined || (isText(note) && note === note.trim() && note.length <= SESSION_NOTE_LIMIT));
    return { tracker, startedAt, endedAt, ...(project !== undefined && { project }), ...(note !== undefined && { note }) };
  },
  feelingDetails(value) {
    ensure(isObject(value));
    const { reasons, note } = value;
    ensure(reasons !== undefined || note !== undefined);
    if (reasons !== undefined) {
      ensure(Array.isArray(reasons) && reasons.length && new Set(reasons).size === reasons.length);
      ensure(reasons.every((reason) => isText(reason) && reason.length <= REASON_LIMIT));
    }
    ensure(note === undefined || (isText(note) && note.length <= FEELING_NOTE_LIMIT));
    return { ...(reasons && { reasons: [...reasons] }), ...(note !== undefined && { note }) };
  },
  dayDetails(value, tracker, { id, date }) {
    ensure(isObject(value));
    const { of, minutes, note } = value;
    ensure(isDetailTarget(of) && id === dayDetailsId(date, of));
    ensure(minutes !== undefined || note !== undefined);
    ensure(minutes === undefined || (TIMED.includes(of) && isNumberFor(minutes, MINUTE_RULES)));
    ensure(note === undefined || isTrimmed(note, DAY_NOTE_LIMIT));
    return { of, ...(minutes !== undefined && { minutes }), ...(note !== undefined && { note }) };
  },
  category(value, tracker, { id }) {
    ensure(isObject(value));
    const { key, name } = value;
    ensure(isCategoryKey(key) && isText(name) && name.length <= CATEGORY_NAME_LIMIT && id === categoryId(key));
    return { key, name };
  },
  categoryLimit(value, tracker, { id, date }) {
    ensure(isObject(value));
    const { category, limit } = value;
    ensure(isCategoryKey(category) && date.endsWith('-01') && id === limitId(date, category));
    ensure(limit === undefined || isNumberFor(limit, settingTrackers.get('budget')));
    return { category, ...(limit !== undefined && { limit }) };
  },
  balance(value, tracker, { id }) {
    ensure(isObject(value));
    const { type, name } = value;
    const key = balanceKey(id);
    ensure(ACCOUNT_TYPES.includes(type) && isText(key) && (!ACCOUNT_TYPES.includes(key) || key === type));
    ensure(isText(name) && name.length <= BALANCE_NAME_LIMIT);
    const { goal } = value;
    ensure(goal === undefined || isNumberFor(goal, AMOUNT_RULES));
    return given({ type, name, goal });
  },
  transfer(value) {
    ensure(isObject(value));
    const { amount, from, to, name, holding, units, before } = value;
    ensure(isNumberFor(amount, AMOUNT_RULES) && [from, to, name].every(isMoneyName) && from !== to);
    ensure(before === undefined || isNumberFor(before, AMOUNT_RULES));
    ensure(holding === undefined ? units === undefined : isId(holding) && Number.isFinite(units) && units !== 0);
    return given({ amount, from, to, name, holding, units, before });
  },
  holding(value) {
    ensure(isObject(value));
    const { name, units, paid, price, pricedOn } = value;
    ensure(isMoneyName(name) && [units, paid, price].every((number) => Number.isFinite(number) && number >= 0) && isDay(pricedOn));
    return { name, units, paid, price, pricedOn };
  },
  balanceAmount(value, tracker, { id, date }) {
    ensure(isObject(value));
    const { balance, amount } = value;
    ensure(isText(balance) && !BALANCE_TYPES.includes(balance) && date.endsWith('-01') && id === amountId(date, balance));
    // Below zero is an overdrawn account or an overpaid debt.
    ensure(isNumberFor(Math.abs(amount), settingTrackers.get('debt')));
    return { balance, amount };
  },
  units(value, tracker, { id }) {
    ensure(isObject(value) && id === UNITS.id);
    const { weight, unlabelledWeight, length, currency } = value;
    const hasWeight = weight !== undefined || unlabelledWeight !== undefined;
    ensure(!hasWeight || (WEIGHT_UNITS.includes(weight) && WEIGHT_UNITS.includes(unlabelledWeight)));
    ensure(length === undefined || LENGTH_UNITS.includes(length));
    ensure(currency === undefined || currency === '' || CURRENCY_CODE.test(currency));
    ensure(hasWeight || length !== undefined || currency !== undefined);
    return { ...(hasWeight && { weight, unlabelledWeight }), ...(length !== undefined && { length }), ...(currency !== undefined && { currency }) };
  },
  appearance(value, tracker, { id }) {
    ensure(isObject(value) && id === APPEARANCE.id);
    const { weekStart, barNames } = value;
    ensure(weekStart === undefined || WEEK_STARTS.includes(weekStart));
    ensure(barNames === undefined || BAR_NAMES.includes(barNames));
    ensure(weekStart !== undefined || barNames !== undefined);
    return { ...(weekStart && { weekStart }), ...(barNames && { barNames }) };
  },
  sleepAlarm(value, tracker, { id }) {
    ensure(isObject(value) && id === SLEEP_ALARM.id);
    const { time, on } = value;
    ensure(typeof time === 'string' && ALARM_TIME.test(time) && typeof on === 'boolean');
    return { time, on };
  },
  measuredParts(value, tracker, { id }) {
    ensure(isObject(value) && id === MEASURED_PARTS.id);
    const { parts } = value;
    ensure(Array.isArray(parts) && new Set(parts).size === parts.length && parts.every(isText));
    ensure(parts.every((part) => PART_KEYS.includes(part)), TOO_NEW);
    return { parts: [...parts] };
  },
  measurement(value, tracker, { id, date }) {
    ensure(isObject(value));
    const { part, length, unit } = value;
    ensure(isText(part));
    ensure(PART_KEYS.includes(part), TOO_NEW);
    ensure(id === measurementId(date, part) && LENGTH_UNITS.includes(unit) && isNumberFor(length, lengthRules(unit)));
    return { part, length, unit };
  },
  person(value) {
    ensure(isObject(value));
    const { name } = value;
    ensure(isText(name) && name === name.trim() && name.length <= PERSON_NAME_LIMIT);
    return { name };
  },
  peopleDetails(value) {
    ensure(isObject(value));
    return { people: readPeople(value.people) };
  },
  event(value, tracker, { date }) {
    ensure(isObject(value));
    const { name, endDate, time, endTime, repeat, until, people, place, note, reminder, skipped } = value;
    ensure(isText(name) && name === name.trim());
    ensure([endDate, until].every((day) => day === undefined || isDay(day)));
    ensure([time, endTime, repeat, reminder].every((text) => text === undefined || typeof text === 'string'));
    ensure([place, note].every((text) => text === undefined || (isText(text) && text === text.trim())));
    ensure(skipped === undefined || (Array.isArray(skipped) && skipped.every(isDay)));
    const known = Object.entries({ name, endDate, time, endTime, repeat, until, place, note, reminder, skipped })
      .filter(([, field]) => field !== undefined);
    const clean = Object.fromEntries(known);
    ensure(!eventProblem(clean, date));
    return { ...clean, ...(people !== undefined && { people: readPeople(people) }) };
  },
  due(value, tracker) {
    ensure(isObject(value));
    const { name, repeat, repeatDay, amount, paid, skipped, doneOn, nextId, people, note, cost, time, reminder, account } = value;
    ensure(account === undefined || (doneOn !== undefined && isMoneyName(account)));
    ensure(isText(name) && name.length <= DUE_NAME_LIMIT);
    ensure(repeat === undefined || Object.hasOwn(REPEATS, repeat));
    ensure(repeatDay === undefined || (Number.isInteger(repeatDay) && repeatDay >= 1 && repeatDay <= 31));
    ensure(amount === undefined || isNumberFor(amount, AMOUNT_RULES));
    ensure(doneOn === undefined || isDay(doneOn));
    ensure(nextId === undefined || isId(nextId));
    ensure(paid === undefined || (doneOn !== undefined && isNumberFor(paid, AMOUNT_RULES)));
    ensure(skipped === undefined || (skipped === true && doneOn !== undefined && paid === undefined));
    ensure(people === undefined || tracker.hasPeople);
    ensure(note === undefined || (tracker.hasNote && isTrimmed(note, DUE_NOTE_LIMIT)));
    ensure(cost === undefined || (tracker.hasCost && isNumberFor(cost, AMOUNT_RULES)));
    ensure(time === undefined || (typeof time === 'string' && TIME.test(time)));
    ensure(reminder === undefined || Object.hasOwn(reminderChoices(time), reminder));
    const known = {
      name, repeat, repeatDay, amount, paid, skipped, doneOn, nextId, note, cost, time, reminder, account,
      people: people === undefined ? undefined : readPeople(people),
    };
    return Object.fromEntries(Object.entries(known).filter(([, field]) => field !== undefined));
  },
};

function readEntry({ id, trackerId, date, value, editedAt, deleted, ...extras }) {
  ensure(isId(id) && isId(trackerId));
  const tracker = entryTrackers.get(trackerId);
  ensure(tracker, TOO_NEW);
  ensure(isDay(date) && isTimestamp(editedAt));
  ensure(tracker.type !== 'monthly' || date.endsWith('-01'));
  // A several-a-day id with a slash could overwrite a one-a-day reading of another tracker.
  ensure(tracker.multiple ? !id.includes('/') : id === `${date}/${trackerId}`);
  if (deleted !== undefined) {
    ensure(deleted === true && value === null);
    return { id, trackerId, date, value, editedAt, deleted };
  }
  const read = (saved) => valueReaders[tracker.type](saved, tracker, { id, date });
  return { id, trackerId, date, value: read(value), editedAt, ...readExtras(extras, read) };
}

// Beside the value: what it was before the first correction, and the time and note of a reading.
function readExtras({ was, time, note }, read) {
  ensure(time === undefined || CLOCK_TIME.test(time));
  ensure(note === undefined || isTrimmed(note, DAY_NOTE_LIMIT));
  return { ...(was !== undefined && { was: read(was) }), ...(time !== undefined && { time }), ...(note !== undefined && { note }) };
}

function readSetting({ id, on, name, editedAt }) {
  ensure(isId(id));
  ensure(settingTrackers.has(id), TOO_NEW);
  ensure(isTimestamp(editedAt));
  ensure(on === undefined || typeof on === 'boolean');
  ensure(name === undefined || (typeof name === 'string' && name.length <= NAME_LIMIT));
  return { id, ...(on !== undefined && { on }), ...(name !== undefined && { name }), editedAt };
}

function readRecords(records, read) {
  ensure(Array.isArray(records) && records.every(isObject));
  const clean = records.map(read);
  ensure(new Set(clean.map(({ id }) => id)).size === clean.length);
  return clean;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Rejected(NOT_A_BACKUP);
  }
}

export function parseBackup(text) {
  try {
    const file = parseJson(text);
    ensure(isObject(file) && file.app === APP, NOT_A_BACKUP);
    ensure(!(file.format > FORMAT), TOO_NEW);
    ensure(file.format === FORMAT || OLDER_FORMATS.includes(file.format));
    const { photosLeftOut } = file;
    return {
      entries: readRecords(file.entries, readEntry),
      settings: readRecords(file.settings, readSetting),
      ...(Number.isInteger(photosLeftOut) && photosLeftOut > 0 && { photosLeftOut }),
    };
  } catch (error) {
    if (error instanceof Rejected) return { error: error.message };
    throw error;
  }
}

const isLater = (record, other) => Date.parse(record.editedAt) > Date.parse(other.editedAt);

export const shouldRestore = (local, incoming) => !local || isLater(incoming, local);

const counted = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function restoreSummary(outcomes) {
  const written = outcomes.filter((outcome) => outcome.written);
  const readings = written.filter(({ store, incoming }) => store === 'entries' && !incoming.deleted).length;
  const settings = written.filter(({ store }) => store === 'settings').length;
  const removed = written.filter(({ local, incoming }) => incoming.deleted && local && !local.deleted).length;
  const kept = outcomes.filter(({ local, incoming }) => local && isLater(local, incoming)).length;

  const restored = [readings && counted(readings, 'reading'), settings && counted(settings, 'setting')].filter(Boolean);
  const sentences = [];
  if (restored.length) sentences.push(`Restored ${restored.join(' and ')}.`);
  if (removed) sentences.push(`Removed ${counted(removed, 'reading')} deleted more recently in the backup.`);
  if (!sentences.length) sentences.push('Nothing new to restore.');
  if (kept) sentences.push(`${counted(kept, 'newer one')} on this device ${kept === 1 ? 'was' : 'were'} kept.`);
  return sentences.join(' ');
}
