// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A menu for the editor (its right-click menu and the status bar's choices),
// in the app's menu style (.ctx-menu in style.css), made here so that it works
// in every window that has an editor. Items: { label, hint, checked,
// disabled, run } or { sep: true }. Up, Down, Enter and Escape work in it.
// While the sidebar is detached it opens in the window the user is in
// (ui/overlay-target.ts) and hears both windows.
import { placeOverlay } from '../ui/overlay-target';
import { listenOnBothWindows } from '../views/sidebar/owner-document';
import { nodeOf } from '../ui/event-target';
import { present } from '../../common/present';

interface MenuEntry {
  label: string;
  hint?: string;
  checked?: boolean;
  disabled?: boolean;
  run: () => unknown;
  sep?: undefined;
}
interface MenuSeparator {
  sep: true;
}
type MenuItem = MenuEntry | MenuSeparator | null | undefined | false;
interface MenuPosition {
  x?: number;
  y?: number;
  anchor?: Element | null;
}

let openMenu: { menu: HTMLElement; onClose: (() => void) | null; cleanup: () => void } | null = null;

function closeEditorMenu() {
  if (!openMenu) return;
  const { menu, cleanup, onClose } = openMenu;
  openMenu = null;
  cleanup();
  menu.remove();
  if (onClose) onClose();
}

function placeMenu(menu: HTMLElement, { x, y, anchor }: MenuPosition) {
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  let left = x ?? 8;
  let top = y ?? 8;
  if (anchor) {
    const rect = anchor.getBoundingClientRect();
    left = rect.left;
    top = rect.top - h - 4;
    if (top < 8) top = rect.bottom + 4;
  }
  if (left + w > window.innerWidth - 8) left = Math.max(8, window.innerWidth - w - 8);
  if (top + h > window.innerHeight - 8) top = Math.max(8, window.innerHeight - h - 8);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function appendSeparator(menu: HTMLElement): void {
  if (!menu.lastElementChild || menu.lastElementChild.classList.contains('ctx-sep')) return;
  const sep = document.createElement('div');
  sep.className = 'ctx-sep';
  menu.appendChild(sep);
}

/** The row of an item: its mark, its label and its hint. */
function itemRow(item: MenuEntry): HTMLDivElement {
  const row = document.createElement('div');
  row.className = `ctx-item${item.disabled ? ' disabled' : ''}`;
  row.setAttribute('role', 'menuitem');
  if (item.disabled) row.setAttribute('aria-disabled', 'true');
  const icon = document.createElement('span');
  icon.className = 'ctx-icon';
  // An element, so that the menu shows its icon column (style.css hides an empty one).
  if (item.checked) icon.innerHTML = '<span aria-hidden="true">✓</span>';
  const label = document.createElement('span');
  label.className = 'ctx-label';
  label.textContent = item.label;
  row.append(icon, label);
  if (item.hint) {
    const hint = document.createElement('span');
    hint.className = 'ctx-hint';
    hint.textContent = item.hint;
    row.appendChild(hint);
  }
  return row;
}

/** The menu's element, with the rows that can be run. */
function buildMenu(items: MenuItem[]): { menu: HTMLDivElement; rows: HTMLElement[] } {
  const menu = document.createElement('div');
  menu.className = 'ctx-menu cm-editor-menu';
  menu.setAttribute('role', 'menu');
  const rows: HTMLElement[] = [];
  for (const item of items) {
    if (!item) continue;
    if (item.sep) {
      appendSeparator(menu);
      continue;
    }
    const row = itemRow(item);
    if (!item.disabled) {
      row.addEventListener('mousedown', (e) => e.preventDefault());
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        closeEditorMenu();
        item.run();
      });
      rows.push(row);
    }
    menu.appendChild(row);
  }
  if (menu.lastElementChild && menu.lastElementChild.classList.contains('ctx-sep')) menu.lastElementChild.remove();
  return { menu, rows };
}

/** Up, Down, Enter and Escape on the menu's rows. */
function menuKeys(rows: HTMLElement[]): (e: KeyboardEvent) => void {
  let active = -1;
  const setActive = (i: number) => {
    active = (i + rows.length) % rows.length;
    rows.forEach((row, n) => row.classList.toggle('open', n === active));
    present(rows[active], 'the active row').scrollIntoView({ block: 'nearest' });
  };
  return (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeEditorMenu();
    } else if (e.key === 'ArrowDown' && rows.length) {
      e.preventDefault();
      e.stopPropagation();
      setActive(active + 1);
    } else if (e.key === 'ArrowUp' && rows.length) {
      e.preventDefault();
      e.stopPropagation();
      setActive(active - 1);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      e.stopPropagation();
      present(rows[active], 'the active row').click();
    }
  };
}

/** Makes `menu` the open one, closed by a click elsewhere, its keys, or the window losing the focus. */
function watchMenu(menu: HTMLElement, onKey: (e: KeyboardEvent) => void, onClose: (() => void) | null): void {
  const onPointer = (e: Event) => {
    if (!menu.contains(nodeOf(e.target))) closeEditorMenu();
  };
  const onBlur = () => closeEditorMenu();
  // Heard in the sidebar's window too, while it is detached.
  let stops: (() => void)[] = [];
  setTimeout(() => {
    if (!openMenu || openMenu.menu !== menu) return;
    stops = [listenOnBothWindows('document', 'pointerdown', onPointer, { capture: true }), listenOnBothWindows('document', 'keydown', onKey, { capture: true }), listenOnBothWindows('window', 'blur', onBlur)];
  }, 0);
  openMenu = {
    menu,
    onClose,
    cleanup() {
      for (const stop of stops) stop();
      stops = [];
    },
  };
}

/** Show `items` at { x, y } (a right-click) or over/under `anchor`. `onClose` runs when it goes away. */
function showEditorMenu(items: MenuItem[], position: MenuPosition, { onClose = null }: { onClose?: (() => void) | null } = {}): HTMLElement {
  closeEditorMenu();
  const { menu, rows } = buildMenu(items);
  placeOverlay(menu, 'menu');
  placeMenu(menu, position);
  watchMenu(menu, menuKeys(rows), onClose);
  return menu;
}

export { showEditorMenu, closeEditorMenu };
export type { MenuItem, MenuEntry, MenuSeparator, MenuPosition };
