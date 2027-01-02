// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list kept to its first row, with a toggle that adds the rows when it does not all fit:
// the folder chips of the project's header and the folders' tabs of the Files tab. The
// style sheet hides what is marked `data-row="below"` and gives the toggle its place.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { present } from '../../common/present';

/** The lists left open, kept while the window lives: a page is drawn again often. */
const opened = new Set<string>();

function itemsOf(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>(':scope > :not(.row-toggle)'));
}

/**
 * Whether the items need more than one row of the whole list, the toggle's room aside. A
 * list that is not laid out yet (no width) needs none.
 */
function needsRows(list: HTMLElement): boolean {
  if (!list.clientWidth) return false;
  const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
  return itemsOf(list).reduce((sum, item) => sum + item.offsetWidth + gap, -gap) > list.clientWidth;
}

/**
 * With one row showing: the selected item comes right after the first when it would be out
 * of sight, and the items out of sight are marked, so the keyboard does not reach them.
 */
function fitRows(list: HTMLElement, open: boolean): void {
  const items = itemsOf(list);
  for (const item of items) item.removeAttribute('data-row');
  const [first] = items;
  if (open || !first) return;
  const below = (item: HTMLElement) => item.offsetTop > first.offsetTop + first.offsetHeight / 2;
  const selected = items.find((item) => item.getAttribute('aria-selected') === 'true');
  if (selected && below(selected)) selected.dataset['row'] = 'pinned';
  for (const item of items) if (below(item)) item.dataset['row'] = 'below';
}

export interface OneRowProps {
  /** Tells this list from the others, to keep it open while the window lives. */
  name: string;
  className: string;
  /** The class of the items, for the toggle to look like one of them. */
  itemClassName: string;
  role?: string;
  label?: string;
  children: ReactNode;
}

export function OneRow({ name, className, itemClassName, role, label, children }: Readonly<OneRowProps>): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(() => opened.has(name));
  const [more, setMore] = useState(false);
  const toggle = () => {
    if (open) opened.delete(name);
    else opened.add(name);
    setOpen(!open);
  };
  // At each draw, as the items are the caller's, and at each change of a size: a chip gets
  // its label after it is drawn.
  useLayoutEffect(() => {
    const list = present(ref.current, 'one row list');
    const measure = () => {
      // Open, it stays so until it is closed: the style sheet may give it more room, where all would fit.
      setMore(open || needsRows(list));
      fitRows(list, open);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    for (const element of [list, ...itemsOf(list)]) observer.observe(element);
    return () => observer.disconnect();
  });
  return (
    <div ref={ref} className={`${className}${more ? ' has-more' : ''}${more && open ? ' is-open' : ''}`} role={role} aria-label={label}>
      {children}
      {more ? (
        <button type="button" className={`${itemClassName} row-toggle`} aria-expanded={open} onClick={toggle}>
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </div>
  );
}
