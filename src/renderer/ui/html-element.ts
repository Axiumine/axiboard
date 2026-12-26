// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page focuses, or an element's neighbour, as an HTML element: the sidebar's window and a test's stand-ins
// hold elements of classes of their own, which a check by class would not know. The overload says so.

/** `element` as the HTML element it is, where the page only has Element. */
export function htmlElement(element: Element | null | undefined): HTMLElement | null | undefined;
export function htmlElement(element: Element | null | undefined): Element | null | undefined {
  return element;
}
