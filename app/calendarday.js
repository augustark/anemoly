import { el, button, saveWithUndo, wideWindow } from './ui.js';
import { changeLinked, entriesOfTrackers } from './store.js';
import { openSheet } from './sheet.js';
import { iconButton } from './noterow.js';
import { shiftDay, dateLabel, dayHeading, localDate } from './trackers.js';
import { describeItem, minutesOf, timeOf, layoutLanes } from './calendar.js';
import { startOfWeek } from './workout.js';
import { EVENT, splitEvent, moveEvent, clockOf } from './events.js';

const FIRST_HOUR = 7;
const LAST_HOUR = 22;
const UNKNOWN_LENGTH = 60;
const SNAP = 15;
const NEW_LENGTH = 30;
const RESIZE_EDGE = 12;
const SCROLL_EDGE = 56;
const SCROLL_STEP = 10;
const HOLD_MS = 350;
const HOLD_SLOP = 8;
const SWIPE_PX = 56;
const SWIPE_MS = 350;
const CLICK_AFTER_DRAG_MS = 60;
const ZOOM_RANGE = [0.6, 2.4];

let zoom = 1;
let scrolledWeek = '';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const snap = (minutes) => Math.round(minutes / SNAP) * SNAP;
const weekOf = (start) => Array.from({ length: 7 }, (_, index) => shiftDay(start, index));
const shortDay = (date, part) => new Intl.DateTimeFormat('en-GB', part).format(new Date(`${date}T12:00:00`));
const isLong = ({ start, end }) => end > start;

function dayItems(ctx, byDate, date) {
  const rows = (byDate.get(date) ?? []).map((item) => ({ date, item, ...describeItem(item) }));
  const timed = rows.filter((row) => row.time && !isLong(row));
  return { timed, anyTime: rows.filter((row) => !timed.includes(row)) };
}

const spanOf = ({ time, endTime }) => {
  const from = minutesOf(time);
  const to = endTime ? minutesOf(endTime) : from + UNKNOWN_LENGTH;
  return { from, long: Math.max(SNAP, to - from) };
};

function hourRange(rows) {
  const spans = rows.map(spanOf);
  const first = Math.min(FIRST_HOUR, ...spans.map(({ from }) => Math.floor(from / 60)));
  const last = Math.max(LAST_HOUR, ...spans.map(({ from, long }) => Math.ceil((from + long) / 60)));
  return { first, hours: Math.min(last, 24) - first };
}

const isEditable = ({ event, open }) => Boolean(event || (open && !open.record.todo));

const timeText = ({ time, endTime, usual }) => {
  if (usual) return `Usually ${clockOf(time)}`;
  return [time, endTime].filter(Boolean).map(clockOf).join(' to ');
};

const place = (node, from, long, first) => {
  node.style.setProperty('--from', (from - first * 60) / 60);
  node.style.setProperty('--long', long / 60);
};

function nowLine(first, className = 'now-line') {
  const now = new Date();
  const line = el('i', { className });
  place(line, now.getHours() * 60 + now.getMinutes(), 0, first);
  return line;
}

function lanes(ctx, rows, first, date) {
  const { placed, count } = layoutLanes(rows.map((row) => ({ ...spanOf(row), row })));
  const column = el('div', { className: date === ctx.today ? 'lanes today' : 'lanes' });
  column.dataset.date = date;
  column.append(...placed.map(({ from, long, lane, row }) => {
    const href = ctx.href(row.item, row.date);
    const block = button('', () => { if (href) location.hash = href; },
      { className: row.usual ? 'block usual' : 'block', 'data-href': href ?? '', 'aria-label': `${row.name}, ${timeText(row)}` });
    block.append(el('strong', {}, row.name), el('span', { className: 'small' }, timeText(row)));
    place(block, from, long, first);
    block.style.setProperty('--lane', lane);
    block.style.setProperty('--lanes', count);
    if (!row.usual && isEditable(row.item)) editable.set(block, row);
    if (!row.usual && row.item.event) block.dataset.resizes = '';
    return block;
  }));
  if (date === ctx.today) {
    column.append(nowLine(first));
  }
  return column;
}

