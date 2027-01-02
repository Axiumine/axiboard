// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One menu style for every right-click and every "…" button: the typed twin of
// the menu builder that was in projects-view.js (closeContextMenu,
// onCtxPointerDown, onCtxKey, placeMenu, buildMenu, showContextMenu and the
// `openCtxMenu` global), which the pages import. The same items give the same
// DOM (.ctx-menu, .ctx-item, .ctx-sep, .ctx-head, .ctx-side, .ctx-submenu),
// keys and outside clicks close it the same way, and placeOverlay
// (overlay-target.ts) puts the menu in the window the user is in.
// React code uses <ContextMenu> (ContextMenu.tsx), which shares menu-model.ts.
import { escapeHtml } from './utils';
import { placeOverlay } from './overlay-target';
import { listenOnBothWindows } from '../views/sidebar/owner-document';
import { chevronRight, menuPlacement, menuRowClass, menuSideClass, submenuPlacement } from './menu-model';
import type { MenuEntry, MenuItem, MenuPosition } from './menu-model';
import { present } from '../../common/present';
import { nodeOf } from './event-target';

export type { MenuEntry, MenuItem, MenuPosition } from './menu-model';

/** A menu or a submenu, and how it is put again in its place when a row of it grows. */
interface PlacedMenu extends HTMLDivElement {
  _place?: () => void;
}

interface MenuElement extends PlacedMenu {
  _subs: HTMLElement[];
}

interface RowElement extends HTMLElement {
  _closeSub?: () => void;
}

let openCtxMenu: MenuElement | null = null;
/** Removes the open menu's document listeners (heard in the sidebar's window too). */
let stopCtxListeners: (() => void) | null = null;

/** The open menu, or null (the legacy `openCtxMenu` global other scripts tested). */
export function openContextMenu(): HTMLElement | null {
  return openCtxMenu;
}

/** How to close the popovers a menu replaces (the project page's Move popover, the task popover), in their owners' order. */
const popoverClosers = new Set<() => void>();

/** A popover's owner: opening a menu closes it with `close` (as the legacy builder called closeProjectPopover and closeTaskPopover). Returns the unregistration. */
export function closeOnMenu(close: () => void): () => void {
  popoverClosers.add(close);
  return () => {
    popoverClosers.delete(close);
  };
}

/** `gone` is no longer one of the open menu's submenus. */
function forgetSub(gone: HTMLElement): void {
  const root = present(openCtxMenu, 'open menu');
  root._subs = root._subs.filter((s) => s !== gone);
}

export function closeContextMenu(): void {
  if (!openCtxMenu) return;
  openCtxMenu.remove();
  openCtxMenu = null;
  stopCtxListeners?.();
  stopCtxListeners = null;
}

/** Closes the submenu of `row`, when it has one open. */
export function closeSubmenu(row: RowElement): void {
  row._closeSub?.();
}

function onCtxPointerDown(e: Event): void {
  // Listened to only while a menu is open. Submenus hang off document.body, not the root menu, so they count as inside too.
  const menu = present(openCtxMenu, 'open menu');
  const target = nodeOf(e.target);
  const inside = menu.contains(target) || menu._subs.some((s) => s.contains(target));
  if (!inside) closeContextMenu();
}

function onCtxKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    closeContextMenu();
  }
}

export function placeMenu(menu: HTMLElement, { x, y, anchor }: MenuPosition): void {
  const view = menu.ownerDocument.defaultView || window;
  const anchorRect = anchor ? anchor.getBoundingClientRect() : null;
  const { left, top } = menuPlacement({ w: menu.offsetWidth, h: menu.offsetHeight }, { x, y, anchorRect }, view);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

/** A separator or a heading. */
function menuDivider(className: string, text?: string): HTMLDivElement {
  const divider = document.createElement('div');
  divider.className = className;
  if (text !== undefined) divider.textContent = text;
  return divider;
}

/** The small button at the end of a row, beside what the row itself does. */
function sideButton(side: NonNullable<MenuItem['side']>): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = menuSideClass(side);
  button.title = side.title || '';
  button.setAttribute('aria-label', side.title || '');
  // eslint-disable-next-line no-unsanitized/property -- side.icon is SVG the app's code puts in its menu items, never text from outside
  button.innerHTML = side.icon || '';
  button.onclick = (e) => {
    e.stopPropagation();
    closeContextMenu();
    side.onClick?.();
  };
  return button;
}

/** Adds to the hint of a row, after its label, what was read of it. */
function addHint(menu: PlacedMenu, row: HTMLElement, words: string): void {
  if (!words) return;
  const label = present(row.querySelector('.ctx-label'), 'label of the row');
  const before = row.querySelector('.ctx-hint');
  const hint = before ?? document.createElement('span');
  hint.className = 'ctx-hint';
  hint.textContent = before ? `${before.textContent} · ${words}` : words;
  label.after(hint);
  menu._place?.();
}

