// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The compact sidebar (#sidebar.collapsed): the strip's buttons in a column, and nothing else of it. The ones with a list
// (Projects, Agents, Files) open that over the page, which does not move, as wide as the sidebar is: under the mouse for as
// long as it stays there, or until something else is clicked when they are clicked. It is the sidebar itself, wider for a
// while (class peeking), so there is one list and it is where it was left. The page stays on its own tab until something is
// picked (app/shell/list-in-sight.ts).
import { clearTabSearch, drawnTab, lightTabs, sameList, showListOf } from '../../app/shell/sidebar-areas';
import { listTab, peekTab } from '../../app/shell/list-in-sight';
import { app, pageElement, projectWindow, sessionWindow } from '../../app/shell/state';
import { ObservableValue } from '../../state/observable';
import { elementOf } from '../../ui/event-target';
import { projectHelpers } from '../projects/helpers-island';
import { mountListHead } from './compact-head';
import { isListHeld } from './list-held';
import { byIdInPage, listenOnThisWindow } from './page-lookups';

const KEPT = 'sidebarCompact';
/** How long the mouse is over a button before its list opens, and less once one is open: it is then going along them. */
const OPEN_MS = 160;
const NEXT_MS = 60;
/** How long after the mouse left the list closes: from the list, and for a button that has none. */
const CLOSE_MS = 260;
const LEFT_MS = 200;

/** The list that is open over the page: the button it is of, and whether it waits for a click elsewhere. */
export interface ListOver {
  tab: string;
  name: string;
  isPinned: boolean;
}

export const listOver = new ObservableValue<ListOver | null>(null);

const sidebar = (): HTMLElement => pageElement('sidebar');
const buttonOf = (tab: string): HTMLElement | null => sidebar().querySelector<HTMLElement>(`.sidebar-lists .sidebar-tab[data-tab="${tab}"]`);

/** Whether the sidebar is in this window, as a column. */
export const isCompact = (): boolean => byIdInPage('sidebar')?.classList.contains('collapsed') ?? false;

/** The column itself: what in the sidebar is not the list. */
const COLUMN = '#sidebar-tabs, #sidebar-expand-btn';

let timer: ReturnType<typeof setTimeout> | undefined;
/** Whether the mouse is over the list, or over the button it is of. */
let isOver = false;
/** Where the mouse was last seen over the sidebar. */
let mouse = { x: -1, y: -1 };
/** What had the keys before the list took them. */
let before: HTMLElement | null = null;

function expanded(tab: string | null): void {
  for (const button of sidebar().querySelectorAll<HTMLElement>('.sidebar-lists .sidebar-tab')) {
    if (isCompact()) button.setAttribute('aria-expanded', String(tab !== null && button.dataset.tab === tab));
    else button.removeAttribute('aria-expanded');
  }
}

/** Draws the list of `tab`, unless it is there already, without touching the page. */
function draw(tab: string): void {
  const isSame = sameList(drawnTab(), tab);
  peekTab(sameList(tab, app.activeTab) ? null : tab);
  if (isSame && !app.projectsChangedWhileAway) return;
  if (!isSame) clearTabSearch();
  showListOf(tab);
  lightTabs(app.activeTab);
}

function takeKeys(): void {
  const { activeElement } = document;
  const isInList = sidebar().contains(activeElement) && !activeElement?.closest('#sidebar-tabs');
  if (isInList) return;
  before = activeElement instanceof HTMLElement ? activeElement : null;
  byIdInPage('sidebar-list-head')?.focus({ preventScroll: true });
}

function openList(button: HTMLElement, isPinned: boolean): void {
  clearTimeout(timer);
  const { tab = '', tip = '' } = button.dataset;
  mountListHead(sidebar(), { listOver, onWhole: wholeSidebar });
  // Plans is in Files: the one of the two that was there.
  draw(tab === 'memory' && listTab() === 'plans' ? 'plans' : tab);
  sidebar().classList.add('peeking');
  listOver.set({ tab, name: tip, isPinned });
  expanded(tab);
  // Opened on purpose, the keys go on in it.
  if (isPinned) takeKeys();
}