const editable = new WeakMap();

const swallowClicks = () => {
  const stop = (event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  addEventListener('click', stop, { capture: true });
  setTimeout(() => removeEventListener('click', stop, { capture: true }), CLICK_AFTER_DRAG_MS);
};

// A touch has to rest before it drags, so that a swipe still scrolls; a mouse drags at once.
function holdDrag(node, grab) {
  node.addEventListener('pointerdown', (down) => {
    const drag = down.button === 0 && grab(down);
    if (!drag) return;
    const isTouch = down.pointerType === 'touch';
    let isHeld = false;
    let isDragging = false;
    const hold = isTouch && setTimeout(() => {
      isHeld = true;
      drag.begin?.();
    }, HOLD_MS);
    const far = (event) => Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > HOLD_SLOP;
    const noScroll = (event) => { if (isHeld) event.preventDefault(); };
    const move = (event) => {
      if (event.pointerId !== down.pointerId) return;
      if (!isDragging && !far(event)) return;
      if (isTouch && !isHeld) {
        stop();
        return;
      }
      isDragging = true;
      drag.move(event);
    };
    const up = (event) => {
      if (event.pointerId !== down.pointerId) return;
      stop();
      if (isDragging) {
        swallowClicks();
        drag.end();
      }
    };
    const cancel = () => {
      stop();
      drag.cancel?.();
    };
    function stop() {
      clearTimeout(hold);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('touchmove', noScroll);
    }
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('touchmove', noScroll, { passive: false });
  });
}

export function onHoldRange(grid, choose) {
  holdDrag(grid, (down) => {
    const from = down.target.closest('[data-day]')?.dataset.day;
    if (!from) return null;
    let to = from;
    const days = () => [...grid.querySelectorAll('[data-day]')];
    const paint = () => {
      const [low, high] = [from, to].sort();
      days().forEach((node) => node.classList.toggle('in-range', node.dataset.day >= low && node.dataset.day <= high));
    };
    return {
      move(event) {
        to = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-day]')?.dataset.day ?? to;
        paint();
      },
      end() {
        choose(...[from, to].sort());
      },
    };
  });
}

