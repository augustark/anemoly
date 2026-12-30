import { localDate, shiftDay, formatAmount } from './trackers.js';
import { addMonths, monthStart } from './due.js';
import { median, dailyTotals } from './charts.js';
import { startOfWeek, weekOrder, WEEKDAYS } from './workout.js';
import { lengthText, clockMinutes, clockText } from './sleep.js';
import { FAST_TIMES } from './fasting.js';
import { readingsOf, usualValue, usualWeekdays, usualWorkoutMinutes, USUAL_WINDOW_DAYS } from './facts.js';
import { usualBefore } from './daily.js';

const MONTHS_IN_YEAR = 12;
const FEWEST_FOR_USUAL = 4;
const NOON = 12 * 60;
const DAY_MINUTES = 24 * 60;

const mean = (numbers) => numbers.reduce((sum, one) => sum + one, 0) / numbers.length;

// The last full week, as the week starts in Settings.
export function weekStory(records, today) {
  const start = shiftDay(startOfWeek(today), -7);
  const end = shiftDay(start, 6);
  const within = (trackerId) => [...readingsOf(records, trackerId, end)]
    .filter(([date]) => date >= start).map(([, value]) => value);
  const [nights, trained, fasts, weights] = ['sleep', 'training', 'fasting', 'weight'].map(within);
  return {
    start,
    end,
    ...(nights.length && { sleepMinutes: Math.round(mean(nights) * 60) }),
    ...(trained.length && { trained: trained.length }),
    ...(fasts.length && { fasts: fasts.length }),
    ...(weights.length && { weight: Math.round(mean(weights) * 10) / 10 }),
  };
}

const recentFasts = (records, today) => {
  const from = shiftDay(today, -USUAL_WINDOW_DAYS);
  return records
    .filter(({ trackerId, date, deleted }) => trackerId === FAST_TIMES.id && !deleted && date > from)
    .map(({ value }) => value);
};

// Only timed fasts have a length.
function usualFastMinutes(records, today) {
  const lengths = recentFasts(records, today)
    .map(({ startedAt, endedAt }) => Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60_000));
  return lengths.length < FEWEST_FOR_USUAL ? null : Math.round(median(lengths));
}

// Clock times are counted from noon, so that starts either side of midnight stay together.
function usualFastStart(records, today) {
  const starts = recentFasts(records, today)
    .map(({ startedAt }) => (clockMinutes(startedAt) - NOON + DAY_MINUTES) % DAY_MINUTES);
  return starts.length < FEWEST_FOR_USUAL ? null : clockText((Math.round(median(starts)) + NOON) % DAY_MINUTES);
}

// Only what has enough readings to be usual, as { id, value, detail? }. weightUnit is the unit weights are shown in.
export function usualFacts(records, today, weightUnit) {
  const sleep = usualValue(readingsOf(records, 'sleep', today), today);
  const days = usualWeekdays(readingsOf(records, 'training', today), today);
  const minutes = usualWorkoutMinutes(records, today);
  const fast = usualFastMinutes(records, today);
  const start = usualFastStart(records, today);
  const weight = usualBefore(readingsOf(records, 'weight', today), shiftDay(today, 1));
  const spent = dailyTotals(records.filter(({ trackerId, deleted, date }) =>
    trackerId === 'spending' && !deleted && date < today && date > shiftDay(today, -USUAL_WINDOW_DAYS)));
  const weekdays = days && weekOrder().filter((day) => days.includes(day)).map((day) => WEEKDAYS[day]).join(', ');
  return [
    sleep !== null && { id: 'sleep', value: `${lengthText(Math.round(sleep * 60))} a night` },
    weekdays && { id: 'training', value: weekdays, ...(minutes && { detail: `${Math.round(minutes)} min` }) },
    fast !== null && { id: 'fasting', value: lengthText(fast), ...(start && { detail: `From about ${start}` }) },
    weight && { id: 'weight', value: `${weight.low.toFixed(1)} to ${weight.high.toFixed(1)} ${weightUnit}` },
    spent.length >= FEWEST_FOR_USUAL
      && { id: 'spending', value: `${formatAmount(median(spent.map(({ value }) => value)))} a day`, detail: 'On days with spending' },
  ].filter(Boolean);
}

// The last 12 months with anything logged, oldest first. dates is a Set.
export function loggedByMonth(dates, today = localDate()) {
  const logged = [...dates].filter((date) => date <= today).sort();
  if (!logged.length) return null;
  const oldest = addMonths(monthStart(today), 1 - MONTHS_IN_YEAR);
  const first = monthStart(logged[0]) > oldest ? monthStart(logged[0]) : oldest;
  const months = [];
  for (let month = first; month <= today; month = addMonths(month, 1)) {
    months.push({ month, count: logged.filter((date) => monthStart(date) === month).length });
  }
  return { since: logged.find((date) => date >= first), total: months.reduce((sum, { count }) => sum + count, 0), months };
}
