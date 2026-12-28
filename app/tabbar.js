import { byId } from './ui.js';

const PREVIEW_MS = 180;
const MENU_MS = 480;
const SLIDE_SLOP_PX = 8;
const ABOVE_BAR_SLACK_PX = 12;
const MENU_EDGE_PX = 8;
const RUBBER_BAND = 0.2;
const SPRING = { stiffness: 620, damping: 38, steps: 4, longestFrameS: 0.032, restPx: 0.2, restSpeed: 4 };
const STRETCH = { fullSpeed: 6000, most: 0.22, squash: 0.6 };
const BUZZ_MS = { menu: 14, tab: 8, item: 6 };

export function tabAt(x, centres) {
  const distances = centres.map((centre) => Math.abs(x - centre));
  return distances.indexOf(Math.min(...distances));
}

export function pillPosition(x, first, last) {
  if (x < first) return first - (first - x) * RUBBER_BAND;
  return x > last ? last + (x - last) * RUBBER_BAND : x;
}

// Some browsers throw instead of ignoring the call.
const buzz = (ms) => {
  try {
    navigator.vibrate?.(ms);
  } catch {}
};

function springPill(host) {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let x = 0;
  let speed = 0;
  let goal = 0;
  let frame = 0;
  let last = 0;
  const place = () => {
    const stretch = Math.min(Math.abs(speed) / STRETCH.fullSpeed, STRETCH.most);
    host.style.setProperty('--pill', `translateX(${x}px) scale(${1 + stretch}, ${1 - stretch * STRETCH.squash})`);
  };
  const jump = (to) => {
    cancelAnimationFrame(frame);
    frame = 0;
    x = goal = to;
    speed = 0;
    place();
  };
  const tick = (now) => {
    const step = Math.min((now - last) / 1000, SPRING.longestFrameS) / SPRING.steps;
    last = now;
    for (let n = 0; n < SPRING.steps; n++) {
      speed += ((goal - x) * SPRING.stiffness - speed * SPRING.damping) * step;
      x += speed * step;
    }
    if (Math.abs(goal - x) < SPRING.restPx && Math.abs(speed) < SPRING.restSpeed) return jump(goal);
    place();
    frame = requestAnimationFrame(tick);
  };
  return {
    jump,
    to(next) {
      if (still.matches) return jump(next);
      goal = next;
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
  };
}

export function startTabBar(bar, wideWindow) {
  const tabs = [...bar.querySelectorAll('[data-menu]')];
  const preview = byId('preview');
  const previews = [...preview.children];
  const pill = springPill(bar);
  let press = null;
  let openTab = null;
  let swallowClick = false;

  const menuOf = (tab) => byId(tab.dataset.menu);
  const tabOf = (node) => node.closest?.('#bar > [data-menu]');
  const markHeld = (held) => tabs.forEach((tab) => tab.classList.toggle('held', tab === held));
  const centreOf = (tab) => tab.offsetLeft + tab.offsetWidth / 2;
  const isAboveBar = (y) => y < bar.getBoundingClientRect().top - ABOVE_BAR_SLACK_PX;

  function closeMenu() {
    if (!openTab) return;
    if (menuOf(openTab).contains(document.activeElement)) openTab.focus({ preventScroll: true });
    menuOf(openTab).hidden = true;
    openTab.setAttribute('aria-expanded', 'false');
    openTab.classList.remove('held');
    openTab = null;
  }

  function openMenu(tab) {
    if (openTab === tab) return;
    closeMenu();
    const menu = menuOf(tab);
    menu.hidden = false;
    const centred = bar.getBoundingClientRect().left + centreOf(tab) - menu.offsetWidth / 2;
    const rightmost = document.documentElement.clientWidth - menu.offsetWidth - MENU_EDGE_PX;
    menu.style.left = `${Math.max(MENU_EDGE_PX, Math.min(centred, rightmost))}px`;
    tab.setAttribute('aria-expanded', 'true');
    tab.classList.add('held');
    openTab = tab;
  }

  function hold() {
    clearTimeout(press.previewTimer);
    press.held = true;
    bar.classList.add('holding');
    markHeld(press.tab);
  }

  // The large icons slide in from the side the finger is heading to.
  function showSliding() {
    const shown = tabs.indexOf(press.tab);
    previews.forEach((icon, index) => icon.setAttribute('class', index === shown ? 'shown' : index < shown ? 'before' : 'after'));
    bar.classList.add('sliding');
    preview.classList.add('sliding');
    markHeld(press.tab);
  }

  function armMenu() {
    clearTimeout(press.menuTimer);
    press.menuTimer = setTimeout(() => {
      buzz(BUZZ_MS.menu);
      openMenu(press.tab);
    }, MENU_MS);
  }

  function highlight(item) {
    if (item === press.item) return;
    press.item?.classList.remove('hot');
    item?.classList.add('hot');
    press.item = item;
    if (item) buzz(BUZZ_MS.item);
  }

  function endPress() {
    clearTimeout(press.previewTimer);
    clearTimeout(press.menuTimer);
    highlight(null);
    bar.classList.remove('holding', 'sliding');
    preview.classList.remove('sliding');
    markHeld(openTab);
    press = null;
  }

  function reset() {
    if (press) {
      endPress();
      swallowClick = true;
    }
    closeMenu();
  }

  bar.addEventListener('pointerdown', (event) => {
    if (press) return;
    swallowClick = false;
    const tab = tabOf(event.target);
    if (!tab || wideWindow.matches || event.button) return;
    // Captured by the tab, not the bar, so that a plain tap still clicks the tab.
    tab.setPointerCapture(event.pointerId);
    press = { id: event.pointerId, tab, x: event.clientX, held: false, slid: false, item: null };
    pill.jump(centreOf(tab));
    previews.forEach((icon, index) => icon.setAttribute('class', index < tabs.indexOf(tab) ? 'before' : 'after'));
    press.previewTimer = setTimeout(hold, PREVIEW_MS);
    armMenu();
  });

  bar.addEventListener('pointermove', (event) => {
    if (event.pointerId !== press?.id) return;
    const item = openTab && document.elementFromPoint(event.clientX, event.clientY)?.closest('.tab-menu a');
    highlight(item || null);
    if (item || isAboveBar(event.clientY)) return;
    if (!press.slid && Math.abs(event.clientX - press.x) < SLIDE_SLOP_PX) return;
    if (!press.held) hold();
    const x = event.clientX - bar.getBoundingClientRect().left;
    const centres = tabs.map(centreOf);
    pill.to(pillPosition(x, centres[0], centres.at(-1)));
    const tab = tabs[tabAt(x, centres)];
    if (tab === press.tab) return;
    press.tab = tab;
    // From here on it is a slide: the options close and don't open again until the next press.
    press.slid = true;
    clearTimeout(press.menuTimer);
    closeMenu();
    showSliding();
    buzz(BUZZ_MS.tab);
  });

  bar.addEventListener('pointerup', (event) => {
    if (event.pointerId !== press?.id) return;
    const { tab, held, slid, item } = press;
    const away = !item && isAboveBar(event.clientY);
    endPress();
    // A plain tap is left to the browser's own click.
    if (!held && !slid && !away && !item) return;
    swallowClick = true;
    if (item) item.click();
    else if (away) closeMenu();
    else if (openTab && !slid) return;
    else tab.click();
  });

  bar.addEventListener('pointercancel', (event) => {
    if (event.pointerId === press?.id) reset();
  });

  bar.addEventListener('click', (event) => {
    const tab = tabOf(event.target);
    if (!tab || wideWindow.matches) return;
    // detail is 0 for keyboard, screen reader and scripted clicks, which no pointer gesture precedes.
    if (event.detail && (press || swallowClick)) {
      swallowClick = false;
      event.preventDefault();
    } else {
      closeMenu();
    }
  });

  // A mouse drag or a phone's long-press callout on a link would take the gesture over.
  for (const type of ['dragstart', 'contextmenu']) {
    bar.addEventListener(type, (event) => {
      if (!wideWindow.matches && tabOf(event.target)) event.preventDefault();
    });
  }

  // A tap on the page already shown raises no hashchange, which would leave the menu open.
  for (const tab of tabs) menuOf(tab).addEventListener('click', closeMenu);

  document.addEventListener('pointerdown', (event) => {
    if (!press && openTab && !menuOf(openTab).contains(event.target) && !openTab.contains(event.target)) closeMenu();
  }, true);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const tab = press?.tab ?? openTab;
      if (!tab) return;
      event.preventDefault();
      reset();
      tab.focus({ preventScroll: true });
      return;
    }
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!step || wideWindow.matches) return;
    const tab = tabOf(event.target);
    if (tab && event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(tab);
      menuOf(tab).querySelector('a').focus();
    } else if (openTab && menuOf(openTab).contains(event.target)) {
      event.preventDefault();
      const items = [...menuOf(openTab).querySelectorAll('a')];
      items.at((items.indexOf(event.target) + step) % items.length).focus();
    }
  });

  function describeMenus() {
    reset();
    for (const tab of tabs) {
      if (wideWindow.matches) {
        tab.removeAttribute('aria-expanded');
        tab.removeAttribute('aria-controls');
      } else {
        tab.setAttribute('aria-expanded', 'false');
        tab.setAttribute('aria-controls', tab.dataset.menu);
      }
    }
  }
  wideWindow.addEventListener('change', describeMenus);
  describeMenus();

  return { reset };
}
