// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the floating microphone and the bar of a dictation go, in pixels of
// their window. The bar stays where it opened, whatever becomes of the field.

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Corner {
  left: number;
  top: number;
}

/** The side of the button. */
export const BUTTON = 24;
/** The widest and the tallest the bar gets (style.css). */
const BAR = { width: 324, height: 132 };
/** A field narrower than this has no room for the button. */
const NARROWEST = 3 * BUTTON;
const EDGE = 4;
const APART = 6;

/** The window an element is in; this one for none, or for one whose window has closed. */
export const viewOf = (element: Element | null): Window => element?.ownerDocument.defaultView ?? window;

const within = (at: number, size: number, room: number): number => Math.max(EDGE, Math.min(at, room - size - EDGE));

/** On the top right corner of the field, half out of it: the text and what a field has at its end stay in sight. */
export function buttonPlace(field: Box, view: Window): Corner {
  return { left: within(field.right - BUTTON - APART, BUTTON, view.innerWidth), top: within(field.top - BUTTON / 2, BUTTON, view.innerHeight) };
}

/** Above the field, or the button of a session, that was clicked, or below it when there is no room; low on the right when nothing was. */
export function barPlace(clicked: Box | null, view: Window): Corner {
  const from = clicked ?? { left: 0, top: view.innerHeight, right: view.innerWidth - 2 * APART, bottom: view.innerHeight };
  const above = from.top - BAR.height - APART;
  return { left: within(from.right - BAR.width, BAR.width, view.innerWidth), top: within(above >= EDGE ? above : from.bottom + APART, BAR.height, view.innerHeight) };
}

/** What the user sees of a field: an editor is as tall as its text, and what has the focus in a terminal is a dot. */
export const frameOf = (field: Element): Element => field.closest('.cm-editor, .xterm') ?? field;

/** Where a field is now; null when it is gone, or something else is above its middle. */
export function boxOf(field: Element): Box | null {
  const frame = frameOf(field);
  const { left, top, right, bottom } = frame.getBoundingClientRect();
  if (!field.isConnected || right - left < NARROWEST || bottom <= top) return null;
  const { ownerDocument: page } = field;
  const above = page.elementFromPoint((left + right) / 2, Math.min((top + bottom) / 2, top + BUTTON));
  return above && frame.contains(above) ? { left, top, right, bottom } : null;
}