export function onSwipe(node, step) {
  let start = null;
  node.addEventListener('pointerdown', (event) => {
    start = event.pointerType === 'touch' && event.isPrimary ? event : null;
  });
  node.addEventListener('pointerup', (event) => {
    if (!start) return;
    const dx = event.clientX - start.clientX;
    const isSwipe = Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > 2 * Math.abs(event.clientY - start.clientY)
      && event.timeStamp - start.timeStamp < SWIPE_MS;
    start = null;
    if (!isSwipe) return;
    const by = dx < 0 ? 1 : -1;
    const main = node.closest('main');
    swallowClicks();
    step(by);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      main?.animate([{ transform: `translateX(${by * 32}px)` }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
    }
  });
}

function applyChange(ctx, { item, date }, change, scope, message) {
  const record = item.event?.record ?? item.open.record;
  const newId = crypto.randomUUID();
  const write = () => changeLinked(record.id, (current) => {
    if (!current || current.deleted) return [];
    if (scope === 'all') return [moveEvent(current, change)];
    const [old, copy] = splitEvent(current, item.event.start, { later: scope === 'later' }, newId);
    return [old, moveEvent(copy, change)];
  });
  saveWithUndo(message, write, () => entriesOfTrackers([record.trackerId]), ctx.refresh);
}

function commit(ctx, row, change, message) {
  const record = row.item.event?.record ?? row.item.open.record;
  if (record.trackerId !== EVENT.id || !record.value.repeat) {
    applyChange(ctx, row, change, 'all', message);
    return;
  }
  let chosen = false;
  const choice = (text, scope) => button(text, () => {
    chosen = true;
    dialog.close();
    applyChange(ctx, row, change, scope, message);
  });
  const dialog = openSheet({
    title: 'Change which dates?',
    content: [el('p', {}, `${record.value.name} repeats.`)],
    actions: [choice('Only this one', 'one'), choice('This and later ones', 'later'), choice('All of them', 'all')],
  });
  dialog.addEventListener('close', () => { if (!chosen) ctx.redraw(); });
}

function editTimes(ctx, timeline, scroller) {
  const columns = () => [...timeline.querySelectorAll('.lanes')];
  holdDrag(timeline, (down) => {
    const block = down.target.closest('.block');
    const row = block && editable.get(block);
    if (block && !row) return null;
    const columnAt = (x) => columns().find((column) => x < column.getBoundingClientRect().right) ?? columns().at(-1);
    let column = block ? block.parentElement : columnAt(down.clientX);
    if (!block && down.target.closest('.hour-names')) return null;
    const first = Number(timeline.dataset.first);
    const minutesAt = (y) => {
      const box = column.getBoundingClientRect();
      return clamp(first * 60 + ((y - box.top) / box.height) * Number(timeline.dataset.hours) * 60, 0, 24 * 60 - SNAP);
    };
    const span = row ? spanOf(row) : { from: snap(minutesAt(down.clientY)), long: NEW_LENGTH };
    const resizes = Boolean(row?.item.event) && block.getBoundingClientRect().bottom - down.clientY <= RESIZE_EDGE;
    const offset = minutesAt(down.clientY) - span.from;
    const next = { ...span };
    let ghost = block;
    const scrollAtEdge = (y) => {
      const box = scroller === document.scrollingElement
        ? { top: 0, bottom: innerHeight } : scroller.getBoundingClientRect();
      // ponytail: scrolls only while the pointer moves; add a timer if holding still at the edge should scroll.
      if (y > box.bottom - SCROLL_EDGE) scroller.scrollBy(0, SCROLL_STEP);
      else if (y < box.top + SCROLL_EDGE) scroller.scrollBy(0, -SCROLL_STEP);
    };
    return {
      move(event) {
        scrollAtEdge(event.clientY);
        ghost?.classList.add('held');
        if (!ghost) {
          ghost = el('div', { className: 'block held' }, el('strong', {}, 'New'));
          column.append(ghost);
        }
        if (!row) {
          next.long = clamp(snap(minutesAt(event.clientY)) - next.from, NEW_LENGTH, 24 * 60 - next.from);
        } else if (resizes) {
          next.long = Math.max(SNAP, snap(minutesAt(event.clientY)) - next.from);
        } else {
          column = columnAt(event.clientX);
          if (ghost.parentElement !== column) column.append(ghost);
          next.from = clamp(snap(minutesAt(event.clientY) - offset), 0, 24 * 60 - next.long);
        }
        place(ghost, next.from, next.long, first);
      },
      cancel: () => { if (ghost) ctx.redraw(); },
      end() {
        const date = column.dataset.date;
        const end = timeOf(next.from + next.long);
        if (!row) {
          ctx.add({ date, lastDay: date, time: timeOf(next.from), endTime: end });
          return;
        }
        const days = Math.round((Date.parse(date) - Date.parse(row.date)) / 86400000);
        if (!days && next.from === span.from && next.long === span.long) return;
        const keepsEnd = Boolean(row.item.event) && (resizes || Boolean(row.endTime));
        const change = { days, time: timeOf(next.from), endTime: keepsEnd ? end : '' };
        const where = days ? `${dateLabel(date, ctx.today)}, ` : '';
        commit(ctx, row, change, resizes ? `Now ends at ${clockOf(end)}.` : `Moved to ${where}${clockOf(change.time)}.`);
      },
    };
  });
}

function zoomable(timeline) {
  const set = (value) => {
    zoom = clamp(value, ...ZOOM_RANGE);
    timeline.style.setProperty('--zoom', zoom);
  };
  set(zoom);
  timeline.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    set(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  let pinch = null;
  const gap = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  timeline.addEventListener('touchstart', (event) => {
    pinch = event.touches.length === 2 ? { gap: gap(event.touches), zoom } : null;
  }, { passive: true });
  timeline.addEventListener('touchmove', (event) => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    set(pinch.zoom * (gap(event.touches) / pinch.gap));
  }, { passive: false });
  timeline.addEventListener('contextmenu', (event) => event.preventDefault());
}

const hourNumbers = ({ first, hours }) => Array.from({ length: hours }, (_, index) => first + index);

function frame(timeline, { first, hours }) {
  timeline.dataset.first = first;
  timeline.dataset.hours = hours;
  timeline.style.setProperty('--hours', hours);
  zoomable(timeline);
  return timeline;
}

// The full "Any time" list sits above the hours; once it scrolls under the pinned bar, the bar takes over.
function watchCompact(view, scroller) {
  const onScroll = () => {
    if (!view.isConnected) {
      removeEventListener('scroll', onScroll);
      return;
    }
    const full = view.querySelector('.any-full');
    const bar = view.querySelector('.any-bar');
    if (!bar) return;
    view.classList.toggle('compact-any', full.getBoundingClientRect().top < bar.getBoundingClientRect().top - 1);
  };
  (scroller === document.scrollingElement ? window : scroller).addEventListener('scroll', onScroll, { passive: true });
}

export function anyChip(ctx, row) {
  const href = ctx.href(row.item, row.date);
  const mark = isLong(row) && !wideWindow.matches ? '' : el('span', { className: `mark ${row.mark}`, 'aria-hidden': 'true' });
  return el('button', { type: 'button', className: row.usual ? 'long usual' : 'long', title: row.name, 'data-href': href ?? '', onclick: () => { if (href) location.hash = href; } }, mark, el('span', {}, row.name));
}

function heading(ctx, title, unit, days) {
  const step = (name, label, by) => iconButton(name, label, () => {
    ctx.select(shiftDay(ctx.day, by));
    ctx.redraw();
  });
  return el('div', { className: 'month-head' },
    step('left', `Previous ${unit}`, -days), el('span', {}, title), step('right', `Next ${unit}`, days));
}

function dayButton(ctx, date, count) {
  const node = button('', () => {
    ctx.select(date);
    ctx.redraw(date);
  }, {
    className: date === ctx.today ? 'today' : '', 'aria-pressed': String(date === ctx.day),
    'aria-label': `${dateLabel(date, ctx.today)}, ${count} ${count === 1 ? 'item' : 'items'}`,
  });
  node.dataset.day = date;
  node.append(el('span', { className: 'name' }, shortDay(date, { weekday: 'short' })), el('b', {}, String(Number(date.slice(8)))));
  return node;
}

export function dayView(ctx) {
  const days = weekOf(startOfWeek(ctx.day));
  const byDate = ctx.items(days[0], days[6]);
  const { timed, anyTime } = dayItems(ctx, byDate, ctx.day);
  const strip = el('div', { className: 'week-strip' }, ...days.map((date) => dayButton(ctx, date, byDate.get(date)?.length ?? 0)));
  onSwipe(strip, (by) => {
    ctx.select(shiftDay(ctx.day, 7 * by));
    ctx.redraw();
  });
  const range = hourRange(timed);
  const column = lanes(ctx, timed, range.first, ctx.day);
  const timeline = frame(el('div', { className: 'timeline' },
    ...hourNumbers(range).map((hour) => {
      const clock = clockOf(timeOf(hour * 60));
      return button(el('span', {}, clock), () => ctx.add({ date: ctx.day, lastDay: ctx.day, time: timeOf(hour * 60) }),
        { className: 'hour', 'aria-label': `Add at ${clock}` });
    }), column), range);
  onSwipe(timeline, (by) => {
    ctx.select(shiftDay(ctx.day, by));
    ctx.redraw();
  });
  const scroller = ctx.scroller ?? document.scrollingElement;
  editTimes(ctx, timeline, scroller);
  const view = el('div', { className: 'day-view' },
    heading(ctx, dayHeading(ctx.day, ctx.today), 'day', 1), strip,
    anyTime.length ? el('div', { className: 'any-pin' },
      el('div', { className: 'any-bar' }, ...anyTime.map((row) => anyChip(ctx, row)))) : '',
    anyTime.length ? el('div', { className: 'any-full' }, el('h2', {}, 'Any time'), ctx.agenda(anyTime.map((row) => (isLong(row)
      ? { date: row.date, item: row.item, byDate: true } : row)), '')) : '',
    timeline);
  if (anyTime.length) watchCompact(view, scroller);
  return view;
}

const weekTitle = (first, last) => {
  const month = (date) => shortDay(date, { month: 'short' });
  const from = `${Number(first.slice(8))}${month(first) === month(last) ? '' : ` ${month(first)}`}`;
  return `${from} to ${Number(last.slice(8))} ${month(last)}`;
};

export function weekView(ctx, first = startOfWeek(ctx.day)) {
  const days = weekOf(first);
  const byDate = ctx.items(days[0], days[6]);
  const items = days.map((date) => dayItems(ctx, byDate, date));
  const range = hourRange(items.flatMap(({ timed }) => timed));
  const long = new Map();
  items.forEach(({ anyTime }, column) => anyTime.filter(isLong).forEach((row) => {
    const key = `${row.name} ${row.start} ${row.end}`;
    long.set(key, { row, from: long.get(key)?.from ?? column, to: column });
  }));
  const scroller = el('div', { className: 'week-scroll', tabIndex: 0, role: 'group', 'aria-label': 'The week, hour by hour' });
  const single = items.map(({ anyTime }) => anyTime.filter((row) => !isLong(row)));
  const waiting = items.flatMap(({ anyTime }, column) => {
    if (!anyTime.length) return [];
    const chip = anyTime.length === 1 ? anyChip(ctx, anyTime[0]) : el('button', { type: 'button', className: 'long', onclick: () => scroller.scrollTo({ top: 0 }) }, `${anyTime.length} items`);
    chip.style.gridColumn = String(column + 2);
    return [chip];
  });
  const compact = el('div', { className: 'week-row week-days' },
    el('span', { className: 'corner' }),
    ...days.map((date) => dayButton(ctx, date, byDate.get(date)?.length ?? 0)),
    waiting.length ? el('div', { className: 'any-bar' }, el('span', { className: 'corner' }, 'Any time'), ...waiting) : '');
  const bars = [...long.values()].map(({ row, from, to }) => {
    const chip = anyChip(ctx, row);
    chip.style.gridColumn = `${from + 2} / ${to + 3}`;
    return chip;
  });
  const cells = single.map((rows, column) => {
    const cell = el('span', { className: 'any' }, ...rows.map((row) => anyChip(ctx, row)));
    cell.style.gridColumn = String(column + 2);
    return cell;
  });
  const full = el('div', { className: 'week-row any-full' }, el('span', { className: 'corner' }, 'Any time'), ...bars, ...cells);
  const hours = frame(el('div', { className: 'week-hours' },
    el('div', { className: 'hour-names' }, ...hourNumbers(range).map((hour) => el('span', {}, clockOf(timeOf(hour * 60)).replace(':00', '')))),
    el('div', { className: 'week-columns' }, ...days.map((date, index) => lanes(ctx, items[index].timed, range.first, date)),
      ...(days.includes(ctx.today) ? [nowLine(range.first, 'now-line across wide-only')] : []))), range);
  scroller.dataset.week = days[0];
  scroller.append(el('div', { className: 'week-canvas' }, compact, full, hours));
  editTimes(ctx, hours, scroller);
  watchCompact(scroller, scroller);
  const element = el('div', { className: 'week-view' }, heading(ctx, weekTitle(days[0], days[6]), 'week', 7), scroller);
  const old = ctx.host.querySelector('.week-scroll');
  const kept = old && scrolledWeek === days[0] ? { top: old.scrollTop, left: old.scrollLeft } : null;
  scrolledWeek = days[0];
  return {
    element,
    shown() {
      if (kept) {
        scroller.scrollTo(kept);
        return;
      }
      const chosen = items[days.indexOf(ctx.day)]?.timed.map(spanOf).map(({ from }) => from) ?? [];
      const top = chosen.length ? (Math.min(...chosen) / 60 - range.first) / range.hours : 0;
      scroller.scrollTop = top * hours.offsetHeight;
      const [corner, ...heads] = compact.children;
      scroller.scrollLeft = heads[Math.max(days.indexOf(ctx.day), 0)].offsetLeft - corner.offsetWidth;
    },
  };
}
