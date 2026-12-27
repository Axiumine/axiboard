// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the table body hears: which element of a row a click, a double-click, a right-click or a hover is
// for. table.tsx says what each of them does.
import type { MouseEvent as ReactMouseEvent } from 'react';
import { closestFrom } from './view-values';

/** What the tab does with what the table body heard. */
export interface GgBodyPorts {
  /** The first column was clicked: the row's tick. */
  toggle(hash: string | undefined): void;
  click(el: HTMLElement, event: MouseEvent): void;
  doubleClick(el: HTMLElement): void;
  contextMenu(el: HTMLElement, position: { x: number; y: number }): void;
  hover(el: HTMLElement): void;
}

export function gitGraphInSelectCell(target: Partial<Pick<Element, 'closest'>> | null | undefined): boolean {
  return !!target?.closest?.('.gg-cell-select');
}

/** The elements of the table a row's listeners act for: an element of the tab with a data-gg-kind, the innermost. */
function gitGraphKindTarget(e: ReactMouseEvent<HTMLElement>, kind: 'click' | 'contextmenu' | 'dblclick'): HTMLElement | null {
  // React hands a handler an element (an event on a text node comes with its parent).
  const el = closestFrom(e.target, '[data-gg-kind]');
  if (!el || !e.currentTarget.contains(el)) return null;
  // The inline record's own listeners take its files and links (details.tsx).
  if (kind === 'click' && el.matches('#gg-details-inline [data-gg-kind="file"], #gg-details-inline [data-gg-kind="link"][data-gg-hash]')) return null;
  if (kind === 'contextmenu' && el.matches('#gg-details-inline [data-gg-kind="file"], #gg-details-inline [data-gg-kind="link"][href]')) return null;
  return el;
}

function onClickOf(ports: GgBodyPorts) {
  return (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = gitGraphKindTarget(e, 'click');
    if (!el) return;
    // A pill or badge stops here: its row's click would replace what it opened.
    e.stopPropagation();
    // The first column ticks the row for Compare: it does not open it.
    if (gitGraphInSelectCell(closestFrom(e.target, '*'))) {
      ports.toggle(el.dataset.ggHash);
      return;
    }
    ports.click(el, e.nativeEvent);
  };
}

function onDoubleClickOf(ports: GgBodyPorts) {
  return (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = gitGraphKindTarget(e, 'dblclick');
    if (!el) return;
    e.stopPropagation();
    if (gitGraphInSelectCell(closestFrom(e.target, '*'))) return;
    ports.doubleClick(el);
  };
}

function onContextMenuOf(ports: GgBodyPorts) {
  return (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = gitGraphKindTarget(e, 'contextmenu');
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    ports.contextMenu(el, { x: e.clientX, y: e.clientY });
  };
}

/** The inline record's elements with a data-gg-kind get the tooltip of the commit they name, as the rows' did. */
function onMouseOverOf(ports: GgBodyPorts) {
  return (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = closestFrom(e.target, '#gg-details-inline [data-gg-kind]');
    if (!el || !e.currentTarget.contains(el)) return;
    const from = closestFrom(e.relatedTarget, '*');
    if (from && el.contains(from)) return;
    ports.hover(el);
  };
}

/** The table body's listeners; none without `ports` (the table drawn as static markup). */
export function gitGraphBodyHandlers(ports: GgBodyPorts | null) {
  if (!ports) return {};
  return { onClick: onClickOf(ports), onDoubleClick: onDoubleClickOf(ports), onContextMenu: onContextMenuOf(ports), onMouseOver: onMouseOverOf(ports) };
}