/** Closes the list over the page; the keys that were in it go back to where they were, or to its button. */
export function closeListOver(): void {
  clearTimeout(timer);
  const open = listOver.get();
  if (!open) return;
  const hadKeys = sidebar().contains(document.activeElement);
  sidebar().classList.remove('peeking');
  listOver.set(null);
  expanded(null);
  peekTab(null);
  projectHelpers().hideSessionHoverPreview();
  if (hadKeys) (before?.isConnected ? before : buttonOf(open.tab))?.focus({ preventScroll: true });
  before = null;
}

/** For a shortcut, while the sidebar is a column: opens the list of `tab`, or that of the tab in use, as a click does. False when it is whole, or has no such button. */
export function openListOver(tab?: string): boolean {
  const button = isCompact() ? (buttonOf(tab ?? listTab()) ?? sidebar().querySelector<HTMLElement>('.sidebar-lists .sidebar-tab.active')) : null;
  if (button) openList(button, true);
  return button !== null;
}

/** Closes it in a while, once the mouse is away from it and nothing that it opened is still there. */
function closeSoon(ms: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (isOver || !listOver.get() || listOver.get()?.isPinned) return;
    if (isListHeld()) closeSoon(CLOSE_MS);
    else closeListOver();
  }, ms);
}

/** The sidebar whole, or its column; `remember` for the next start. */
export function setCompact(isColumn: boolean, { remember = true }: { remember?: boolean } = {}): void {
  closeListOver();
  sidebar().classList.toggle('collapsed', isColumn);
  expanded(null);
  // A list looked at from the column may be there in place of the tab's own.
  if (!isColumn && drawnTab() && !sameList(drawnTab(), app.activeTab)) showListOf(app.activeTab);
  if (remember) {
    try {
      if (isColumn) localStorage.setItem(KEPT, '1');
      else localStorage.removeItem(KEPT);
    } catch {
      // Storage that refuses: the next start has the whole sidebar.
    }
  }
  // The page changed width: the terminals fit it.
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

/** The sidebar comes back from a window of its own, where it is always whole: as it was left here. */
export function compactAgain(): void {
  try {
    if (localStorage.getItem(KEPT)) setCompact(true, { remember: false });
  } catch {
    // Storage that refuses: it stays whole.
  }
}

/** The whole sidebar, on the list that is open over the page. */
export function wholeSidebar(): void {
  const tab = listTab();
  setCompact(false);
  if (!sameList(tab, app.activeTab)) sidebar().querySelector<HTMLElement>(`.sidebar-tab[data-tab="${tab}"]`)?.click();
}

/**
 * A click of the user on a tab while the sidebar is a column: on one with a list it opens or closes that, and the page stays.
 * False for the rest, which goes on as usual, as does a tab that the app presses by itself.
 */
export function pressedInColumn(tab: HTMLElement, event: Event): boolean {
  if (!event.isTrusted || !isCompact()) return false;
  if (tab.closest('.list-seg')) {
    draw(String(tab.dataset.tab));
    return true;
  }
  if (!tab.closest('.sidebar-lists')) return false;
  const open = listOver.get();
  if (open?.isPinned && open.tab === tab.dataset.tab) closeListOver();
  else openList(tab, true);
  return true;
}

/** The mouse over the column, off the buttons that have a list: nothing opens, and what is open goes. */
function overTheRest(): void {
  if (listOver.get()) closeSoon(LEFT_MS);
  else clearTimeout(timer);
}

function overButton(button: HTMLElement, { clientX, clientY }: PointerEvent): void {
  // A list that closes leaves the mouse over a button, with no move of its own: that opens nothing.
  if (clientX === mouse.x && clientY === mouse.y) return;
  clearTimeout(timer);
  const open = listOver.get();
  if (open?.tab === button.dataset.tab) return;
  timer = setTimeout(() => openList(button, listOver.get()?.isPinned ?? false), open ? NEXT_MS : OPEN_MS);
}

function onPointerOver(event: PointerEvent): void {
  if (!isCompact() || event.pointerType === 'touch') return;
  const target = elementOf(event.target);
  const button = target?.closest<HTMLElement>('.sidebar-lists .sidebar-tab');
  isOver = !!button || !target?.closest(COLUMN);
  if (button) overButton(button, event);
  else if (isOver) clearTimeout(timer);
  else overTheRest();
}

function onPointerLeave(): void {
  isOver = false;
  clearTimeout(timer);
  if (listOver.get()) closeSoon(CLOSE_MS);
}

/** What in a list is picked, and takes the place of what is on the page: then the list has done. */
const PICKS = '.session-item, .pane-session, .agp-row:not(.agp-squad-row)';
/** What opens a page and is no row: what waits for the user, from its card, and the map of the sessions. */
const OPENERS = 'button.need-words, .need-btn--icon, #session-map-btn';

/** The row a click is for, if it is not for a button on it. */
const rowOf = (target: Element): Element | null => (target.closest('button, input, select, a') ? null : target.closest(`${PICKS}, .proj-row`));

/** Whether a click takes the place of what is on the page; with these keys files are chosen, several of them. */
const opensPage = (target: Element, event: MouseEvent): boolean => target.closest(OPENERS) !== null || (!!rowOf(target)?.matches(PICKS) && !(event.shiftKey || event.metaKey || event.ctrlKey));

/** A click in the list: it stays open from here on, and a pick in it brings its tab into use before what it opens. */
function onListClick(event: MouseEvent, picked: (tab: string) => void): void {
  const open = listOver.get();
  const target = elementOf(event.target);
  if (!open || !target || target.closest(COLUMN)) return;
  if (rowOf(target) ?? target.closest('#session-map-btn')) picked(listTab());
  if (opensPage(target, event)) setTimeout(closeListOver, 0);
  else if (!open.isPinned) listOver.set({ ...open, isPinned: true });
}

/** A press anywhere but in the list. Its own button, and the others with a list, answer by themselves. */
function onPressOutside(event: PointerEvent): void {
  const target = elementOf(event.target);
  if (!listOver.get() || isListHeld() || target?.closest('.sidebar-lists .sidebar-tab')) return;
  if (!target?.closest('#sidebar') || target.closest(COLUMN)) closeListOver();
}

function onEscape(event: KeyboardEvent): void {
  const open = listOver.get();
  if (event.key !== 'Escape' || event.defaultPrevented || !open || isListHeld()) return;
  // Open under the mouse while the keys are in a terminal, the key is the terminal's.
  if (!open.isPinned && !sidebar().contains(document.activeElement)) return;
  event.preventDefault();
  closeListOver();
}

// On this window alone: in a window of its own the sidebar is always whole, and has no list over the page.
function closeFromOutside(): void {
  listenOnThisWindow('document', 'pointerdown', onPressOutside, { capture: true });
  listenOnThisWindow('document', 'keydown', onEscape);
  // A page inside this one (a web view, a preview) hears its own clicks: here only the keys are seen to go.
  listenOnThisWindow('window', 'blur', () => {
    if (listOver.get()?.isPinned && document.activeElement?.matches('iframe, webview')) closeListOver();
  });
}

/** Wires the buttons that compact and bring back the sidebar, and its lists over the page. `picked`: something was picked in the list of that tab. */
export function wireCompactSidebar({ picked }: { picked: (tab: string) => void }): void {
  const bar = sidebar();
  pageElement('sidebar-collapse-btn').addEventListener('click', () => setCompact(true));
  pageElement('sidebar-expand-btn').addEventListener('click', () => setCompact(false));
  // The window of a project or of a session has no sidebar.
  if (projectWindow() || sessionWindow()) return;
  bar.addEventListener('pointerover', onPointerOver);
  bar.addEventListener('pointermove', ({ clientX: x, clientY: y }) => {
    mouse = { x, y };
  });
  bar.addEventListener('pointerleave', onPointerLeave);
  bar.addEventListener('click', (event) => onListClick(event, picked), { capture: true });
  closeFromOutside();
  compactAgain();
}
