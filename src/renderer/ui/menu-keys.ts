// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Choosing in a menu with the keyboard, for one a shortcut opened: the arrows,
// Home and End move between its rows (a row's submenu opens to the right and
// closes to the left), Enter chooses, Escape closes it and gives the focus
// back. While it is open its keys go to nothing else; opened or closed with the
// mouse, a menu is as it always was.
import { closeSubmenu } from './context-menu';
import { present } from '../../common/present';
import { htmlElement } from './html-element';

const ROWS = '.ctx-item:not(.disabled), .popover-option';

function focusRow(row: HTMLElement | undefined): void {
  if (!row) return;
  row.tabIndex = -1;
  row.focus();
}

const rowsOf = (level: HTMLElement): HTMLElement[] => [...level.querySelectorAll<HTMLElement>(ROWS)];

/** The element that has the focus, as one that takes it (closest('*') is the element itself). */
const focused = (doc: Document): HTMLElement | null | undefined => htmlElement(doc.activeElement);

class MenuKeys {
  private readonly doc: Document;
  private readonly before: HTMLElement | null | undefined;
  private readonly menu: () => HTMLElement | null;
  private readonly close: () => void;

  constructor(doc: Document, menu: () => HTMLElement | null, close: () => void) {
    this.doc = doc;
    this.before = focused(doc);
    this.menu = menu;
    this.close = close;
  }

  start(): void {
    this.doc.addEventListener('keydown', this.onKey, true);
    focusRow(rowsOf(this.top())[0]);
  }

  private stop(): void {
    this.doc.removeEventListener('keydown', this.onKey, true);
  }

  /** The open menus, from the first to the submenu on top; none once it is closed. */
  private levels(): HTMLElement[] {
    const root = this.menu();
    return root ? [root, ...this.doc.querySelectorAll<HTMLElement>('.ctx-submenu')] : [];
  }

  private top(): HTMLElement {
    return present(this.levels().at(-1), 'open menu');
  }

  private move(to: (at: number, count: number) => number): void {
    const rows = rowsOf(this.top());
    const at = focused(this.doc);
    focusRow(
      rows[
        to(
          rows.findIndex((row) => row === at),
          rows.length,
        )
      ],
    );
  }

  private choose(): void {
    const depth = this.levels().length;
    present(focused(this.doc), 'focused row').click();
    const now = this.levels().length;
    if (now === 0) this.stop();
    else if (now > depth) focusRow(rowsOf(this.top())[0]);
  }

  private back(): void {
    const parent = this.levels().at(-2)?.querySelector<HTMLElement>('.ctx-item.open');
    if (!parent) return;
    closeSubmenu(parent);
    focusRow(parent);
  }

  private readonly keys: Record<string, (() => void) | undefined> = {
    ArrowDown: () => {
      this.move((at, count) => (at + 1) % count);
    },
    ArrowUp: () => {
      this.move((at, count) => (at < 1 ? count : at) - 1);
    },
    Home: () => {
      this.move(() => 0);
    },
    End: () => {
      this.move((_at, count) => count - 1);
    },
    ArrowRight: () => {
      if (this.doc.activeElement?.querySelector('.ctx-arrow')) this.choose();
    },
    ArrowLeft: () => {
      this.back();
    },
    Enter: () => {
      this.choose();
    },
    Escape: () => {
      this.stop();
      this.close();
      this.before?.focus();
    },
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (!this.menu()) {
      this.stop();
      return;
    }
    const run = this.keys[event.key];
    if (!run) return;
    event.preventDefault();
    event.stopPropagation();
    run();
  };
}

/** `menu` gives the open menu, null once it is closed; `close` closes it. */
export function chooseWithKeys(menu: () => HTMLElement | null, close: () => void): void {
  const opened = menu();
  if (opened) new MenuKeys(opened.ownerDocument, menu, close).start();
}
