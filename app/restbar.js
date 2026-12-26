import { REST_CHOICES, restSeconds, restEnd, remainingSeconds, extendedEnd, countdown } from './rest.js';
import { byId, el, field } from './ui.js';

const CHOICE_KEY = 'anemoly.restSeconds';
const TICK_MS = 250;
const VIBRATE_MS = 400;
const OVER = 'Rest is over';

const bar = byId('rest');
const text = byId('rest-text');
const more = byId('rest-more');
const stop = byId('rest-stop');
const announcement = byId('rest-announcement');

// Storage and vibration are extras: neither may get in the way of logging.
function attempt(action) {
  try {
    return action();
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

let choice = restSeconds(attempt(() => localStorage.getItem(CHOICE_KEY)));
let end;
let timer;

function halt() {
  clearInterval(timer);
  timer = undefined;
}

// Time left comes from the end timestamp, because intervals are throttled or paused in the background.
function tick() {
  const left = remainingSeconds(end, Date.now());
  if (left) {
    text.textContent = `Rest ${countdown(left)}`;
    return;
  }
  halt();
  if (document.activeElement === more) stop.focus();
  more.hidden = true;
  stop.textContent = 'Close';
  text.textContent = OVER;
  announcement.textContent = OVER;
  attempt(() => navigator.vibrate?.(VIBRATE_MS));
}

export function stopRest() {
  halt();
  bar.hidden = true;
  announcement.textContent = '';
}

export function startRest() {
  if (!choice) return stopRest();
  end = restEnd(choice, Date.now());
  more.hidden = false;
  stop.textContent = 'Stop';
  announcement.textContent = '';
  bar.hidden = false;
  timer ??= setInterval(tick, TICK_MS);
  tick();
}

export function restChoice() {
  const select = el('select', {}, ...REST_CHOICES.map(([seconds, label]) => el('option', { value: seconds }, label)));
  select.value = choice;
  select.onchange = () => {
    choice = Number(select.value);
    attempt(() => localStorage.setItem(CHOICE_KEY, select.value));
    if (!choice) stopRest();
  };
  return field('Rest', select);
}

more.onclick = () => {
  end = extendedEnd(end, Date.now());
  tick();
};
stop.onclick = () => {
  const hadFocus = bar.contains(document.activeElement);
  stopRest();
  if (hadFocus) document.querySelector('main:not([hidden]) h1').focus({ preventScroll: true });
};
document.addEventListener('visibilitychange', () => {
  if (timer && document.visibilityState === 'visible') tick();
});
