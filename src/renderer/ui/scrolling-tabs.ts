// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A bar of tabs that scrolls sideways (a project's tabs, the editor's tabs,
// the Knowledge views): the typed twin of the old projects-view.js's
// bindScrollingTabs and addScrollArrows, which the pages import. No scrollbar: a fade (.more-left / .more-right) on the
// side that has more, an arrow over each end (.tabs-scroll, .tabs-arrow), the
// open tab kept in sight, and a vertical wheel turned sideways.
// React code uses <ScrollingTabs> (ScrollingTabs.tsx).
import { PICONS } from './icons';
import { chevronRight } from './menu-model';
import { present } from '../../common/present';
import type { Optional } from '../../common/maybe';

export { chevronRight } from './menu-model';

/** The chevron of the left arrow (PICONS.chevronLeft). */
export const chevronLeft = (s = 11): string => PICONS.chevronLeft(s);

// One observer per kind of bar (its active-tab selector): a bar drawn again replaces the last one's.
const scrollingTabsObservers = new Map<string, ResizeObserver>();

/** Toggle the fades of a bar to what it has on each side. */
export function syncScrollFades(tabs: HTMLElement): void {
  const max = tabs.scrollWidth - tabs.clientWidth;
  tabs.classList.toggle('more-left', tabs.scrollLeft > 1);
  tabs.classList.toggle('more-right', tabs.scrollLeft < max - 1);
}

/** The open tab in sight, clear of the fade at that side. */
export function revealActiveTab(tabs: HTMLElement, activeSelector: string): void {
  const active = tabs.querySelector(activeSelector);
  if (!active) return;
  const item = active.closest('.ws-tab-group') || active;
  const bar = tabs.getBoundingClientRect();
  const rect = item.getBoundingClientRect();
  if (rect.left < bar.left) tabs.scrollLeft -= bar.left - rect.left + 28;
  else if (rect.right > bar.right) tabs.scrollLeft += rect.right - bar.right + 28;
}

/** A wheel that only turns up and down moves the bar sideways; a sideways swipe scrolls it as it is. */
export function wheelSideways(tabs: HTMLElement, e: WheelEvent): void {
  if (tabs.scrollWidth <= tabs.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  e.preventDefault();
  // The wheel's vertical travel, applied along the bar.
  const travel = e.deltaY;
  tabs.scrollLeft += travel;
}

/** An arrow's click: 60% of the bar's width that way, smooth unless the user asked for less motion. */
export function scrollByArrow(tabs: HTMLElement, step: number): void {
  // A window with no matchMedia (a test's) asks for no less motion.
  const page: Optional<Pick<Window, 'matchMedia'>> = window;
  const still = page.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  tabs.scrollBy({ left: step * tabs.clientWidth * 0.6, behavior: still ? 'auto' : 'smooth' });
}

export function bindScrollingTabs(tabs: HTMLElement | null | undefined, activeSelector: string, scrollLeft = 0): void {
  scrollingTabsObservers.get(activeSelector)?.disconnect();
  scrollingTabsObservers.delete(activeSelector);
  if (!tabs) return;
  addScrollArrows(tabs);
  const sync = () => syncScrollFades(tabs);
  const reveal = () => revealActiveTab(tabs, activeSelector);
  tabs.scrollLeft = scrollLeft;
  reveal();
  tabs.onscroll = sync;
  tabs.onwheel = (e) => wheelSideways(tabs, e);
  if (typeof ResizeObserver !== 'undefined') {
    // A window made narrower keeps the open tab in sight, and so does a tab
    // that grows (the plan and todo counts arrive after the page is drawn).
    const observer = new ResizeObserver(() => {
      reveal();
      sync();
    });
    observer.observe(tabs);
    for (const item of tabs.children) observer.observe(item);
    scrollingTabsObservers.set(activeSelector, observer);
  }
  sync();
}

/** Put the bar in a box of its own with an arrow over each end; the style sheet shows the one whose side has more. */
export function addScrollArrows(tabs: HTMLElement): void {
  if (present(tabs.parentElement, 'parent of the tabs').classList.contains('tabs-scroll')) return;
  const box = document.createElement('div');
  box.className = 'tabs-scroll';
  tabs.replaceWith(box);
  box.append(tabs);
  for (const [side, step, icon] of [
    ['left', -1, chevronLeft],
    ['right', 1, chevronRight],
  ] as const) {
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.className = `tabs-arrow tabs-arrow--${side}`;
    // For the mouse: the keyboard reaches each tab by itself.
    arrow.tabIndex = -1;
    arrow.title = `Scroll the tabs ${side}`;
    arrow.setAttribute('aria-label', arrow.title);
    // eslint-disable-next-line no-unsanitized/property -- the icon is a chevron of the app's own SVG table (PICONS)
    arrow.innerHTML = icon(12);
    arrow.onclick = () => scrollByArrow(tabs, step);
    box.append(arrow);
  }
}
