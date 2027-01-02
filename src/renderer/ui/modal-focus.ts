// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The focus of a modal dialog: in when it opens, kept while Tab moves, back where it was when it closes.
export const FIELDS = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled])';
const BUTTONS = 'button:not([disabled])';
const FOCUSABLE = `${FIELDS}, ${BUTTONS}, a[href], summary, [tabindex]:not([tabindex="-1"])`;

const canFocus = (element: Element | null): element is HTMLElement => element !== null && 'focus' in element;

/** Tab at the last control goes to the first, and Shift+Tab at the first to the last; from outside the dialog it comes in. */
export function keepTab(dialog: HTMLElement, event: Partial<KeyboardEvent> & { preventDefault(): void }): void {
  const controls = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = controls.at(0);
  const last = controls.at(-1);
  if (!first || !last) return;
  const active = dialog.ownerDocument.activeElement;
  if (!dialog.contains(active)) first.focus();
  else if (event.shiftKey && active === first) last.focus();
  else if (!event.shiftKey && active === last) first.focus();
  else return;
  event.preventDefault();
}

/** The first field, else the first button, else the dialog itself. */
function focusInside(dialog: HTMLElement): void {
  const control = dialog.querySelector<HTMLElement>(FIELDS) ?? dialog.querySelector<HTMLElement>(BUTTONS);
  if (control) control.focus();
  else {
    dialog.tabIndex = -1;
    dialog.focus();
  }
}

/** The dialogs open now, the one on top last: Tab is kept in that one. */
const open: HTMLElement[] = [];

/** Holds the focus in `dialog`, unless something in it took it already; the returned function gives it back. */
export function holdFocus(dialog: HTMLElement, opener: Element | null): () => void {
  const page = dialog.ownerDocument;
  if (!dialog.contains(page.activeElement)) focusInside(dialog);
  open.push(dialog);
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Tab' && open.at(-1) === dialog) keepTab(dialog, event);
  };
  page.addEventListener('keydown', onKey);
  return () => {
    page.removeEventListener('keydown', onKey);
    open.splice(open.lastIndexOf(dialog), 1);
    if (canFocus(opener) && opener.isConnected) opener.focus();
  };
}
