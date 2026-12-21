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

interface MenuElement extends HTMLDivElement {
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
  return () => { popoverClosers.delete(close); };
}

/** `gone` is no longer one of the open menu's submenus. */
function forgetSub(gone: HTMLElement): void {
  const root = present(openCtxMenu, 'open menu');
  root._subs = root._subs.filter(s => s !== gone);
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
  if (!openCtxMenu) return;
  // Submenus hang off document.body, not the root menu, so they count as inside too.
  const target = nodeOf(e.target);
  const inside = openCtxMenu.contains(target) || openCtxMenu._subs.some(s => s.contains(target));
  if (!inside) closeContextMenu();
}

function onCtxKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') { e.stopPropagation(); closeContextMenu(); }
}

export function placeMenu(menu: HTMLElement, { x, y, anchor }: MenuPosition): void {
  const view = menu.ownerDocument?.defaultView || window;
  const anchorRect = anchor ? anchor.getBoundingClientRect() : null;
  const { left, top } = menuPlacement({ w: menu.offsetWidth, h: menu.offsetHeight }, { x, y, anchorRect }, view);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

export function buildMenu(items: readonly MenuEntry[], depth = 0): HTMLDivElement {
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  for (const entry of items) {
    if (!entry) continue;
    const item: MenuItem = entry;
    if (item.sep) { const sep = document.createElement('div'); sep.className = 'ctx-sep'; menu.appendChild(sep); continue; }
    if (item.head) { const head = document.createElement('div'); head.className = 'ctx-head'; head.textContent = item.head; menu.appendChild(head); continue; }
    const row: RowElement = document.createElement('div');
    row.className = menuRowClass(item);
    row.innerHTML = `<span class="ctx-icon">${item.icon || ''}</span><span class="ctx-label">${escapeHtml(item.label)}</span>` +
      (item.hint ? `<span class="ctx-hint">${escapeHtml(item.hint)}</span>` : '') +
      (item.submenu ? `<span class="ctx-arrow">${chevronRight(10)}</span>` : '');
    const side = item.side;
    if (side && !item.disabled) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = menuSideClass(side);
      button.title = side.title || '';
      button.setAttribute('aria-label', side.title || '');
      button.innerHTML = side.icon || '';
      button.onclick = (e) => { e.stopPropagation(); closeContextMenu(); side.onClick?.(); };
      row.appendChild(button);
    }
    if (item.submenu) {
      const submenu = item.submenu;
      let sub: HTMLDivElement | null = null;
      const openSub = () => {
        if (sub) return;
        menu.querySelectorAll<RowElement>('.ctx-item.open').forEach(o => { if (o !== row) { o.classList.remove('open'); o._closeSub?.(); } });
        const built = buildMenu(submenu, depth + 1);
        sub = built;
        built.classList.add('ctx-submenu');
        placeOverlay(built, 'menu');
        const rect = row.getBoundingClientRect();
        const view = built.ownerDocument?.defaultView || window;
        const { left, top } = submenuPlacement({ w: built.offsetWidth, h: built.offsetHeight }, rect, view);
        built.style.left = `${left}px`;
        built.style.top = `${top}px`;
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
      row.onclick = (e) => { e.stopPropagation(); openSub(); };
    } else if (!item.disabled) {
      row.onmouseenter = () => menu.querySelectorAll<RowElement>('.ctx-item.open').forEach(o => { o.classList.remove('open'); o._closeSub?.(); });
      row.onclick = (e) => { e.stopPropagation(); closeContextMenu(); item.onClick?.(); };
    }
    menu.appendChild(row);
  }
  return menu;
}

/** One menu style for every right-click and every "…" button. */
export function showContextMenu(items: readonly MenuEntry[], position?: MenuPosition | null): HTMLDivElement {
  closeContextMenu();
  for (const close of [...popoverClosers]) close();
  const menu: MenuElement = Object.assign(buildMenu(items), { _subs: [] });
  const remove = menu.remove.bind(menu);
  menu.remove = () => { for (const s of menu._subs) s.remove(); remove(); };
  placeOverlay(menu, 'menu');
  openCtxMenu = menu;
  placeMenu(menu, position || { x: 20, y: 20 });
  setTimeout(() => {
    // One set at a time (the page added the same functions once).
    stopCtxListeners?.();
    const stops = [
      listenOnBothWindows('document', 'pointerdown', onCtxPointerDown, { capture: true }),
      listenOnBothWindows('document', 'keydown', onCtxKey, { capture: true }),
    ];
    stopCtxListeners = () => { for (const stop of stops) stop(); };
  }, 0);
  return menu;
}