/** A row as drawn: icon, label, hint, arrow of a submenu and side button. */
function menuRow(item: MenuItem): RowElement {
  const row: RowElement = document.createElement('div');
  row.className = menuRowClass(item);
  // eslint-disable-next-line no-unsanitized/property -- the icons are SVG of the app's own code; the label and the hint, which may come from outside, are escaped
  row.innerHTML = `<span class="ctx-icon">${item.icon || ''}</span><span class="ctx-label">${escapeHtml(item.label)}</span>` + (item.hint ? `<span class="ctx-hint">${escapeHtml(item.hint)}</span>` : '') + (item.submenu ? `<span class="ctx-arrow">${chevronRight(10)}</span>` : '');
  const side = item.side;
  if (side && !item.disabled) row.appendChild(sideButton(side));
  return row;
}

/** The submenu of `row`, placed beside it. */
function placeSubmenu(row: RowElement, items: readonly MenuEntry[], depth: number): HTMLDivElement {
  const built = buildMenu(items, depth + 1);
  built.classList.add('ctx-submenu');
  placeOverlay(built, 'menu');
  built._place = () => {
    const rect = row.getBoundingClientRect();
    const view = built.ownerDocument.defaultView || window;
    const { left, top } = submenuPlacement({ w: built.offsetWidth, h: built.offsetHeight }, rect, view);
    built.style.left = `${left}px`;
    built.style.top = `${top}px`;
  };
  built._place();
  return built;
}

/** A row with a submenu: the pointer or a click opens it, and closes the one of another row. */
function wireSubmenu(menu: HTMLElement, row: RowElement, items: readonly MenuEntry[], depth: number): void {
  let sub: HTMLDivElement | null = null;
  const openSub = () => {
    if (sub) return;
    menu.querySelectorAll<RowElement>('.ctx-item.open').forEach((o) => {
      if (o !== row) {
        o.classList.remove('open');
        o._closeSub?.();
      }
    });
    const built = placeSubmenu(row, items, depth);
    sub = built;
    row.classList.add('open');
    present(openCtxMenu, 'open menu')._subs.push(built);
  };
  row._closeSub = () => {
    if (sub) {
      const gone = sub;
      gone.remove();
      forgetSub(gone);
      sub = null;
      row.classList.remove('open');
    }
  };
  row.onmouseenter = openSub;
  row.onclick = (e) => {
    e.stopPropagation();
    openSub();
  };
}

export function buildMenu(items: readonly MenuEntry[], depth = 0): PlacedMenu {
  const menu: PlacedMenu = document.createElement('div');
  menu.className = 'ctx-menu';
  for (const entry of items) {
    if (!entry) continue;
    const item: MenuItem = entry;
    if (item.sep) {
      menu.appendChild(menuDivider('ctx-sep'));
      continue;
    }
    if (item.head) {
      menu.appendChild(menuDivider('ctx-head', item.head));
      continue;
    }
    const row = menuRow(item);
    if (item.submenu) {
      wireSubmenu(menu, row, item.submenu, depth);
    } else if (!item.disabled) {
      row.onmouseenter = () =>
        menu.querySelectorAll<RowElement>('.ctx-item.open').forEach((o) => {
          o.classList.remove('open');
          o._closeSub?.();
        });
      row.onclick = (e) => {
        e.stopPropagation();
        closeContextMenu();
        item.onClick?.();
      };
    }
    menu.appendChild(row);
    void item.hintLater?.().then((words) => addHint(menu, row, words));
  }
  return menu;
}

/** One menu style for every right-click and every "…" button. */
export function showContextMenu(items: readonly MenuEntry[], position?: MenuPosition | null): HTMLDivElement {
  closeContextMenu();
  for (const close of [...popoverClosers]) close();
  const menu: MenuElement = Object.assign(buildMenu(items), { _subs: [] });
  const remove = menu.remove.bind(menu);
  menu.remove = () => {
    for (const s of menu._subs) s.remove();
    remove();
  };
  placeOverlay(menu, 'menu');
  openCtxMenu = menu;
  menu._place = () => placeMenu(menu, position || { x: 20, y: 20 });
  menu._place();
  setTimeout(() => {
    // Closed before this turn: listeners added now would outlive it, and the one of the keys stops Escape.
    if (openCtxMenu !== menu) return;
    // One set at a time (the page added the same functions once).
    stopCtxListeners?.();
    const stops = [listenOnBothWindows('document', 'pointerdown', onCtxPointerDown, { capture: true }), listenOnBothWindows('document', 'keydown', onCtxKey, { capture: true })];
    stopCtxListeners = () => {
      for (const stop of stops) stop();
    };
  }, 0);
  return menu;
}
