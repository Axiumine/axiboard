// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of checkboxes under a button (the Pull Requests view's states
// filter and People, and the Actions view's filters through prOpenCheckMenu):
// `.ctx-menu.pr-filter-menu` over the page, under the button, closed by a
// second click on the button, a press elsewhere or Escape. One menu is open at
// a time. The menu is a React portal of a small root of its own (its host is
// never on the page), so a caller that fills it with a root of its own
// (Actions) is given the element, and the Pull Requests menus give their
// contents as elements.
import { nodeOf } from '../../ui/event-target';
import { present } from '../../../common/present';
import { useLayoutEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { useOverlayTarget } from '../../ui/overlay-target';

type Open = { id: number; button: HTMLElement; className: string; content: ReactNode };

let host: HTMLElement | null = null;
let current: Open | null = null;
let element: HTMLElement | null = null;
let seq = 0;

/** Under the button, 8px from the window's edges at least. */
function place(menu: HTMLElement, button: HTMLElement): void {
  const rect = button.getBoundingClientRect();
  const view = menu.ownerDocument?.defaultView || window;
  menu.style.position = 'fixed';
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.left = `${Math.max(8, Math.min(rect.left, view.innerWidth - menu.offsetWidth - 8))}px`;
}

function CheckMenuShell({ button, className, content }: Omit<Open, 'id'>): ReactElement {
  const target = useOverlayTarget('menu');
  const menu = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    // A layout effect runs after the commit, when the portal's div and its ref are there.
    const node = present(menu.current, 'menu');
    element = node;
    place(node, button);
    button.setAttribute('aria-expanded', 'true');
    const doc = target.document;
    const onDown = (e: Event): void => {
      if (!node.contains(nodeOf(e.target)) && !button.contains(nodeOf(e.target))) closeCheckMenu();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeCheckMenu();
        button.focus?.();
      }
    };
    doc.addEventListener('pointerdown', onDown, true);
    doc.addEventListener('keydown', onKey, true);
    return () => {
      doc.removeEventListener('pointerdown', onDown, true);
      doc.removeEventListener('keydown', onKey, true);
    };
  }, [button, target.document]);
  return createPortal(
    <div className={`ctx-menu pr-filter-menu${className ? ` ${className}` : ''}`} role="menu" data-react-owned="" ref={menu}>
      {content}
    </div>,
    target.body,
  );
}

function paintHost(): void {
  host ??= document.createElement('div');
  mountIsland(host, current ? <CheckMenuShell button={current.button} className={current.className} content={current.content} /> : null, { sync: true });
}

/** Close the open menu, if there is one. */
export function closeCheckMenu(): void {
  if (!current) return;
  const { button } = current;
  current = null;
  element = null;
  paintHost();
  button.setAttribute('aria-expanded', 'false');
}

/**
 * Open the menu under `button` with `content` (the Pull Requests menus), or
 * with what `fill(menu)` puts in it (a caller with a root of its own); a menu
 * already open closes instead, and nothing is returned. The first field gets
 * the focus.
 */
export function openCheckMenu(button: HTMLElement, className: string, content: ReactNode, fill?: (menu: HTMLElement) => void): HTMLElement | null {
  if (current) {
    closeCheckMenu();
    return null;
  }
  current = { id: ++seq, button, className, content };
  paintHost();
  // paintHost mounts with sync: true, so the layout effect has set `element`.
  const menu = present(element, 'open menu');
  if (fill) {
    fill(menu);
    place(menu, button);
  }
  menu.querySelector<HTMLInputElement>('input:not([disabled])')?.focus();
  return menu;
}
