export const REST_CHOICES = [[0, 'Off'], [60, '60 s'], [90, '90 s'], [120, '2 min'], [180, '3 min']];
export const DEFAULT_REST_SECONDS = 90;
export const EXTEND_SECONDS = 30;
const SECOND_MS = 1000;

export const restSeconds = (stored) =>
  REST_CHOICES.find(([seconds]) => String(seconds) === stored)?.[0] ?? DEFAULT_REST_SECONDS;

export const restEnd = (seconds, now) => now + seconds * SECOND_MS;

export const remainingSeconds = (end, now) => Math.max(0, Math.ceil((end - now) / SECOND_MS));

export const extendedEnd = (end, now) => restEnd(EXTEND_SECONDS, Math.max(end, now));

export const countdown = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
