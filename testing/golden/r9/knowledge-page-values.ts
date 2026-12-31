// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The values knowledge.page.ts reads of what the Node Knowledge tab hands the page, and how its snapshot writes them.
/// <reference lib="dom" />
import { isObject } from '../../../src/common/unknown-values';
import { list } from '../read';

/** The options the tab opens a dialog with, as far as the scaffold reads them. */
export interface DialogOpts {
  title?: unknown;
  bodyHtml?: unknown;
  primaryLabel?: unknown;
  primaryDanger?: unknown;
  focusSelector?: unknown;
  onSubmit?: () => unknown;
  onCancel?: () => void;
}

export interface MenuItem {
  id?: string;
  label?: string;
  onClick?: () => unknown;
}

const isMenuItems = (value: unknown[]): value is MenuItem[] => value.every(isObject);
export function menuItems(value: unknown): MenuItem[] {
  const rows = list(value);
  if (!isMenuItems(rows)) throw new TypeError('not the items of a menu');
  return rows;
}

export const plain = (value: unknown): unknown => (value === undefined ? '(undefined)' : JSON.parse(JSON.stringify(value)));

/** An element as a short name for the snapshot's focus: its tag, id and the data attribute that names it. */
export function nameOf(el: Element | null | undefined): string | null {
  if (!el || el === el.ownerDocument.body) return null;
  const mark = ['data-kn-field', 'data-kn-act', 'data-kn-view', 'data-kn-kind', 'data-kn-node'].map((n) => (el.hasAttribute(n) ? `[${n}=${el.getAttribute(n)}]` : '')).join('');
  const id = el.id ? `#${el.id}` : '';
  return `${el.localName}${id}${mark}`;
}
